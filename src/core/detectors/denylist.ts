import type { Detection, Detector } from "../types";
import { SECRET_PRIORITY } from "./secrets";

/**
 * Build a detector that flags every exact occurrence of user-supplied denylist
 * strings as `GENERIC_SECRET`. Empty / short entries are ignored.
 */
export function createDenylistDetector(entries: readonly string[]): Detector {
  const needles = [...new Set(entries.map((e) => e.trim()).filter((e) => e.length >= 4))];
  return {
    id: "user.denylist",
    entityTypes: ["GENERIC_SECRET"],
    detect(text: string): Detection[] {
      if (needles.length === 0) return [];
      const found: Detection[] = [];
      for (const needle of needles) {
        let from = 0;
        while (from < text.length) {
          const idx = text.indexOf(needle, from);
          if (idx === -1) break;
          found.push({
            type: "GENERIC_SECRET",
            start: idx,
            end: idx + needle.length,
            value: needle,
            detectorId: "user.denylist",
            priority: SECRET_PRIORITY.GENERIC_SECRET + 5,
          });
          from = idx + needle.length;
        }
      }
      return found;
    },
  };
}
