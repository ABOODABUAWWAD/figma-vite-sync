/**
 * Weavlon Sync — Figma plugin main thread (WVL-40).
 *
 * Thin adapter: fetch artifact -> validate (shared WVL-37 lib) -> snapshot
 * existing Weavlon-managed state -> plan (pure core) -> execute ops.
 * All diff logic lives in plugin/src/core (figma-free, unit-tested).
 *
 * Security: the optional read-only endpoint token lives ONLY in
 * figma.clientStorage; it is never logged, never echoed back to the UI,
 * and never written into any node, style, or the artifact.
 */

import { validateArtifact } from "../../src/validate.js";
import {
  emptyReport,
  isNoOp,
  layoutOpLabel,
  planSync,
  recordLayoutOp,
  recordTokenOp,
  tokenOpLabel,
} from "./core/index.js";
import type {
  ExistingLayoutNode,
  ExistingLayoutState,
  ExistingTokenState,
  LayoutOp,
  RGBA,
  SyncReport,
  TokenOp,
} from "./core/index.js";

const SYNC_PAGE_NAME = "🔁 Weavlon Sync";
const PLUGIN_DATA_ID_KEY = "weavlonId";
const PLUGIN_DATA_TYPE_KEY = "weavlonType";
const STORAGE_TOKEN_KEY = "weavlon.sync.endpointToken";
const STORAGE_URL_KEY = "weavlon.sync.artifactUrl";
const MANAGED_COLLECTIONS = ["color", "spacing"] as const;

figma.showUI(__html__, { width: 420, height: 560 });

type UiMessage =
  | { type: "init" }
  | { type: "save-config"; url: string; token: string; clearToken: boolean }
  | { type: "sync"; url: string };

function post(msg: unknown): void {
  figma.ui.postMessage(msg);
}

// ---------- snapshot helpers ----------

async function getOrCreateCollection(name: string): Promise<VariableCollection> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const found = collections.find((c) => c.name === name);
  return found ?? figma.variables.createVariableCollection(name);
}

interface VariableIndex {
  byFullName: Map<string, Variable>;
  stylesByName: Map<string, TextStyle>;
  tokenState: ExistingTokenState;
}

async function snapshotTokens(): Promise<VariableIndex> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const byCollectionId = new Map(collections.map((c) => [c.id, c] as const));
  const variables = await figma.variables.getLocalVariablesAsync();
  const byFullName = new Map<string, Variable>();
  const tokenState: ExistingTokenState = { colorVariables: {}, floatVariables: {}, textStyles: {} };

  for (const v of variables) {
    const collection = byCollectionId.get(v.variableCollectionId);
    if (collection === undefined) continue;
    if (!(MANAGED_COLLECTIONS as readonly string[]).includes(collection.name)) continue;
    const full = `${collection.name}/${v.name}`;
    byFullName.set(full, v);
    const value = v.valuesByMode[collection.defaultModeId];
    if (v.resolvedType === "COLOR" && typeof value === "object" && value !== null && "r" in value) {
      const c = value as RGBA & { a?: number };
      tokenState.colorVariables[full] = { r: c.r, g: c.g, b: c.b, a: typeof c.a === "number" ? c.a : 1 };
    } else if (v.resolvedType === "FLOAT" && typeof value === "number") {
      tokenState.floatVariables[full] = value;
    }
  }

  const styles = await figma.getLocalTextStylesAsync();
  const stylesByName = new Map<string, TextStyle>();
  for (const s of styles) {
    if (!s.name.startsWith("typography/")) continue;
    stylesByName.set(s.name, s);
    tokenState.textStyles[s.name] = {
      fontFamily: s.fontName.family,
      fontStyle: s.fontName.style,
      fontSize: s.fontSize,
      lineHeightPx: s.lineHeight.unit === "PIXELS" ? s.lineHeight.value : Number.NaN,
    };
  }
  return { byFullName, stylesByName, tokenState };
}

async function getOrCreateSyncPage(): Promise<PageNode> {
  for (const page of figma.root.children) {
    if (page.name === SYNC_PAGE_NAME) return page;
  }
  const page = figma.createPage();
  page.name = SYNC_PAGE_NAME;
  return page;
}

interface LayoutIndex {
  byId: Map<string, FrameNode>;
  state: ExistingLayoutState;
}

async function snapshotLayout(page: PageNode): Promise<LayoutIndex> {
  await page.loadAsync();
  const byId = new Map<string, FrameNode>();
  const state: ExistingLayoutState = {};

  const walk = (children: readonly SceneNode[], parentId: string | null): void => {
    let managedIndex = 0;
    for (const child of children) {
      if (child.type !== "FRAME") continue;
      const id = child.getPluginData(PLUGIN_DATA_ID_KEY);
      if (id === "") continue;
      byId.set(id, child);
      const entry: ExistingLayoutNode = {
        id,
        name: child.name,
        parentId,
        index: managedIndex,
        x: child.x,
        y: child.y,
        w: child.width,
        h: child.height,
      };
      state[id] = entry;
      managedIndex += 1;
      walk(child.children, id);
    }
  };
  walk(page.children, null);
  return { byId, state };
}

// ---------- apply helpers ----------

const loadedFonts = new Set<string>();
async function loadFont(family: string, style: string): Promise<void> {
  const key = `${family}::${style}`;
  if (loadedFonts.has(key)) return;
  await figma.loadFontAsync({ family, style });
  loadedFonts.add(key);
}

async function applyTokenOp(
  op: TokenOp,
  vars: Map<string, Variable>,
  styles: Map<string, TextStyle>,
): Promise<void> {
  switch (op.kind) {
    case "create-color-variable":
    case "create-float-variable": {
      const collection = await getOrCreateCollection(op.target.collection);
      const type = op.kind === "create-color-variable" ? "COLOR" : "FLOAT";
      const v = figma.variables.createVariable(op.target.variable, collection, type);
      v.setValueForMode(collection.defaultModeId, op.value as VariableValue);
      vars.set(op.target.full, v);
      break;
    }
    case "update-color-variable":
    case "update-float-variable": {
      const v = vars.get(op.target.full);
      if (v === undefined) throw new Error(`variable ${op.target.full} vanished mid-run`);
      const collection = await getOrCreateCollection(op.target.collection);
      v.setValueForMode(collection.defaultModeId, op.value as VariableValue);
      break;
    }
    case "create-text-style":
    case "update-text-style": {
      await loadFont(op.style.fontFamily, op.style.fontStyle);
      const style = op.kind === "create-text-style" ? figma.createTextStyle() : styles.get(op.name);
      if (style === undefined) throw new Error(`text style ${op.name} vanished mid-run`);
      style.name = op.name;
      style.fontName = { family: op.style.fontFamily, style: op.style.fontStyle };
      style.fontSize = op.style.fontSize;
      style.lineHeight = { unit: "PIXELS", value: op.style.lineHeightPx };
      styles.set(op.name, style);
      break;
    }
    case "skip-token":
      break;
  }
}

function applyLayoutOp(op: LayoutOp, page: PageNode, byId: Map<string, FrameNode>): void {
  switch (op.kind) {
    case "create-node": {
      const frame = figma.createFrame();
      frame.name = op.props.name;
      frame.setPluginData(PLUGIN_DATA_ID_KEY, op.id);
      frame.setPluginData(PLUGIN_DATA_TYPE_KEY, op.artifactType);
      frame.resize(Math.max(op.props.w, 0.01), Math.max(op.props.h, 0.01));
      const parent = op.parentId === null ? page : byId.get(op.parentId);
      if (parent === undefined) throw new Error(`parent ${op.parentId} of ${op.id} missing`);
      parent.insertChild(Math.min(op.index, parent.children.length), frame);
      frame.x = op.props.x;
      frame.y = op.props.y;
      byId.set(op.id, frame);
      break;
    }
    case "update-node": {
      const frame = byId.get(op.id);
      if (frame === undefined || frame.removed) throw new Error(`node ${op.id} vanished mid-run`);
      const c = op.changes;
      if (c.parentId !== undefined) {
        const parent = c.parentId === null ? page : byId.get(c.parentId);
        if (parent === undefined) throw new Error(`new parent ${c.parentId} of ${op.id} missing`);
        parent.appendChild(frame);
      }
      if (c.index !== undefined) {
        const parent = frame.parent;
        if (parent !== null && "insertChild" in parent) {
          parent.insertChild(Math.min(c.index, parent.children.length - 1), frame);
        }
      }
      if (c.name !== undefined) frame.name = c.name;
      if (c.w !== undefined || c.h !== undefined) {
        frame.resize(Math.max(c.w ?? frame.width, 0.01), Math.max(c.h ?? frame.height, 0.01));
      }
      if (c.x !== undefined) frame.x = c.x;
      if (c.y !== undefined) frame.y = c.y;
      break;
    }
    case "delete-node": {
      const frame = byId.get(op.id);
      if (frame !== undefined && !frame.removed) frame.remove();
      byId.delete(op.id);
      break;
    }
    case "skip-node":
      break;
  }
}

// ---------- run ----------

async function runSync(url: string): Promise<void> {
  const report: SyncReport = emptyReport();
  try {
    const token = (await figma.clientStorage.getAsync(STORAGE_TOKEN_KEY)) as string | undefined;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (typeof token === "string" && token.length > 0) headers["Authorization"] = `Bearer ${token}`;

    let json: unknown;
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) {
        post({ type: "sync-error", errors: [`Fetch failed: HTTP ${res.status} ${res.statusText} for the artifact URL.`] });
        return;
      }
      json = await res.json();
    } catch (err) {
      post({
        type: "sync-error",
        errors: [
          `Could not fetch/parse the artifact: ${err instanceof Error ? err.message : String(err)}. ` +
            "Check the URL, your network, and that the domain is listed in manifest networkAccess.allowedDomains.",
        ],
      });
      return;
    }

    // Validate BEFORE any mutation (WVL-37 shared lib). Invalid => abort, zero mutations.
    const result = validateArtifact(json);
    if (!result.ok) {
      post({ type: "sync-error", errors: result.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)) });
      return;
    }
    const artifact = result.artifact;

    // Snapshot existing managed state, then plan (pure, no mutations yet).
    const tokenSnapshot = await snapshotTokens();
    const page = await getOrCreateSyncPage();
    const layoutSnapshot = await snapshotLayout(page);
    const plan = planSync(artifact, tokenSnapshot.tokenState, layoutSnapshot.state);
    report.errors.push(...plan.planErrors);

    // Execute; on the first apply error stop and report progress so far.
    for (const op of plan.tokenOps) {
      try {
        await applyTokenOp(op, tokenSnapshot.byFullName, tokenSnapshot.stylesByName);
        recordTokenOp(report, op);
      } catch (err) {
        report.errors.push(`Apply failed at ${tokenOpLabel(op)}: ${err instanceof Error ? err.message : String(err)}. Run stopped.`);
        post({ type: "sync-report", report, noop: false });
        return;
      }
    }
    for (const op of plan.layoutOps) {
      try {
        applyLayoutOp(op, page, layoutSnapshot.byId);
        recordLayoutOp(report, op);
      } catch (err) {
        report.errors.push(`Apply failed at ${layoutOpLabel(op)}: ${err instanceof Error ? err.message : String(err)}. Run stopped.`);
        post({ type: "sync-report", report, noop: false });
        return;
      }
    }

    post({ type: "sync-report", report, noop: isNoOp(report) });
  } catch (err) {
    report.errors.push(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`);
    post({ type: "sync-report", report, noop: false });
  }
}

figma.ui.onmessage = async (msg: UiMessage) => {
  if (msg.type === "init") {
    const url = (await figma.clientStorage.getAsync(STORAGE_URL_KEY)) as string | undefined;
    const token = (await figma.clientStorage.getAsync(STORAGE_TOKEN_KEY)) as string | undefined;
    // Never send the token value back to the UI — only whether one is stored.
    post({ type: "config", url: url ?? "", hasToken: typeof token === "string" && token.length > 0 });
  } else if (msg.type === "save-config") {
    await figma.clientStorage.setAsync(STORAGE_URL_KEY, msg.url);
    if (msg.clearToken) await figma.clientStorage.deleteAsync(STORAGE_TOKEN_KEY);
    else if (msg.token.length > 0) await figma.clientStorage.setAsync(STORAGE_TOKEN_KEY, msg.token);
    const token = (await figma.clientStorage.getAsync(STORAGE_TOKEN_KEY)) as string | undefined;
    post({ type: "config-saved", hasToken: typeof token === "string" && token.length > 0 });
  } else if (msg.type === "sync") {
    if (!msg.url.startsWith("https://")) {
      post({ type: "sync-error", errors: ["Artifact URL must be HTTPS."] });
      return;
    }
    await figma.clientStorage.setAsync(STORAGE_URL_KEY, msg.url);
    await runSync(msg.url);
  }
};
