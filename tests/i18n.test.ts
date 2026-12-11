import { beforeEach, describe, expect, it } from "vitest";
import { Window } from "happy-dom";
import {
  entityLabel,
  resolveLanguage,
  summariseDetectionsLocalized,
  t,
} from "../src/core/i18n";
import { createReviewBar } from "../src/content/ui/review-bar";

describe("i18n resolution", () => {
  it("resolves explicit fa / en preferences", () => {
    expect(resolveLanguage("fa", "en-US")).toBe("fa");
    expect(resolveLanguage("en", "fa-IR")).toBe("en");
  });

  it("auto follows browser language (fa* → fa, else en)", () => {
    expect(resolveLanguage("auto", "fa")).toBe("fa");
    expect(resolveLanguage("auto", "fa-IR")).toBe("fa");
    expect(resolveLanguage("auto", "en-US")).toBe("en");
    expect(resolveLanguage("auto", "de-DE")).toBe("en");
  });

  it("provides natural Persian and English UI strings", () => {
    expect(t("maskAndSend", "fa")).toBe("ماسک و ارسال");
    expect(t("edit", "fa")).toBe("ویرایش");
    expect(t("sendAnyway", "fa")).toContain("بدون ماسک");
    expect(t("cancel", "fa")).toBe("لغو");
    expect(t("maskAndAttach", "fa")).toBe("ماسک و پیوست");
    expect(t("attachAnyway", "fa")).toBe("پیوست بدون ماسک");
    expect(t("revealOriginals", "fa")).toBe("نمایش مقادیر اصلی");
    expect(t("copyUnmasked", "fa")).toBe("کپی متن اصلی");
    expect(t("maskAndSend", "en")).toBe("Mask & Send");
  });

  it("labels every Iranian entity type in Persian", () => {
    expect(entityLabel("IR_NATIONAL_ID", "fa")).toBe("کد ملی");
    expect(entityLabel("IR_IBAN", "fa")).toBe("شماره شبا");
    expect(entityLabel("IR_BANK_CARD", "fa")).toBe("شماره کارت");
    expect(entityLabel("IR_PHONE", "fa")).toBe("شماره تماس");
    expect(entityLabel("IR_POSTAL_CODE", "fa")).toBe("کد پستی");
    expect(entityLabel("AWS_ACCESS_KEY", "fa")).toBe("کلید AWS");
  });

  it("summarises detections with localized labels", () => {
    const detections = [
      { type: "IR_NATIONAL_ID" as const },
      { type: "EMAIL" as const },
      { type: "AWS_ACCESS_KEY" as const },
    ];
    expect(summariseDetectionsLocalized(detections, "fa")).toContain("کد ملی");
    expect(summariseDetectionsLocalized(detections, "fa")).toContain("اسرار");
    expect(summariseDetectionsLocalized(detections, "en")).toContain("Secrets");
  });
});

describe("Review Bar RTL", () => {
  beforeEach(() => {
    const win = new Window({ url: "https://chatgpt.com/" });
    // @ts-expect-error happy-dom Window → vitest global document
    globalThis.window = win;
    globalThis.document = win.document as unknown as Document;
    // Remove leftover hosts from prior cases in this file.
    win.document.getElementById("prompt-aegis-review-host")?.remove();
  });

  it("sets dir=rtl and lang=fa on the panel when Persian is active", () => {
    const bar = createReviewBar({ shadowMode: "open", language: "fa" });
    void bar.show({
      detections: [{ type: "EMAIL", start: 0, end: 5, value: "a@b.co", detectorId: "t", priority: 1 }],
      maskedPreview: "سلام [EMAIL_1]",
    });

    const panel = bar.shadowRoot?.querySelector<HTMLElement>(".aegis-panel");
    expect(panel).toBeTruthy();
    expect(panel!.dir).toBe("rtl");
    expect(panel!.lang).toBe("fa");
    expect(panel!.textContent).toContain("ماسک و ارسال");
    expect(panel!.querySelector(".aegis-preview")?.getAttribute("dir")).toBe("auto");
    bar.destroy();
  });

  it("sets dir=ltr for English", () => {
    const bar = createReviewBar({ shadowMode: "open", language: "en" });
    void bar.show({
      detections: [],
      maskedPreview: "",
      reason: "test",
    });
    const panel = bar.shadowRoot?.querySelector<HTMLElement>(".aegis-panel");
    expect(panel!.dir).toBe("ltr");
    expect(panel!.lang).toBe("en");
    bar.destroy();
  });
});
