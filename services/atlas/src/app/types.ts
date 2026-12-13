// Row types the screens read, re-exported so a page imports one module.
//
// `kerpa generate` writes these from the migration; nothing here is handwritten
// shape, only a stable front door for the UI.

export type { BlueprintsRow } from "../services/blueprints/table.ts";
export type { ChangeSetsRow } from "../services/change_sets/table.ts";
export type { EdgesRow } from "../services/edges/table.ts";
export type { EventsRow } from "../services/events/table.ts";
export type { NodesRow } from "../services/nodes/table.ts";

export type Level = "system" | "container" | "component" | "code";

export const LEVELS: readonly Level[] = ["system", "container", "component", "code"];

export const LEVEL_LABEL: Record<Level, string> = {
  system: "System",
  container: "Container",
  component: "Component",
  code: "Code",
};

export const NEXT_LEVEL: Record<Level, Level | null> = {
  system: "container",
  container: "component",
  component: "code",
  code: null,
};

export const STATUS_COLOR: Record<string, string> = {
  stable: "#0f9d58",
  planned: "#0066ff",
  changing: "#e08b00",
  deprecated: "#9aa0a6",
};
