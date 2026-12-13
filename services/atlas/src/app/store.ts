// The Atlas read model.
//
// `ScopedDataset` owns the mechanics (one document per blueprint, synchronous
// reads, a change event). This store owns the domain: what a change set means
// locally, how an optimistic edit is projected, and when the backend snapshot
// replaces it.
//
// Local-first: the last document is cached in localStorage and painted before
// the socket opens. A failed write rolls the optimistic document back.

import { ScopedDataset } from "@kerpa/dataset";

import type {
  ApplyChangeSetInput,
  ApplyChangeSetResult,
  IntentInput,
} from "../use_cases/apply_change_set.ts";
import type { BlueprintsRow, ChangeSetsRow, EdgesRow, EventsRow, NodesRow } from "./types.ts";
import type { Level } from "./types.ts";
import { client } from "./rpc.ts";

const CACHE_KEY = "atlas.document.v1";

export interface AtlasDocument {
  blueprintId: string;
  blueprint: BlueprintsRow | null;
  nodes: NodesRow[];
  edges: EdgesRow[];
  changes: ChangeSetsRow[];
  events: EventsRow[];
  online: boolean;
  loadedAt: number;
}

export const DEFAULT_BLUEPRINT = "bp-kerpa";

export function emptyDocument(blueprintId = DEFAULT_BLUEPRINT): AtlasDocument {
  return {
    blueprintId,
    blueprint: null,
    nodes: [],
    edges: [],
    changes: [],
    events: [],
    online: false,
    loadedAt: 0,
  };
}

function cached(blueprintId: string): AtlasDocument | null {
  try {
    const text = localStorage.getItem(CACHE_KEY);
    if (text === null) return null;
    const value = JSON.parse(text) as AtlasDocument;
    if (value.blueprintId !== blueprintId || !Array.isArray(value.nodes)) return null;
    return value;
  } catch {
    return null;
  }
}

function persist(document: AtlasDocument): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(document));
  } catch {
    // A full quota must not stop the app; the backend still has the row.
  }
}

export class AtlasStore extends ScopedDataset<AtlasDocument> {
  constructor(readonly blueprintId = DEFAULT_BLUEPRINT) {
    super({
      scope: () => this.blueprintId,
      key: "blueprintId",
      empty: (scope) => cached(scope) ?? emptyDocument(scope),
      load: async (scope, signal) => {
        const [blueprint, nodes, edges, changes, events] = await Promise.all([
          client.blueprints.read({ id: scope }, { signal }),
          client.nodes.query(
            { where: { blueprint_id: scope }, limit: 1000, orderBy: "sort" },
            { signal },
          ),
          client.edges.query({ where: { blueprint_id: scope }, limit: 1000 }, { signal }),
          client.changeSets.query(
            {
              where: { blueprint_id: scope },
              limit: 60,
              orderBy: { column: "created_at", direction: "desc" },
            },
            { signal },
          ),
          client.events.query(
            {
              where: { blueprint_id: scope },
              limit: 60,
              orderBy: { column: "created_at", direction: "desc" },
            },
            { signal },
          ),
        ]);

        return {
          blueprintId: scope,
          blueprint,
          nodes: nodes.rows,
          edges: edges.rows,
          changes: changes.rows,
          events: events.rows,
          online: true,
          loadedAt: Date.now(),
        };
      },
    });
  }

  override apply(document: AtlasDocument): void {
    super.apply(document);
    persist(document);
  }

  /** Re-read the backend, keeping the optimistic document on failure. */
  async refresh(): Promise<boolean> {
    try {
      const loaded = await this.hydrate(true);
      if (!loaded) {
        const current = this.dataset;
        this.apply({ ...current, online: false });
      }
      return loaded;
    } catch (error) {
      console.error("atlas: refresh failed", error);
      const current = this.dataset;
      this.apply({ ...current, online: false });
      return false;
    }
  }

  node(id: string): NodesRow | undefined {
    return this.dataset.nodes.find((node) => node.id === id);
  }

  at(level: Level, focusId: string | null): NodesRow[] {
    return this.dataset.nodes
      .filter((node) => (focusId === null ? node.level === level : node.parent_id === focusId))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }

  childrenOf(id: string): NodesRow[] {
    return this.dataset.nodes
      .filter((node) => node.parent_id === id)
      .sort((a, b) => a.sort - b.sort);
  }

  pathTo(id: string): NodesRow[] {
    const path: NodesRow[] = [];
    let current = this.node(id);
    while (current !== undefined) {
      path.unshift(current);
      current = current.parent_id === null ? undefined : this.node(current.parent_id);
    }
    return path;
  }

  /** Optimistic write, then reconcile with the backend. */
  async write(input: ApplyChangeSetInput): Promise<ApplyChangeSetResult | null> {
    const before = this.dataset;
    const optimistic = project(before, input);
    if (optimistic !== null) this.apply(optimistic);

    try {
      const result = await client.applyChangeSet(input);
      await this.refresh();
      return result;
    } catch (error) {
      this.apply(before);
      this.toast(error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  moveNode(node: NodesRow, x: number, y: number): Promise<ApplyChangeSetResult | null> {
    return this.write({
      blueprintId: this.blueprintId,
      title: `Move ${node.name}`,
      authorKind: "human",
      author: "you",
      intents: [
        {
          action: "modify",
          nodeId: node.id,
          payload: { x: Math.round(x), y: Math.round(y) },
        },
      ],
    });
  }

  editNode(node: NodesRow, patch: Record<string, unknown>): Promise<ApplyChangeSetResult | null> {
    return this.write({
      blueprintId: this.blueprintId,
      title: `Update ${node.name}`,
      summary: "Edited from the inspector.",
      authorKind: "human",
      author: "you",
      intents: [{ action: "modify", nodeId: node.id, payload: patch }],
    });
  }

  createNode(input: {
    name: string;
    level: Level;
    parentId: string | null;
    kind?: string;
    technology?: string;
    description?: string;
    x?: number;
    y?: number;
  }): Promise<ApplyChangeSetResult | null> {
    return this.write({
      blueprintId: this.blueprintId,
      title: `Add ${input.name}`,
      summary: "Proposed from the outline rail.",
      authorKind: "human",
      author: "you",
      intents: [
        {
          action: "create",
          payload: {
            ...input,
            status: "planned",
          },
        },
      ],
    });
  }

  removeNode(node: NodesRow): Promise<ApplyChangeSetResult | null> {
    return this.write({
      blueprintId: this.blueprintId,
      title: `Tombstone ${node.name}`,
      summary: "Removed from the blueprint; edges were tombstoned with it.",
      authorKind: "human",
      author: "you",
      intents: [{ action: "tombstone", nodeId: node.id }],
    });
  }

  verifyNode(node: NodesRow): Promise<ApplyChangeSetResult | null> {
    return this.write({
      blueprintId: this.blueprintId,
      title: `Verify ${node.name}`,
      summary: "Marked stable after review.",
      authorKind: "human",
      author: "you",
      intents: [{ action: "verify", nodeId: node.id }],
    });
  }

  /** The same API an agent process uses. */
  runAgent(title: string, intents: IntentInput[], author = "scout") {
    return this.write({
      blueprintId: this.blueprintId,
      title,
      summary: "Submitted by an agent over the same capability.",
      authorKind: "agent",
      author,
      intents,
    });
  }
}

/** Apply a change set to a document without touching the backend. */
function project(document: AtlasDocument, input: ApplyChangeSetInput): AtlasDocument | null {
  if (document.blueprintId !== input.blueprintId) return null;

  const now = Date.now();
  const nodes = document.nodes.map((node) => ({ ...node }));
  let edges = document.edges.map((edge) => ({ ...edge }));
  const touched: string[] = [];

  for (const [index, intent] of input.intents.entries()) {
    if (intent.action === "create") {
      const node = created(intent, document.blueprintId, now + index);
      if (node === null) continue;
      nodes.push(node);
      touched.push(node.id);
      if (intent.edge !== undefined) {
        edges.push({
          id: `pending-edge-${now}-${index}`,
          blueprint_id: document.blueprintId,
          source_id: node.id,
          target_id: intent.edge.targetId,
          label: intent.edge.label ?? "",
          kind: intent.edge.kind ?? "sync",
          created_at: now,
        });
      }
      continue;
    }

    if (intent.nodeId === undefined) continue;
    const indexOf = nodes.findIndex((node) => node.id === intent.nodeId);
    if (indexOf === -1) continue;
    touched.push(intent.nodeId);

    if (intent.action === "tombstone") {
      nodes.splice(indexOf, 1);
      edges = edges.filter(
        (edge) => edge.source_id !== intent.nodeId && edge.target_id !== intent.nodeId,
      );
      continue;
    }

    if (intent.action === "verify") {
      nodes[indexOf] = { ...nodes[indexOf]!, status: "stable", updated_at: now };
      continue;
    }

    nodes[indexOf] = { ...nodes[indexOf]!, ...patched(intent.payload ?? {}), updated_at: now };
  }

  const title = input.title ?? `${input.intents.length} graph intent(s)`;
  const author = input.author ?? "you";
  const change: ChangeSetsRow = {
    id: `pending-${now}`,
    blueprint_id: document.blueprintId,
    title,
    summary: input.summary ?? "",
    author_kind: input.authorKind ?? "human",
    author,
    status: "applied",
    created_at: now,
    applied_at: now,
  };
  const event: EventsRow = {
    id: `pending-event-${now}`,
    blueprint_id: document.blueprintId,
    kind: "change",
    message: `${title} · ${input.intents.length} intent${input.intents.length === 1 ? "" : "s"}`,
    actor: author,
    created_at: now,
  };

  void touched;

  return {
    ...document,
    nodes,
    edges,
    changes: [change, ...document.changes].slice(0, 60),
    events: [event, ...document.events].slice(0, 60),
    online: true,
    loadedAt: now,
  };
}

function created(intent: IntentInput, blueprintId: string, now: number): NodesRow | null {
  const payload = intent.payload ?? {};
  const name = typeof payload.name === "string" ? payload.name : "";
  const level = payload.level;
  if (name === "" || typeof level !== "string") return null;

  return {
    id: intent.nodeId ?? (typeof payload.id === "string" ? payload.id : `pending-${now}`),
    blueprint_id: blueprintId,
    parent_id: typeof payload.parentId === "string" ? payload.parentId : null,
    level,
    name,
    kind: typeof payload.kind === "string" ? payload.kind : "service",
    technology: typeof payload.technology === "string" ? payload.technology : "",
    description: typeof payload.description === "string" ? payload.description : "",
    status: typeof payload.status === "string" ? payload.status : "planned",
    x: number(payload.x, 0),
    y: number(payload.y, 0),
    width: number(payload.width, 220),
    height: number(payload.height, 104),
    sort: number(payload.sort, 0),
    created_at: now,
    updated_at: now,
  };
}

function patched(payload: Record<string, unknown>): Partial<NodesRow> {
  const patch: Record<string, unknown> = {};
  const mapping: Record<string, string> = {
    parentId: "parent_id",
    level: "level",
    name: "name",
    kind: "kind",
    technology: "technology",
    description: "description",
    status: "status",
    x: "x",
    y: "y",
    width: "width",
    height: "height",
    sort: "sort",
  };
  for (const [key, column] of Object.entries(mapping)) {
    if (payload[key] !== undefined) patch[column] = payload[key];
  }
  return patch as Partial<NodesRow>;
}

function number(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export const store = new AtlasStore();
