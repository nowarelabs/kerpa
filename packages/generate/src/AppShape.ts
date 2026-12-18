// The resolved shape of a declarative application model.
//
// Configuration carries policy (which table is an entity, which reads exist,
// how operations retry). `AppShape` fills defaults, resolves paths and names,
// and validates references once so every emitter agrees.

import { schemaDdl, type TableSchema } from "@kerpa/schema";

import { GenerateError } from "./GenerateError.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { TableShape } from "./TableShape.js";
import type {
  AppDescriptor,
  CollectionDescriptor,
  EntityDescriptor,
  OperationDescriptor,
  PresenceDescriptor,
  ReadDescriptor,
  ResolvedConfig,
  StagingDescriptor,
  StoreDescriptor,
  UiElementDescriptor,
} from "./types.js";

export interface ResolvedEntity {
  descriptor: EntityDescriptor;
  table: TableSchema;
  shape: TableShape;
  tableName: string;
  className: string;
  getter: string;
  identity: "identity" | "singleton";
  singletonName: string;
  migrationFile: string;
  policyFile: string;
  seeds: Array<{ name?: string; rows: Array<Record<string, unknown>> }>;
  toggles: Array<{ flagColumn: string; countColumn?: string; method: string }>;
  methods: string[];
  revisionColumn?: string;
  updatedAtColumn?: string;
  tableImport: string;
}

export interface ResolvedCollection {
  descriptor: CollectionDescriptor;
  name: string;
  className: string;
  getter: string;
  singleton: boolean;
  singletonName: string;
  seed: string[];
  entity?: string;
  pageSize: number;
  migrationFile: string;
}

export interface ResolvedRead {
  descriptor: ReadDescriptor;
  name: string;
  collection?: string;
  entity: string;
  limit: number;
  rowsKey: string;
  page: boolean;
  retry: boolean;
  transform: boolean;
  includeCollections: Record<string, string>;
  includePresence: boolean;
  includeStaging: boolean;
  path: string;
  orderBy?: string | { column: string; direction?: "asc" | "desc" };
  where?: Record<string, unknown>;
}

export interface ResolvedOperation {
  descriptor: OperationDescriptor;
  name: string;
  kind: OperationDescriptor["kind"];
  entity?: string;
  collection?: string;
  method?: string;
  idPrefix?: string;
  stage: "note" | "deleted" | "none";
  policyModule?: string;
  policyExport: string;
  retry: boolean;
  idempotencyField: string;
  idField: string;
  compensate: boolean;
  path: string;
}

export interface ResolvedPresence {
  descriptor: PresenceDescriptor;
  className: string;
  singletonName: string;
  ttlMs: number;
  heartbeatMs: number;
  migrationFile: string;
}

export interface ResolvedStaging {
  descriptor: StagingDescriptor;
  className: string;
  singletonName: string;
  kinds: string[];
  migrationFile: string;
}

export interface ResolvedStore {
  descriptor: StoreDescriptor;
  file: string;
  generatedFile: string;
  cacheOnlyOffline: boolean;
  cacheKey: string;
  workspaceKey: string;
  toastEvent: string;
  presence: boolean;
  staging: boolean;
}

export interface ResolvedUiElement {
  descriptor: UiElementDescriptor;
  tag: string;
  name: string;
  file: string;
  templateFile?: string;
  template: boolean;
  title: string;
  path?: string;
}

export class AppShape {
  readonly descriptor: AppDescriptor;
  readonly entities: ResolvedEntity[];
  readonly collections: ResolvedCollection[];
  readonly reads: ResolvedRead[];
  readonly operations: ResolvedOperation[];
  readonly presence?: ResolvedPresence;
  readonly staging?: ResolvedStaging;
  readonly store?: ResolvedStore;
  readonly ui: ResolvedUiElement[];
  readonly policyDir: string;

  constructor(
    private readonly config: ResolvedConfig,
    private readonly shapes: readonly TableShape[],
  ) {
    this.descriptor = config.app ?? {};
    this.policyDir = this.descriptor.policyDir ?? config.layout.policyDir;

    this.entities = (this.descriptor.entities ?? []).map((entity) => this.buildEntity(entity));
    this.collections = (this.descriptor.collections ?? []).map((collection) =>
      this.buildCollection(collection),
    );
    this.reads = (this.descriptor.reads ?? []).map((read) => this.buildRead(read));
    this.operations = (this.descriptor.operations ?? []).map((operation) =>
      this.buildOperation(operation),
    );
    this.presence =
      this.descriptor.presence === undefined ? undefined : this.buildPresence(this.descriptor.presence);
    this.staging =
      this.descriptor.staging === undefined ? undefined : this.buildStaging(this.descriptor.staging);
    this.store =
      this.descriptor.store === undefined ? undefined : this.buildStore(this.descriptor.store);
    this.ui = (this.descriptor.ui?.elements ?? []).map((element) => this.buildUiElement(element));

    this.assertUnique();
    this.assertReferences();
  }

  /** True when the app targets the local single-database runtime. */
  get local(): boolean {
    return this.config.runtime === "local-sqlite" || this.config.localSqlite.file !== undefined;
  }

  /** True when a declarative app model should emit Durable Object files. */
  get durable(): boolean {
    if (this.config.runtime === "durable-object") return true;
    if (this.local) return false;
    return (
      this.entities.length > 0 ||
      this.collections.length > 0 ||
      this.presence !== undefined ||
      this.staging !== undefined
    );
  }

  get hasAppSurface(): boolean {
    return this.reads.length > 0 || this.operations.length > 0;
  }

  entity(table: string): ResolvedEntity {
    const found = this.entities.find((candidate) => candidate.tableName === table);
    if (found === undefined) {
      throw new GenerateError("UNKNOWN_ENTITY", `No app entity is configured for table ${table}.`);
    }
    return found;
  }

  collection(name: string): ResolvedCollection {
    const found = this.collections.find((candidate) => candidate.name === name);
    if (found === undefined) {
      throw new GenerateError(
        "UNKNOWN_COLLECTION",
        `No app collection is configured with name ${name}.`,
      );
    }
    return found;
  }

  /** Migration SQL for one schema table, made idempotent for DO wake-ups. */
  static migrationSql(table: TableSchema): string {
    const statements = schemaDdl({ tables: [table] });
    return `${statements.map(idempotentDdl).join("\n\n")}\n`;
  }

  /** Makes one schema DDL statement safe to run repeatedly. */
  static idempotentDdl(sql: string): string {
    return idempotentDdl(sql);
  }

  private buildEntity(entity: EntityDescriptor): ResolvedEntity {
    const shape = this.shapes.find((candidate) => candidate.table.name === entity.table);
    if (shape === undefined) {
      throw new GenerateError(
        "UNKNOWN_ENTITY",
        `app.entities names ${entity.table}, which is not an included schema table.`,
      );
    }
    const className = entity.className ?? Naming.pascal(entity.table);
    const toggles = (entity.toggles ?? []).map((toggle) => ({
      flagColumn: toggle.flagColumn,
      countColumn: toggle.countColumn,
      method: toggle.method ?? `toggle${Naming.pascal(toggle.flagColumn)}`,
    }));
    for (const toggle of toggles) {
      this.assertColumn(shape.table, toggle.flagColumn, `app.entities.${entity.table}.toggles`);
      if (toggle.countColumn !== undefined) {
        this.assertColumn(
          shape.table,
          toggle.countColumn,
          `app.entities.${entity.table}.toggles`,
        );
      }
    }
    if (entity.revisionColumn !== undefined) {
      this.assertColumn(
        shape.table,
        entity.revisionColumn,
        `app.entities.${entity.table}.revisionColumn`,
      );
    }
    const updatedAtColumn = entity.updatedAtColumn ?? this.config.updatedAt[entity.table];
    if (updatedAtColumn !== undefined) {
      this.assertColumn(
        shape.table,
        updatedAtColumn,
        `app.entities.${entity.table}.updatedAtColumn`,
      );
    }

    return {
      descriptor: entity,
      table: shape.table,
      shape,
      tableName: entity.table,
      className,
      getter: Naming.camel(entity.table),
      identity: entity.identity ?? "identity",
      singletonName: entity.singletonName ?? entity.table,
      migrationFile:
        entity.migrationFile ??
        Paths.join(this.config.layout.migrationsDir, `${entity.table}.sql`),
      policyFile: Paths.join(this.policyDir, `${Naming.snake(className)}.ts`),
      seeds: entity.seeds ?? [],
      toggles,
      methods: entity.methods ?? [],
      revisionColumn: entity.revisionColumn,
      updatedAtColumn,
      tableImport: Paths.join(this.config.layout.servicesDir, entity.table, "table.ts"),
    };
  }

  private buildCollection(collection: CollectionDescriptor): ResolvedCollection {
    const className = collection.className ?? "Index";
    return {
      descriptor: collection,
      name: collection.name,
      className,
      getter: Naming.camel(collection.name),
      singleton: collection.singleton ?? true,
      singletonName: collection.singletonName ?? collection.name,
      seed: collection.seed ?? [],
      entity: collection.entity,
      pageSize: collection.pageSize ?? 20,
      migrationFile:
        collection.migrationFile ??
        Paths.join(this.config.layout.migrationsDir, `index.sql`),
    };
  }

  private buildRead(read: ReadDescriptor): ResolvedRead {
    const rowsKey = read.rowsKey ?? `${Naming.camel(read.entity)}s`;
    return {
      descriptor: read,
      name: read.name,
      collection: read.collection,
      entity: read.entity,
      limit: read.limit ?? 20,
      rowsKey,
      page: read.page ?? false,
      retry: read.retry ?? true,
      transform: read.transform ?? false,
      includeCollections: read.includeCollections ?? {},
      includePresence: read.includePresence ?? false,
      includeStaging: read.includeStaging ?? false,
      path: read.path ?? `app.${read.name}`,
      orderBy: read.orderBy,
      where: read.where,
    };
  }

  private buildOperation(operation: OperationDescriptor): ResolvedOperation {
    const retryDefault =
      operation.kind === "toggle" || operation.kind === "custom" ? false : true;
    return {
      descriptor: operation,
      name: operation.name,
      kind: operation.kind,
      entity: operation.entity,
      collection: operation.collection,
      method: operation.method,
      idPrefix: operation.idPrefix,
      stage: operation.stage ?? "none",
      policyModule: operation.policyModule,
      policyExport: operation.policyExport ?? operation.name,
      retry: operation.retry ?? retryDefault,
      idempotencyField: operation.idempotencyField ?? "id",
      idField: operation.idField ?? "id",
      compensate: operation.compensate ?? true,
      path: operation.path ?? `app.${operation.name}`,
    };
  }

  private buildPresence(presence: PresenceDescriptor): ResolvedPresence {
    return {
      descriptor: presence,
      className: presence.className ?? "Presence",
      singletonName: presence.singletonName ?? "presence",
      ttlMs: presence.ttlMs ?? 30_000,
      heartbeatMs: presence.heartbeatMs ?? 15_000,
      migrationFile:
        presence.migrationFile ??
        Paths.join(this.config.layout.migrationsDir, "presence.sql"),
    };
  }

  private buildStaging(staging: StagingDescriptor): ResolvedStaging {
    return {
      descriptor: staging,
      className: staging.className ?? "Staging",
      singletonName: staging.singletonName ?? "staging",
      kinds: staging.kinds ?? ["note", "feed"],
      migrationFile:
        staging.migrationFile ??
        Paths.join(this.config.layout.migrationsDir, "staging.sql"),
    };
  }

  private buildStore(store: StoreDescriptor): ResolvedStore {
    return {
      descriptor: store,
      file: store.file ?? this.config.layout.storeIndexFile,
      generatedFile: store.generatedFile ?? this.config.layout.storeFile,
      cacheOnlyOffline: store.cacheOnlyOffline ?? true,
      cacheKey: store.cacheKey ?? "app:snapshot:v1",
      workspaceKey: store.workspaceKey ?? "app:workspace",
      toastEvent: store.toastEvent ?? "app:toast",
      presence: store.presence ?? this.presence !== undefined,
      staging: store.staging ?? this.staging !== undefined,
    };
  }

  private buildUiElement(element: UiElementDescriptor): ResolvedUiElement {
    const dir = this.config.app?.ui?.dir ?? this.config.layout.elementsDir;
    const name = element.name ?? Naming.pascal(element.tag);
    return {
      descriptor: element,
      tag: element.tag,
      name,
      file: element.file ?? Paths.join(dir, `${Naming.kebab(element.tag)}.js`),
      templateFile: element.templateFile,
      template: element.template ?? true,
      title: element.title ?? titleOf(element.tag),
      path: element.path,
    };
  }

  private assertUnique(): void {
    const classes = new Map<string, string>();
    for (const entity of this.entities) {
      const previous = classes.get(entity.className);
      if (previous !== undefined) {
        throw new GenerateError(
          "DUPLICATE_DO_CLASS",
          `${previous} and ${entity.tableName} both use Durable Object class ${entity.className}.`,
        );
      }
      classes.set(entity.className, entity.tableName);
    }
    if (this.presence !== undefined) {
      if (classes.has(this.presence.className)) {
        throw new GenerateError(
          "DUPLICATE_DO_CLASS",
          `Presence uses ${this.presence.className}, which is already an entity class.`,
        );
      }
      classes.set(this.presence.className, "presence");
    }
    if (this.staging !== undefined) {
      if (classes.has(this.staging.className)) {
        throw new GenerateError(
          "DUPLICATE_DO_CLASS",
          `Staging uses ${this.staging.className}, which is already an entity class.`,
        );
      }
      classes.set(this.staging.className, "staging");
    }
    for (const collection of this.collections) {
      // Multiple collections share one Index class by design; only an explicit
      // distinct class name must not collide with another generated class.
      if (collection.descriptor.className !== undefined && classes.has(collection.className)) {
        throw new GenerateError(
          "DUPLICATE_DO_CLASS",
          `Collection ${collection.name} reuses ${collection.className}.`,
        );
      }
    }
    const operationNames = new Set<string>();
    for (const operation of this.operations) {
      if (operationNames.has(operation.name)) {
        throw new GenerateError(
          "DUPLICATE_OPERATION",
          `Two app operations are named ${operation.name}.`,
        );
      }
      operationNames.add(operation.name);
    }
  }

  private assertReferences(): void {
    if (this.local) {
      if (this.presence !== undefined || this.staging !== undefined) {
        throw new GenerateError(
          "LOCAL_RUNTIME_UNSUPPORTED",
          "Presence and staging are only available on the Durable Object target.",
        );
      }
      for (const entity of this.entities) {
        if (entity.methods.length > 0) {
          throw new GenerateError(
            "LOCAL_RUNTIME_UNSUPPORTED",
            `Entity ${entity.tableName} custom methods are only available on the Durable Object target.`,
          );
        }
      }
    }
    for (const collection of this.collections) {
      if (collection.entity !== undefined) this.entity(collection.entity);
    }
    for (const read of this.reads) {
      const entity = this.entity(read.entity);
      if (this.durable) {
        if (read.collection === undefined) {
          throw new GenerateError(
            "READ_NEEDS_COLLECTION",
            `Read ${read.name} must name a collection for a Durable Object target.`,
          );
        }
        this.collection(read.collection);
      } else if (this.local) {
        if (read.collection !== undefined) this.collection(read.collection);
        if (Object.keys(read.includeCollections).length > 0 || read.includePresence || read.includeStaging) {
          throw new GenerateError(
            "LOCAL_READ_UNSUPPORTED",
            `Read ${read.name} cannot include collections, presence or staging on the local-sqlite target.`,
          );
        }
        const orderColumn =
          typeof read.orderBy === "string" ? read.orderBy : read.orderBy?.column;
        if (orderColumn !== undefined) {
          this.assertColumn(entity.table, orderColumn, `app.reads.${read.name}.orderBy`);
        }
        for (const column of Object.keys(read.where ?? {})) {
          this.assertColumn(entity.table, column, `app.reads.${read.name}.where`);
        }
      }
      for (const collection of Object.values(read.includeCollections)) {
        this.collection(collection);
      }
    }
    for (const operation of this.operations) {
      if (operation.entity !== undefined) this.entity(operation.entity);
      if (operation.collection !== undefined) this.collection(operation.collection);
      if (this.local && operation.stage !== "none") {
        throw new GenerateError(
          "LOCAL_STAGE_UNSUPPORTED",
          `Operation ${operation.name} cannot stage records on the local-sqlite target.`,
        );
      }
    }
  }

  private assertColumn(table: TableSchema, column: string, field: string): void {
    if (!table.columns.some((candidate) => candidate.name === column)) {
      throw new GenerateError(
        "UNKNOWN_COLUMN",
        `${field} names ${column}, which is not a column of ${table.name}.`,
      );
    }
  }
}

function idempotentDdl(sql: string): string {
  return sql
    .replace(/^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?/i, "CREATE TABLE IF NOT EXISTS ")
    .replace(
      /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?/i,
      (_match, unique: string | undefined) => `CREATE ${unique ?? ""}INDEX IF NOT EXISTS `,
    )
    .replace(/^\s*CREATE\s+VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?/i, "CREATE VIEW IF NOT EXISTS ");
}

function titleOf(value: string): string {
  return value
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(" ");
}
