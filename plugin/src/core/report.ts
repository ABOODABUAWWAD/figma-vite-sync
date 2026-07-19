/** Per-run report accumulation (WVL-40, pure). */

import type { LayoutOp, SyncReport, TokenOp } from "./types.js";

export function emptyReport(): SyncReport {
  return { created: [], updated: [], skipped: [], deleted: [], errors: [] };
}

export function tokenOpLabel(op: TokenOp): string {
  switch (op.kind) {
    case "create-color-variable":
    case "update-color-variable":
    case "create-float-variable":
    case "update-float-variable":
      return `variable ${op.target.full}`;
    case "create-text-style":
    case "update-text-style":
      return `text style ${op.name}`;
    case "skip-token":
      return op.label;
  }
}

export function layoutOpLabel(op: LayoutOp): string {
  switch (op.kind) {
    case "create-node":
      return `node ${op.id} (${op.props.name})`;
    case "update-node":
    case "skip-node":
    case "delete-node":
      return `node ${op.label}`;
  }
}

/** Record a completed op into the report. */
export function recordTokenOp(report: SyncReport, op: TokenOp): void {
  const label = tokenOpLabel(op);
  if (op.kind === "skip-token") report.skipped.push(label);
  else if (op.kind.startsWith("create-")) report.created.push(label);
  else report.updated.push(label);
}

export function recordLayoutOp(report: SyncReport, op: LayoutOp): void {
  const label = layoutOpLabel(op);
  switch (op.kind) {
    case "create-node":
      report.created.push(label);
      break;
    case "update-node":
      report.updated.push(label);
      break;
    case "skip-node":
      report.skipped.push(label);
      break;
    case "delete-node":
      report.deleted.push(label);
      break;
  }
}

/** True when the run made no changes at all (pure skips). */
export function isNoOp(report: SyncReport): boolean {
  return (
    report.created.length === 0 &&
    report.updated.length === 0 &&
    report.deleted.length === 0 &&
    report.errors.length === 0
  );
}
