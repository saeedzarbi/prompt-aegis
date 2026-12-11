/** Stylesheet text attached inside the Shadow DOM (never as inline style attributes). */
export const REVIEW_BAR_CSS = /* css */ `
:host {
  all: initial;
  font-family: "Vazirmatn", "IRANSans", "Tahoma", "Segoe UI", system-ui, sans-serif;
  color: #0f172a;
  direction: inherit;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

.aegis-root {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: 16px;
  z-index: 2147483646;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.aegis-panel {
  pointer-events: auto;
  width: min(560px, 100%);
  padding: 14px 16px;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  background: #f8fafc;
  box-shadow: 0 10px 30px rgb(15 23 42 / 18%);
  color: #0f172a;
}

.aegis-panel[data-tone="warning"] {
  border-color: #f59e0b;
  background: #fffbeb;
}

.aegis-panel[data-tone="danger"] {
  border-color: #ef4444;
  background: #fef2f2;
}

.aegis-title {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
}

.aegis-summary {
  margin: 0 0 8px;
  font-size: 12px;
  color: #334155;
  line-height: 1.4;
}

.aegis-preview {
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #e2e8f0;
  font-family: ui-monospace, "Cascadia Code", "Consolas", monospace;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 96px;
  overflow: auto;
  direction: auto;
  unicode-bidi: plaintext;
}

.aegis-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.aegis-btn {
  appearance: none;
  border: 1px solid #94a3b8;
  border-radius: 8px;
  background: #fff;
  color: #0f172a;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 8px 12px;
  cursor: pointer;
}

.aegis-btn:hover {
  background: #f1f5f9;
}

.aegis-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

.aegis-btn-primary {
  border-color: #1d4ed8;
  background: #1d4ed8;
  color: #fff;
}

.aegis-btn-primary:hover {
  background: #1e40af;
}

.aegis-btn-danger {
  border-color: #b91c1c;
  color: #991b1b;
}

.aegis-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: #475569;
}

.aegis-confirm {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #e2e8f0;
  font-size: 12px;
  color: #7f1d1d;
}

.aegis-confirm .aegis-actions {
  margin-top: 8px;
}

.aegis-unmask-bar {
  position: fixed;
  top: 12px;
  inset-inline-end: 12px;
  z-index: 2147483645;
  display: flex;
  gap: 6px;
  pointer-events: auto;
}

.aegis-unmask-bar .aegis-btn {
  background: #0f172a;
  color: #f8fafc;
  border-color: #0f172a;
  box-shadow: 0 4px 14px rgb(15 23 42 / 25%);
}

.aegis-unmask-bar .aegis-btn:hover {
  background: #1e293b;
}
`;
