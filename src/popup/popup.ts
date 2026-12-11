const checkbox = document.getElementById("enabled") as HTMLInputElement | null;

if (checkbox) {
  chrome.storage.local.get({ enabled: true }).then((stored) => {
    checkbox.checked = Boolean(stored["enabled"]);
  });
  checkbox.addEventListener("change", () => {
    void chrome.storage.local.set({ enabled: checkbox.checked });
  });
}
