// Applying a change set is the graph's only write path.
//
// A drag, a form, an agent and a script all produce the same object: a titled
// set of intents. The domain validates the intents, writes the nodes, the audit
// rows and the activity event in one SQLite transaction, and returns what was
// applied. `@kerpa/generate` wires this function onto the API as
// `blueprintApply.apply(input)`.

import {
  ProblemFactory,
  Results,
  Ulid,
  type Database,
  type InStatement,
  type Result,
} from "@kerpa/backend";

export type IntentAction = "create" | "modify" | "tombstone" | "verify";
export type NodeLevel = "system" | "container" | "component" | "code";
export type NodeStatus = "stable" | "planned" | "changing" | "deprecated";
export type EdgeKind = "sync" | "async" | "http" | "data" | "template";

/** One graph edit, with the node it names. */
export interface IntentInput {
  action: IntentAction;
  /** The node a modify, tombstone or verify names. A create may supply one. */
  nodeId?: string;
  /** Fields for a create, or the patch for a modify. */
  payload?: Record<string, unknown>;
  /** An optional edge drawn from the edited node. */
  edge?: { targetId: string; label?: string; kind?: EdgeKind };
}

/** The change set a human or an agent submits. */
export interface ApplyChangeSetInput {
  blueprintId: string;
  title?: string;
  summary?: string;
  authorKind?: "human" | "agent";
  author?: string;
  intents: IntentInput[];
}

/** What the client needs to refresh the graph and the activity feed. */
export interface ApplyChangeSetResult {
  changeSetId: string;
  title: string;
  applied: number;
  nodeIds: string[];
  createdAt: number;
}

const PROBLEMS = ProblemFactory.standard;

const LEVELS = new Set<NodeLevel>(["system", "container", "component", "code"]);
const STATUSES = new Set<NodeStatus>(["stable", "planned", "changing", "deprecated"]);
const EDGE_KINDS = new Set<EdgeKind>(["sync", "async", "http", "data", "template"]);

const FIELD_COLUMN: Record<string, string> = {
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

const NODE_COLUMNS = [
  "id",
  "blueprint_id",
  "parent_id",
  "level",
  "name",
  "kind",
  "technology",
  "description",
  "status",
  "x",
  "y",
  "width",
  "height",
  "sort",
  "created_at",
  "updated_at",
] as const;

export async function applyChangeSet(
  db: Database,
  input: unknown,
): Promise<Result<ApplyChangeSetResult>> {
  const parsed = parse(input);
  if (!parsed.ok) return parsed;

  const changeSet = parsed.value;
  const blueprint = await db.all<{ id: string }>("SELECT id FROM blueprints WHERE id = ?", [
    changeSet.blueprintId,
  ]);
  if (!blueprint.ok) return Results.fail(PROBLEMS.fromError(blueprint.problem));
  if (blueprint.value.length === 0) {
    return Results.fail(
      PROBLEMS.problem("RESOURCE_NOT_FOUND", `No blueprint "${changeSet.blueprintId}".`),
    );
  }

  const now = Date.now();
  const changeSetId = Ulid.generate(now);
  const nodeIds: string[] = [];
  const statements: InStatement[] = [];
  const audit: InStatement[] = [];

  statements.push({
    sql: "INSERT INTO change_sets (id, blueprint_id, title, summary, author_kind, author, status, created_at, applied_at) VALUES (?, ?, ?, ?, ?, ?, 'applied', ?, ?)",
    args: [
      changeSetId,
      changeSet.blueprintId,
      changeSet.title,
      changeSet.summary,
      changeSet.authorKind,
      changeSet.author,
      now,
      now,
    ],
  });

  for (const [position, intent] of changeSet.intents.entries()) {
    const edited = await edit(db, intent, changeSet.blueprintId, now);
    if (!edited.ok) return edited;

    statements.push(...edited.value.statements);
    nodeIds.push(...edited.value.nodeIds);
    audit.push({
      sql: "INSERT INTO intents (id, change_set_id, node_id, action, target_name, payload, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [
        Ulid.generate(now + position),
        changeSetId,
        edited.value.nodeId,
        intent.action,
        edited.value.targetName,
        JSON.stringify(intent.payload ?? {}),
        position,
        now,
      ],
    });
  }

  const count = changeSet.intents.length;
  statements.push(...audit, {
    sql: "INSERT INTO events (id, blueprint_id, kind, message, actor, created_at) VALUES (?, ?, 'change', ?, ?, ?)",
    args: [
      Ulid.generate(now + count + 1),
      changeSet.blueprintId,
      `${changeSet.title} · ${count} ${count === 1 ? "intent" : "intents"}`,
      changeSet.author,
      now,
    ],
  });

  const applied = await db.batch(statements);
  if (!applied.ok) return Results.fail(PROBLEMS.fromError(applied.problem));

  return Results.ok({
    changeSetId,
    title: changeSet.title,
    applied: count,
    nodeIds,
    createdAt: now,
  });
}

interface Edited {
  statements: InStatement[];
  nodeId: string;
  targetName: string;
  nodeIds: string[];
}

async function edit(
  db: Database,
  intent: IntentInput,
  blueprintId: string,
  now: number,
): Promise<Result<Edited>> {
  const nodeId = intent.nodeId ?? (typeof intent.payload?.id === "string" ? intent.payload.id : "");
  const payload = intent.payload ?? {};

  if (intent.action === "create") {
    return create(db, intent, blueprintId, now, nodeId);
  }

  if (nodeId === "") {
    return Results.fail(
      PROBLEMS.problem("VALIDATION_ERROR", `A ${intent.action} intent needs a nodeId.`),
    );
  }

  const existing = await db.all<{ id: string; name: string }>(
    "SELECT id, name FROM nodes WHERE id = ? AND blueprint_id = ?",
    [nodeId, blueprintId],
  );
  if (!existing.ok) return Results.fail(PROBLEMS.fromError(existing.problem));
  const node = existing.value[0];
  if (node === undefined) {
    return Results.fail(PROBLEMS.problem("RESOURCE_NOT_FOUND", `No node "${nodeId}".`));
  }

  if (intent.action === "tombstone") {
    return Results.ok({
      statements: [
        { sql: "DELETE FROM nodes WHERE id = ? AND blueprint_id = ?", args: [nodeId, blueprintId] },
      ],
      nodeId,
      targetName: node.name,
      nodeIds: [],
    });
  }

  if (intent.action === "verify") {
    return Results.ok({
      statements: [
        {
          sql: "UPDATE nodes SET status = 'stable', updated_at = ? WHERE id = ? AND blueprint_id = ?",
          args: [now, nodeId, blueprintId],
        },
      ],
      nodeId,
      targetName: node.name,
      nodeIds: [nodeId],
    });
  }

  const fields = Object.keys(FIELD_COLUMN);
  const supplied = Object.keys(payload).filter((key) => fields.includes(key));

  if (supplied.length === 0) {
    return Results.fail(
      PROBLEMS.problem("VALIDATION_ERROR", "A modify intent needs at least one field in payload."),
    );
  }

  for (const key of supplied) {
    const problem = checkField(key, payload[key]);
    if (problem !== null) return Results.fail(problem);
  }

  const sets = supplied.map((key) => `${FIELD_COLUMN[key]} = ?`);
  const args: Array<string | number | null> = supplied.map((key) => normalise(key, payload[key]));
  args.push(now, nodeId, blueprintId);

  return Results.ok({
    statements: [
      {
        sql: `UPDATE nodes SET ${sets.join(", ")}, updated_at = ? WHERE id = ? AND blueprint_id = ?`,
        args,
      },
    ],
    nodeId,
    targetName: (payload.name as string | undefined) ?? node.name,
    nodeIds: [nodeId],
  });
}

async function create(
  db: Database,
  intent: IntentInput,
  blueprintId: string,
  now: number,
  requestedId: string,
): Promise<Result<Edited>> {
  const payload = intent.payload ?? {};
  const id = requestedId === "" ? Ulid.generate(now) : requestedId;
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const level = payload.level;

  if (name === "") {
    return Results.fail(
      PROBLEMS.problem("VALIDATION_ERROR", "A create intent needs a non-empty name."),
    );
  }
  if (typeof level !== "string" || !LEVELS.has(level as NodeLevel)) {
    return Results.fail(
      PROBLEMS.problem(
        "VALIDATION_ERROR",
        'A create intent needs level "system", "container", "component" or "code".',
      ),
    );
  }

  const parentId = typeof payload.parentId === "string" ? payload.parentId : null;
  if (parentId !== null) {
    const parent = await db.all<{ id: string }>(
      "SELECT id FROM nodes WHERE id = ? AND blueprint_id = ?",
      [parentId, blueprintId],
    );
    if (!parent.ok) return Results.fail(PROBLEMS.fromError(parent.problem));
    if (parent.value.length === 0) {
      return Results.fail(PROBLEMS.problem("RESOURCE_NOT_FOUND", `No parent "${parentId}".`));
    }
  }

  const status = typeof payload.status === "string" ? payload.status : "stable";
  if (!STATUSES.has(status as NodeStatus)) {
    return Results.fail(PROBLEMS.problem("VALIDATION_ERROR", `Unknown status "${status}".`));
  }

  const row: Array<string | number | null> = [
    id,
    blueprintId,
    parentId,
    String(level),
    name,
    typeof payload.kind === "string" ? payload.kind : "service",
    typeof payload.technology === "string" ? payload.technology : "",
    typeof payload.description === "string" ? payload.description : "",
    status,
    numberOr(payload.x, 0),
    numberOr(payload.y, 0),
    numberOr(payload.width, 220),
    numberOr(payload.height, 104),
    numberOr(payload.sort, 0),
    now,
    now,
  ];

  const statements: InStatement[] = [
    {
      sql: `INSERT INTO nodes (${NODE_COLUMNS.join(", ")}) VALUES (${NODE_COLUMNS.map(() => "?").join(", ")})`,
      args: row,
    },
  ];

  const edge = intent.edge;
  if (edge !== undefined) {
    const problem = checkEdge(edge, id, blueprintId);
    if (problem !== null) return Results.fail(problem);
    statements.push({
      sql: "INSERT INTO edges (id, blueprint_id, source_id, target_id, label, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [
        Ulid.generate(now + 1),
        blueprintId,
        id,
        edge.targetId,
        edge.label ?? "",
        edge.kind ?? "sync",
        now,
      ],
    });
  }

  return Results.ok({ statements, nodeId: id, targetName: name, nodeIds: [id] });
}

function checkEdge(edge: NonNullable<IntentInput["edge"]>, sourceId: string, blueprintId: string) {
  if (typeof edge.targetId !== "string" || edge.targetId === sourceId) {
    return PROBLEMS.problem("VALIDATION_ERROR", "An edge needs a different targetId.");
  }
  const kind = edge.kind ?? "sync";
  if (!EDGE_KINDS.has(kind)) {
    return PROBLEMS.problem("VALIDATION_ERROR", `Unknown edge kind "${kind}".`);
  }
  void blueprintId;
  return null;
}

function checkField(key: string, value: unknown) {
  switch (key) {
    case "level":
      return typeof value === "string" && LEVELS.has(value as NodeLevel)
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", `Unknown level "${String(value)}".`);
    case "status":
      return typeof value === "string" && STATUSES.has(value as NodeStatus)
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", `Unknown status "${String(value)}".`);
    case "name":
      return typeof value === "string" && value.trim() !== ""
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", "A node name cannot be empty.");
    case "x":
    case "y":
    case "width":
    case "height":
    case "sort":
      return Number.isFinite(value)
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", `${key} must be a finite number.`);
    case "parentId":
      return value === null || typeof value === "string"
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", "parentId must be a string or null.");
    default:
      return typeof value === "string"
        ? null
        : PROBLEMS.problem("VALIDATION_ERROR", `${key} must be a string.`);
  }
}

function normalise(key: string, value: unknown): string | number | null {
  if (key === "name" && typeof value === "string") return value.trim();
  if (typeof value === "string" || typeof value === "number" || value === null) return value;
  return String(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parse(input: unknown): Result<Required<ApplyChangeSetInput>> {
  if (typeof input !== "object" || input === null) {
    return Results.fail(PROBLEMS.problem("VALIDATION_ERROR", "A change set must be an object."));
  }

  const record = input as Record<string, unknown>;
  const blueprintId = typeof record.blueprintId === "string" ? record.blueprintId : "";
  if (blueprintId === "") {
    return Results.fail(PROBLEMS.problem("VALIDATION_ERROR", "A change set needs a blueprintId."));
  }

  if (!Array.isArray(record.intents) || record.intents.length === 0) {
    return Results.fail(
      PROBLEMS.problem("VALIDATION_ERROR", "A change set needs at least one intent."),
    );
  }

  const intents: IntentInput[] = [];
  for (const [index, raw] of record.intents.entries()) {
    if (typeof raw !== "object" || raw === null) {
      return Results.fail(
        PROBLEMS.problem("VALIDATION_ERROR", `Intent ${index} is not an object.`),
      );
    }
    const intent = raw as Record<string, unknown>;
    const action = intent.action;
    if (!["create", "modify", "tombstone", "verify"].includes(String(action))) {
      return Results.fail(
        PROBLEMS.problem("VALIDATION_ERROR", `Intent ${index} has no valid action.`),
      );
    }
    intents.push({
      action: action as IntentAction,
      nodeId: typeof intent.nodeId === "string" ? intent.nodeId : undefined,
      payload:
        typeof intent.payload === "object" && intent.payload !== null
          ? (intent.payload as Record<string, unknown>)
          : undefined,
      edge:
        typeof intent.edge === "object" && intent.edge !== null
          ? (intent.edge as IntentInput["edge"])
          : undefined,
    });
  }

  const authorKind = record.authorKind === "agent" ? "agent" : "human";
  const author =
    typeof record.author === "string" && record.author.trim() !== ""
      ? record.author.trim()
      : authorKind === "agent"
        ? "agent"
        : "you";

  return Results.ok({
    blueprintId,
    title:
      typeof record.title === "string" && record.title.trim() !== ""
        ? record.title.trim()
        : `${intents.length} graph ${intents.length === 1 ? "intent" : "intents"}`,
    summary: typeof record.summary === "string" ? record.summary : "",
    authorKind,
    author,
    intents,
  });
}
