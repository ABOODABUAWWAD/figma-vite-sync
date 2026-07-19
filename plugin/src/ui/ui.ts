/**
 * Weavlon Sync — plugin UI iframe (WVL-40).
 *
 * The endpoint token typed here is posted once to the main thread, which
 * stores it in figma.clientStorage; the input is cleared immediately and
 * the stored value is never echoed back (only a has-token flag).
 */

interface SyncReport {
  created: string[];
  updated: string[];
  skipped: string[];
  deleted: string[];
  errors: string[];
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`missing #${id}`);
  return node as T;
}

const urlInput = el<HTMLInputElement>("url");
const tokenInput = el<HTMLInputElement>("token");
const tokenStatus = el<HTMLSpanElement>("token-status");
const clearTokenBtn = el<HTMLButtonElement>("clear-token");
const saveBtn = el<HTMLButtonElement>("save");
const syncBtn = el<HTMLButtonElement>("sync");
const statusEl = el<HTMLDivElement>("status");
const reportEl = el<HTMLDivElement>("report");

function send(msg: unknown): void {
  parent.postMessage({ pluginMessage: msg }, "*");
}

function setTokenBadge(hasToken: boolean): void {
  tokenStatus.textContent = hasToken ? "a token is stored" : "no token stored";
}

function section(title: string, items: string[]): string {
  if (items.length === 0) return "";
  const lis = items.map((i) => `<li>${escapeHtml(i)}</li>`).join("");
  return `<h3>${title} (${items.length})</h3><ul>${lis}</ul>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderReport(report: SyncReport, noop: boolean): void {
  const head = report.errors.length > 0
    ? `<p class="err">Run stopped with errors. Changes already applied are listed below.</p>`
    : noop
      ? `<p class="ok">Artifact unchanged — zero changes applied (idempotent run).</p>`
      : `<p class="ok">Sync complete.</p>`;
  reportEl.innerHTML =
    head +
    section("Errors", report.errors) +
    section("Created", report.created) +
    section("Updated", report.updated) +
    section("Deleted", report.deleted) +
    section("Skipped (unchanged)", report.skipped);
}

saveBtn.addEventListener("click", () => {
  send({ type: "save-config", url: urlInput.value.trim(), token: tokenInput.value, clearToken: false });
  tokenInput.value = "";
  statusEl.textContent = "Saved.";
});

clearTokenBtn.addEventListener("click", () => {
  send({ type: "save-config", url: urlInput.value.trim(), token: "", clearToken: true });
  tokenInput.value = "";
});

syncBtn.addEventListener("click", () => {
  const url = urlInput.value.trim();
  reportEl.innerHTML = "";
  if (!url.startsWith("https://")) {
    statusEl.textContent = "Artifact URL must start with https://";
    return;
  }
  statusEl.textContent = "Syncing…";
  syncBtn.disabled = true;
  send({ type: "sync", url });
});

window.onmessage = (event: MessageEvent) => {
  const msg = (event.data as { pluginMessage?: unknown }).pluginMessage as
    | { type: "config"; url: string; hasToken: boolean }
    | { type: "config-saved"; hasToken: boolean }
    | { type: "sync-error"; errors: string[] }
    | { type: "sync-report"; report: SyncReport; noop: boolean }
    | undefined;
  if (msg === undefined) return;
  if (msg.type === "config") {
    urlInput.value = msg.url;
    setTokenBadge(msg.hasToken);
  } else if (msg.type === "config-saved") {
    setTokenBadge(msg.hasToken);
    statusEl.textContent = "Saved.";
  } else if (msg.type === "sync-error") {
    syncBtn.disabled = false;
    statusEl.textContent = "Aborted before any change was made.";
    reportEl.innerHTML =
      `<p class="err">Artifact rejected — nothing was modified:</p><ul>` +
      msg.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("") +
      `</ul>`;
  } else if (msg.type === "sync-report") {
    syncBtn.disabled = false;
    statusEl.textContent = "";
    renderReport(msg.report, msg.noop);
  }
};

send({ type: "init" });
