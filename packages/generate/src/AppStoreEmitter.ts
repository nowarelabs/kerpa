// Generated client store plumbing.
//
// The store owns cache-only offline behavior: it caches the last confirmed
// snapshot, refuses writes while offline, hydrates and pages reads, tracks
// presence leases and drives desktop staging pull/ack/sunset. Domain UI state
// and optimistic flows live in the created-once wrapper.

import { AppShape, type ResolvedOperation, type ResolvedRead } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class AppStoreEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const store = this.app.store;
    if (store === undefined) return [];
    const file = store.generatedFile;
    const clientImport = Paths.relativeSpecifier(file, this.config.layout.appClientFile);
    const reads = this.app.reads;
    const primary = reads[0];
    const pageRead = reads.find((read) => read.page) ?? (reads.length > 1 ? reads[1] : undefined);

    const readStateInit = new Map<string, string>();
    for (const read of reads) {
      readStateInit.set(read.rowsKey, "[]");
      if (!readStateInit.has("hasMore")) readStateInit.set("hasMore", "false");
      if (!readStateInit.has("nextOffset")) readStateInit.set("nextOffset", "0");
      if (!readStateInit.has("total")) readStateInit.set("total", "0");
      for (const [key, collectionName] of Object.entries(read.includeCollections)) {
        const collection = this.app.collection(collectionName);
        readStateInit.set(key, collection.entity !== undefined ? "[]" : "[]");
      }
      if (read.includePresence) readStateInit.set("presence", "[]");
      if (read.includeStaging) {
        readStateInit.set("staging", "{ pending: 0, pulled: 0, total: 0 }");
      }
    }
    if (this.app.presence !== undefined) readStateInit.set("presence", "[]");
    if (this.app.staging !== undefined) {
      readStateInit.set("staging", "{ pending: 0, pulled: 0, total: 0 }");
      readStateInit.set("stagingEntries", "[]");
      readStateInit.set("stagingHasMore", "false");
      readStateInit.set("stagingNextOffset", "0");
    }
    readStateInit.set("connection", '"connecting"');
    readStateInit.set("connected", "null");

    const cachedKeys = new Set<string>();
    for (const read of reads) {
      cachedKeys.add(read.rowsKey);
      cachedKeys.add("hasMore");
      cachedKeys.add("nextOffset");
      cachedKeys.add("total");
      for (const key of Object.keys(read.includeCollections)) cachedKeys.add(key);
      if (read.includePresence) cachedKeys.add("presence");
      if (read.includeStaging) cachedKeys.add("staging");
    }
    if (this.app.presence !== undefined) cachedKeys.add("presence");
    if (this.app.staging !== undefined) {
      cachedKeys.add("staging");
      cachedKeys.add("stagingEntries");
      cachedKeys.add("stagingHasMore");
      cachedKeys.add("stagingNextOffset");
    }

    const entityReads: Record<string, string[]> = {};
    for (const entity of this.app.entities) {
      entityReads[entity.tableName] = [
        ...new Set(
          reads
            .filter((read) => read.entity === entity.tableName)
            .map((read) => read.rowsKey),
        ),
      ];
    }
    const primaryKeys: Record<string, string> = {};
    for (const entity of this.app.entities) {
      primaryKeys[entity.tableName] = entity.table.primaryKey[0] ?? "id";
    }

    const operationMethods = this.app.operations.map((operation) => this.operation(operation)).join("\n\n");
    const primaryLine = primary
      ? `const PRIMARY = ${JSON.stringify({ name: primary.name, rowsKey: primary.rowsKey })};`
      : "const PRIMARY = null;";
    const pageLine = pageRead
      ? `const PAGE = ${JSON.stringify({ name: pageRead.name, rowsKey: pageRead.rowsKey })};`
      : "const PAGE = null;";

    const presenceBlock =
      this.app.presence === undefined
        ? ""
        : this.presenceBlock();
    const stagingBlock =
      this.app.staging === undefined ? "" : this.stagingBlock();

    const content = `${this.banner("Generated store plumbing: cache-only offline, hydration, paging, presence and staging.")}import {
  GeneratedAppClient,
  type AppCallOptions,
  type AppInvoker,
} from ${JSON.stringify(clientImport)};

export type AppConnection = "connecting" | "online" | "cached" | "offline";

export interface AppStoreOptions {
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  now?: () => number;
  pageSize?: number;
  heartbeatMs?: number;
  cacheOnlyOffline?: boolean;
}

const CACHE_KEY = ${JSON.stringify(store.cacheKey)};
const WORKSPACE_KEY = ${JSON.stringify(store.workspaceKey)};
const IDENTITY_KEY = ${JSON.stringify(`${store.workspaceKey}:identity`)};
const TOAST_EVENT = ${JSON.stringify(store.toastEvent)};
const CACHE_ONLY = ${store.cacheOnlyOffline};
const CACHED_KEYS = ${JSON.stringify([...cachedKeys])};
const ENTITY_READS: Record<string, string[]> = ${JSON.stringify(entityReads)};
const PRIMARY_KEYS: Record<string, string> = ${JSON.stringify(primaryKeys)};
${primaryLine}
${pageLine}
const COLORS = ["#0066ff", "#0f9d58", "#e08b00", "#a33a2f", "#7a4fd6"];
const HEARTBEAT_MS = ${this.app.presence?.heartbeatMs ?? 15_000};

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function randomToken(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return \`\${prefix}-\${random}\`;
}

function emitToast(message: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(TOAST_EVENT, { bubbles: true, composed: true, detail: { message } }),
  );
}

function clone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeStaging(raw: unknown): { pending: number; pulled: number; total: number } {
  const value = (raw ?? {}) as Record<string, unknown>;
  return {
    pending: Number(value.pending) || 0,
    pulled: Number(value.pulled) || 0,
    total: Number(value.total) || 0,
  };
}

export function createGeneratedStore(invoker: AppInvoker, options: AppStoreOptions = {}) {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const now = options.now ?? (() => Date.now());
  const pageSize = options.pageSize ?? 20;
  const cacheOnlyOffline = options.cacheOnlyOffline ?? CACHE_ONLY;
  const client = new GeneratedAppClient(invoker);
  const listeners = new Set<(state: Record<string, any>) => void>();

  function readStorage<T>(key: string, fallback: T): T {
    try {
      const raw = storage?.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key: string, value: unknown): void {
    try {
      storage?.setItem(key, JSON.stringify(value));
    } catch {
      // Storage may be unavailable in private mode; memory still works.
    }
  }

  const cached = readStorage<Record<string, any> | null>(CACHE_KEY, null);
  const state: Record<string, any> = {
${[...readStateInit.entries()].map(([key, value]) => `    ${Naming.quoteKey(key)}: ${value},`).join("\n")}
  };

  if (cached && typeof cached === "object") {
    for (const key of CACHED_KEYS) {
      if (cached[key] !== undefined) state[key] = clone(cached[key]);
    }
    if (state.connection === "connecting") state.connection = "cached";
  }

  function identity(): { name: string; color: string } {
    const saved = readStorage<{ name?: string; color?: string } | null>(IDENTITY_KEY, null);
    if (saved && typeof saved.name === "string" && typeof saved.color === "string") {
      return { name: saved.name, color: saved.color };
    }
    const created = {
      name: \`Web \${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0")}\`,
      color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#0066ff",
    };
    writeStorage(IDENTITY_KEY, created);
    return created;
  }

  const who = identity();
  state.session = randomToken("session");
  state.name = who.name;
  state.color = who.color;

  function workspaceId(): string {
    try {
      const existing = storage?.getItem(WORKSPACE_KEY);
      if (existing) return existing;
      const created = \`w-\${crypto.randomUUID()}\`;
      storage?.setItem(WORKSPACE_KEY, created);
      return created;
    } catch {
      return "demo";
    }
  }
  state.workspace = workspaceId();

  function notify(): void {
    for (const listener of [...listeners]) listener(state);
  }

  function cacheSnapshot(): void {
    const snapshot: Record<string, unknown> = {};
    for (const key of CACHED_KEYS) snapshot[key] = state[key];
    writeStorage(CACHE_KEY, snapshot);
  }

  function blockedOffline(): boolean {
    if (!cacheOnlyOffline) return false;
    if (state.connection !== "offline") return false;
    emitToast("Offline — cached content is read-only until the Worker reconnects.");
    return true;
  }

  function mergeRows(rowsKey: string, incoming: unknown[], mode: "replace" | "prepend" | "append" | "upsert" | "remove", entityTable?: string): void {
    const current = Array.isArray(state[rowsKey]) ? [...state[rowsKey]] : [];
    if (mode === "replace") {
      state[rowsKey] = incoming;
      return;
    }
    if (mode === "remove") {
      const ids = new Set(incoming.map((row) => String((row as Record<string, unknown>)[PRIMARY_KEYS[entityTable ?? ""] ?? "id"] ?? row)));
      state[rowsKey] = current.filter((row) => !ids.has(String((row as Record<string, unknown>)[PRIMARY_KEYS[entityTable ?? ""] ?? "id"] ?? "")));
      return;
    }
    if (mode === "prepend" || mode === "append") {
      const list = mode === "prepend" ? [...incoming, ...current] : [...current, ...incoming];
      const key = PRIMARY_KEYS[entityTable ?? ""] ?? "id";
      const seen = new Set<string>();
      state[rowsKey] = list.filter((row) => {
        const id = String((row as Record<string, unknown>)[key] ?? "");
        if (!id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return;
    }
    const key = PRIMARY_KEYS[entityTable ?? ""] ?? "id";
    const byId = new Map<string, unknown>();
    for (const row of current) byId.set(String((row as Record<string, unknown>)[key] ?? ""), row);
    for (const row of incoming) byId.set(String((row as Record<string, unknown>)[key] ?? ""), row);
    state[rowsKey] = [...byId.values()];
  }

  function applyEntityRow(entityTable: string | undefined, row: unknown, mode: "replace" | "prepend" | "append" | "upsert" | "remove"): void {
    if (!entityTable || row === null || row === undefined) return;
    for (const rowsKey of ENTITY_READS[entityTable] ?? []) {
      mergeRows(rowsKey, [row], mode, entityTable);
    }
  }

  function applyReadResult(read: { name: string; rowsKey: string }, result: Record<string, any>, replace: boolean): void {
    if (!result || typeof result !== "object") return;
    if (Array.isArray(result[read.rowsKey])) {
      mergeRows(read.rowsKey, result[read.rowsKey], replace ? "replace" : "append");
    }
    state.hasMore = Boolean(result.hasMore);
    state.nextOffset = Number(result.nextOffset) || (state[read.rowsKey]?.length ?? 0);
    state.total = Number(result.total) || (state[read.rowsKey]?.length ?? 0);
    for (const key of Object.keys(result)) {
      if (key === read.rowsKey || key === "hasMore" || key === "nextOffset" || key === "total") continue;
      if (key === "staging") state.staging = normalizeStaging(result.staging);
      else state[key] = clone(result[key]);
    }
  }

  async function hydrate(force = false): Promise<boolean> {
    if (!PRIMARY) return false;
    try {
      const result = (await (client as any)[PRIMARY.name]({ limit: pageSize, offset: 0 })) as Record<string, any>;
      applyReadResult(PRIMARY, result, true);
      state.connection = "online";
      state.connected = true;
      cacheSnapshot();
      notify();
      ${this.app.staging !== undefined ? "void refreshStaging();" : ""}
      return true;
    } catch {
      state.connection = "offline";
      state.connected = false;
      notify();
      return false;
    }
  }

  async function loadMore(): Promise<boolean> {
    if (!PAGE) return false;
    if (!state.hasMore) return false;
    const rows = Array.isArray(state[PAGE.rowsKey]) ? state[PAGE.rowsKey] : [];
    try {
      const result = (await (client as any)[PAGE.name]({ limit: pageSize, offset: state.nextOffset || rows.length })) as Record<string, any>;
      applyReadResult(PAGE, result, false);
      state.connection = "online";
      state.connected = true;
      cacheSnapshot();
      notify();
      return true;
    } catch {
      state.connection = "offline";
      state.connected = false;
      notify();
      return false;
    }
  }
${presenceBlock}${stagingBlock}
${operationMethods}

  return {
    client,
    state,
    get connection(): AppConnection {
      return state.connection;
    },
    subscribe(listener: (state: Record<string, any>) => void): () => void {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    notify,
    hydrate,
    loadMore,
    refresh: hydrate,
    cacheSnapshot,
${this.app.presence === undefined ? "" : "    joinPresence,\n    heartbeatPresence,\n    leavePresence,\n    refreshPresence,\n    startPresence,\n    stopPresence,\n"}${this.app.staging === undefined ? "" : "    refreshStaging,\n    ackStaged,\n    sunsetStaged,\n"}${this.app.operations.map((operation) => `    ${operation.name},`).join("\n")}
  };
}
`;
    const wrapperFile = store.file;
    const generatedSpecifier = Paths.relativeSpecifier(wrapperFile, file);
    const clientSpecifier = Paths.relativeSpecifier(wrapperFile, this.config.layout.appClientIndexFile);
    const isJs = wrapperFile.endsWith(".js");
    const wrapperContent = isJs
      ? `// Generated by @kerpa/generate. Created once; this file is owned by the project.
//
// Generated store plumbing lives in ${Paths.directoryOf(generatedSpecifier) === "" ? generatedSpecifier : generatedSpecifier}. Layer domain UI state here.

import { createGeneratedStore } from ${JSON.stringify(generatedSpecifier)};

export { createGeneratedStore };
`
      : `// Generated by @kerpa/generate. Created once; this file is owned by the project.
//
// Generated store plumbing lives in ${generatedSpecifier}. Wire your app's
// invoker here and layer domain UI state on top.

import { createGeneratedStore } from ${JSON.stringify(generatedSpecifier)};

export { createGeneratedStore };
export type { AppConnection, AppStoreOptions } from ${JSON.stringify(generatedSpecifier)};
`;
    void clientSpecifier;

    return [
      { path: file, content },
      { path: wrapperFile, content: wrapperContent, mode: "create" },
    ];
  }

  private operation(operation: ResolvedOperation): string {
    const entity = operation.entity === undefined ? undefined : this.app.entity(operation.entity);
    const inputDefault =
      operation.kind === "create" || entity === undefined ? " = {}" : "";
    const signature = `  async function ${operation.name}(
    input: Record<string, unknown>${inputDefault},
    options?: AppCallOptions,
  ): Promise<unknown>`;
    const refreshStaging = this.app.staging === undefined ? "" : "    void refreshStaging();\n";
    if (entity === undefined) {
      return `${signature} {
    if (blockedOffline()) throw new Error("Offline: cached content is read-only.");
    const result = await (client as any)[${JSON.stringify(operation.name)}](input, options);
    state.connection = "online";
    state.connected = true;
    cacheSnapshot();
    notify();
${refreshStaging}    return result;
  }`;
    }
    const apply =
      operation.kind === "create"
        ? `applyEntityRow(${JSON.stringify(entity.tableName)}, result, "prepend");`
        : operation.kind === "delete"
          ? `applyEntityRow(${JSON.stringify(entity.tableName)}, { ${JSON.stringify(entity.table.primaryKey[0] ?? "id")}: input[${JSON.stringify(operation.idField)}] }, "remove");`
          : operation.kind === "update" || operation.kind === "toggle"
            ? `if (result) applyEntityRow(${JSON.stringify(entity.tableName)}, result, "upsert");`
            : `if (result && typeof result === "object") applyEntityRow(${JSON.stringify(entity.tableName)}, result, "upsert");`;
    return `${signature} {
    if (blockedOffline()) throw new Error("Offline: cached content is read-only.");
    const result = await (client as any)[${JSON.stringify(operation.name)}](input, options);
    ${apply}
    state.connection = "online";
    state.connected = true;
    cacheSnapshot();
    notify();
${refreshStaging}    return result;
  }`;
  }

  private presenceBlock(): string {
    return `
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  async function joinPresence(input: Record<string, unknown> = {}): Promise<void> {
    try {
      await client.presenceJoin({
        session: state.session,
        name: state.name,
        color: state.color,
        noteId: null,
        ...input,
      });
      state.connected = true;
      state.connection = "online";
      notify();
    } catch {
      state.connected = false;
      state.connection = "offline";
      notify();
    }
  }

  async function heartbeatPresence(input: Record<string, unknown> = {}): Promise<void> {
    try {
      await client.presenceHeartbeat({ session: state.session, ...input });
    } catch {
      // Presence is best-effort; the lease expires if the Worker is unreachable.
    }
  }

  async function leavePresence(): Promise<void> {
    try {
      await client.presenceLeave({ session: state.session });
    } catch {
      // Ignore a failed leave; the lease expires on its own.
    }
  }

  async function refreshPresence(): Promise<void> {
    try {
      const rows = await client.presenceList();
      state.presence = Array.isArray(rows) ? rows : [];
      notify();
    } catch {
      // Keep the last known presence list.
    }
  }

  function startPresence(): void {
    void joinPresence();
    if (heartbeatTimer !== null) return;
    heartbeatTimer = setInterval(() => {
      void heartbeatPresence();
      void refreshPresence();
    }, options.heartbeatMs ?? HEARTBEAT_MS);
  }

  function stopPresence(): void {
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    void leavePresence();
  }
`;
  }

  private stagingBlock(): string {
    return `
  async function refreshStaging(input: { limit?: number; offset?: number } = {}): Promise<boolean> {
    try {
      const page = (await client.stagingPage({ limit: input.limit ?? 20, offset: input.offset ?? 0 })) as Record<string, any>;
      state.staging = normalizeStaging(page);
      state.stagingEntries = Array.isArray(page.entries) ? page.entries : [];
      state.stagingHasMore = Boolean(page.hasMore);
      state.stagingNextOffset = Number(page.nextOffset) || state.stagingEntries.length;
      cacheSnapshot();
      notify();
      return true;
    } catch {
      return false;
    }
  }

  async function ackStaged(input: Record<string, unknown> = {}): Promise<unknown> {
    if (blockedOffline()) throw new Error("Offline: cached content is read-only.");
    const result = await client.ackStaged(input);
    await refreshStaging();
    return result;
  }

  async function sunsetStaged(input: Record<string, unknown> = {}): Promise<unknown> {
    if (blockedOffline()) throw new Error("Offline: cached content is read-only.");
    const result = await client.sunsetStaged(input);
    await refreshStaging();
    return result;
  }
`;
  }
}
