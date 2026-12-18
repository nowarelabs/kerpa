// Builds the whole set of generated files, or one vertical at a time.
//
// `build` is the schema; `table` is one table and does not touch the registry
// or the API. Both return files in sorted path order, so a caller can diff two
// runs directly.

import type { TableSchema } from "@kerpa/schema";

import { ApiEmitter } from "./ApiEmitter.js";
import { AppApiIndexEmitter } from "./AppApiIndexEmitter.js";
import { AppEnvEmitter } from "./AppEnvEmitter.js";
import { AppClientEmitter } from "./AppClientEmitter.js";
import { AppClientIndexEmitter } from "./AppClientIndexEmitter.js";
import { AppPolicyEmitter } from "./AppPolicyEmitter.js";
import { AppRouterEmitter } from "./AppRouterEmitter.js";
import { AppShape } from "./AppShape.js";
import { AppStoreEmitter } from "./AppStoreEmitter.js";
import { AppUiEmitter } from "./AppUiEmitter.js";
import { DurableApiEmitter } from "./DurableApiEmitter.js";
import { DurableObjectEmitter } from "./DurableObjectEmitter.js";
import { DurableWorkerEmitter } from "./DurableWorkerEmitter.js";
import { LocalApiEmitter } from "./LocalApiEmitter.js";
import { LocalSqliteEmitter } from "./LocalSqliteEmitter.js";
import { LocalWorkerEmitter } from "./LocalWorkerEmitter.js";
import { MigrationEmitter } from "./MigrationEmitter.js";
import { ApiIndexEmitter } from "./ApiIndexEmitter.js";
import { CapabilityRpcEmitter } from "./CapabilityRpcEmitter.js";
import { CapabilityUseCasesEmitter } from "./CapabilityUseCasesEmitter.js";
import { CellEmitter } from "./CellEmitter.js";
import { ClientEmitter } from "./ClientEmitter.js";
import { ClientIndexEmitter } from "./ClientIndexEmitter.js";
import { ConfigResolver } from "./ConfigResolver.js";
import { DatasetEmitter } from "./DatasetEmitter.js";
import { DeploymentEmitter } from "./DeploymentEmitter.js";
import { GenerateError } from "./GenerateError.js";
import { I18nEmitter } from "./I18nEmitter.js";
import { MutationEmitter } from "./MutationEmitter.js";
import { NormalisersEmitter } from "./NormalisersEmitter.js";
import { OpsScreenEmitter } from "./OpsScreenEmitter.js";
import { PlannerEmitter } from "./PlannerEmitter.js";
import { PwaEmitter } from "./PwaEmitter.js";
import { QueryPolicyEmitter } from "./QueryPolicyEmitter.js";
import { QueryRpcEmitter } from "./QueryRpcEmitter.js";
import { QueryUseCasesEmitter } from "./QueryUseCasesEmitter.js";
import { RegistryEmitter } from "./RegistryEmitter.js";
import { RegistryIndexEmitter } from "./RegistryIndexEmitter.js";
import { RelationsEmitter } from "./RelationsEmitter.js";
import { RpcEmitter } from "./RpcEmitter.js";
import { SchemaEmitter } from "./SchemaEmitter.js";
import { RouterEmitter } from "./RouterEmitter.js";
import { ScreenEmitter } from "./ScreenEmitter.js";
import { ServerEmitter } from "./ServerEmitter.js";
import { ServiceEmitter } from "./ServiceEmitter.js";
import { SyncEmitter } from "./SyncEmitter.js";
import { TableEmitter } from "./TableEmitter.js";
import { TableShape } from "./TableShape.js";
import { TestEmitter } from "./TestEmitter.js";
import { UseCaseEmitter } from "./UseCaseEmitter.js";
import { ValidationEmitter } from "./ValidationEmitter.js";
import type { GenerateConfig, GeneratedFile, ResolvedConfig } from "./types.js";

export class ProjectBuilder {
  /** Every file a project needs for the configured schema. */
  static build(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    const app = new AppShape(config, shapes);
    const durable = app.durable;
    const local = app.local && !durable;

    return ProjectBuilder.finalise([
      ...new SchemaEmitter(config).emit(),
      ...new RelationsEmitter(config).emit(),
      ...new PlannerEmitter(config).emit(),
      ...new NormalisersEmitter(config).emit(),
      ...new ValidationEmitter(config, shapes).emit(),
      ...shapes.flatMap((shape) => ProjectBuilder.vertical(config, shape)),
      ...new RegistryEmitter(config, shapes).emit(),
      ...(config.emitRegistryIndex ? new RegistryIndexEmitter(config).emit() : []),
      ...new QueryPolicyEmitter(config).emit(),
      ...new QueryUseCasesEmitter(config).emit(),
      ...new QueryRpcEmitter(config).emit(),
      ...new CapabilityUseCasesEmitter(config).emit(),
      ...new CapabilityRpcEmitter(config).emit(),
      ...new DatasetEmitter(config).emit(),
      ...new SyncEmitter(config).emit(),
      ...new I18nEmitter(config).emit(),
      ...ProjectBuilder.configuredScreens(config, shapes),
      ...new OpsScreenEmitter(config).emit(),
      ...new PwaEmitter(config).emit(),
      ...new LocalSqliteEmitter(config, app).emit(),
      ...(durable
        ? [
            ...new MigrationEmitter(config, app).emit(),
            ...new DurableObjectEmitter(config, app).emit(),
            ...new DurableApiEmitter(config, app).emit(),
            ...new AppApiIndexEmitter(config).emit(),
            ...new AppPolicyEmitter(config, app).emit(),
            ...new AppClientEmitter(config, app).emit(),
            ...new AppClientIndexEmitter(config).emit(),
            ...new AppRouterEmitter(config, app).emit(),
            ...new AppStoreEmitter(config, app).emit(),
            ...new AppUiEmitter(config, app).emit(),
            ...new DurableWorkerEmitter(config, app).emit(),
            ...new AppEnvEmitter(config, app).emit(),
          ]
        : local
          ? [
              ...new LocalApiEmitter(config, app).emit(),
              ...new AppApiIndexEmitter(config).emit(),
              ...new AppPolicyEmitter(config, app).emit(),
              ...new AppClientEmitter(config, app).emit(),
              ...new AppClientIndexEmitter(config).emit(),
              ...new AppRouterEmitter(config, app).emit(),
              ...new AppStoreEmitter(config, app).emit(),
              ...new AppUiEmitter(config, app).emit(),
              ...new LocalWorkerEmitter(config, app).emit(),
              ...new AppEnvEmitter(config, app).emit(),
            ]
          : [
              ...new ApiEmitter(config, shapes).emit(),
              ...new ApiIndexEmitter(config).emit(),
              ...new ClientEmitter(config, shapes).emit(),
              ...new ClientIndexEmitter(config).emit(),
              ...new RouterEmitter(config, shapes).emit(),
              ...new ServerEmitter(config).emit(),
            ]),
      ...(config.tests.enabled ? new TestEmitter(config, shapes).emit() : []),
    ]);
  }

  /** One table's vertical: metadata, services and its RPC adapter. */
  static table(input: GenerateConfig, tableName: string): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const table = ProjectBuilder.find(config, tableName);

    if (!ConfigResolver.included(config).some((candidate) => candidate.name === table.name)) {
      throw new GenerateError(
        "EXCLUDED_TABLE",
        `Table ${table.name} is excluded by the generate configuration.`,
      );
    }

    return ProjectBuilder.finalise(ProjectBuilder.vertical(config, new TableShape(config, table)));
  }

  /** The scaffold for a use case and its transport-neutral adapter. */
  static useCase(input: GenerateConfig, name: string): GeneratedFile[] {
    return ProjectBuilder.finalise(new UseCaseEmitter(ConfigResolver.resolve(input), name).emit());
  }

  /** The scaffold for a mutation with an authorization hook. */
  static mutation(input: GenerateConfig, name: string): GeneratedFile[] {
    return ProjectBuilder.finalise(new MutationEmitter(ConfigResolver.resolve(input), name).emit());
  }

  /** Generated use cases, their created-once policies and the transport adapter. */
  static queryUseCases(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);

    return ProjectBuilder.finalise([
      ...new QueryPolicyEmitter(config).emit(),
      ...new QueryUseCasesEmitter(config).emit(),
      ...new QueryRpcEmitter(config).emit(),
    ]);
  }

  /** Generated capability use cases and their transport adapters. */
  static capabilityUseCases(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);

    return ProjectBuilder.finalise([
      ...new CapabilityUseCasesEmitter(config).emit(),
      ...new CapabilityRpcEmitter(config).emit(),
    ]);
  }

  /** The scaffold for a scheduling or transport cell. */
  static cell(input: GenerateConfig, name: string): GeneratedFile[] {
    return ProjectBuilder.finalise(new CellEmitter(ConfigResolver.resolve(input), name).emit());
  }

  /** The Worker entry that serves the RPC API. */
  static server(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new ServerEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** Schema-derived validators. */
  static validation(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    return ProjectBuilder.finalise(new ValidationEmitter(config, shapes).emit());
  }

  /** Server read models and their browser loaders. */
  static datasets(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new DatasetEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** The outbox/cursor sync scaffold. */
  static sync(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new SyncEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** Generated operational screens. */
  static opsScreens(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new OpsScreenEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** The offline service worker and web app manifest. */
  static pwa(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new PwaEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** Generated internationalization catalogs. */
  static i18n(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new I18nEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** One generated CRUD screen. */
  static screen(input: GenerateConfig, tableName: string): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const table = ProjectBuilder.find(config, tableName);
    const shape = new TableShape(config, table);
    return ProjectBuilder.finalise(new ScreenEmitter(config, shape).emit());
  }

  /** Every configured screen, or one per included table when none are configured. */
  static screens(input: GenerateConfig, all = false): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    if (!all && config.screens.length === 0) return [];
    const screens =
      config.screens.length === 0
        ? shapes.map((shape) => ({ shape, screen: { table: shape.table.name } }))
        : config.screens.map((screen) => {
            const shape = shapes.find((candidate) => candidate.table.name === screen.table);
            if (shape === undefined) {
              throw new GenerateError(
                "UNKNOWN_TABLE",
                `screens names ${screen.table}, which is not an included table.`,
              );
            }
            return { shape, screen };
          });
    return ProjectBuilder.finalise(
      screens.flatMap(({ shape, screen }) => new ScreenEmitter(config, shape, screen).emit()),
    );
  }

  /** Generated test scaffolds. */
  static tests(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    return ProjectBuilder.finalise(new TestEmitter(config, shapes).emit());
  }

  /** The client router for generated dotted paths. */
  static router(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    return ProjectBuilder.finalise(new RouterEmitter(config, shapes).emit());
  }

  /** Deployment recipes. */
  static deployment(input: GenerateConfig): GeneratedFile[] {
    return ProjectBuilder.finalise(new DeploymentEmitter(ConfigResolver.resolve(input)).emit());
  }

  /** Table names a project would generate, in schema order. */
  static tableNames(input: GenerateConfig): string[] {
    return ConfigResolver.included(ConfigResolver.resolve(input)).map((table) => table.name);
  }

  private static configuredScreens(
    config: ResolvedConfig,
    shapes: readonly TableShape[],
  ): GeneratedFile[] {
    if (config.screens.length === 0) return [];
    return config.screens.flatMap((screen) => {
      const shape = shapes.find((candidate) => candidate.table.name === screen.table);
      if (shape === undefined) {
        throw new GenerateError(
          "UNKNOWN_TABLE",
          `screens names ${screen.table}, which is not an included table.`,
        );
      }
      return new ScreenEmitter(config, shape, screen).emit();
    });
  }

  private static vertical(config: ResolvedConfig, shape: TableShape): GeneratedFile[] {
    return [
      ...new TableEmitter(config, shape).emit(),
      ...new ServiceEmitter(config, shape).emit(),
      ...new RpcEmitter(config, shape).emit(),
    ];
  }

  private static finalise(files: GeneratedFile[]): GeneratedFile[] {
    const byPath = new Map<string, GeneratedFile>();

    for (const file of files) {
      const existing = byPath.get(file.path);
      if (existing !== undefined && existing.content !== file.content) {
        throw new GenerateError(
          "DUPLICATE_PATH",
          `Two generated files target ${file.path} with different contents. Check the layout.`,
        );
      }
      byPath.set(file.path, file);
    }

    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  private static find(config: ResolvedConfig, tableName: string): TableSchema {
    const table = config.schema.tables.find((candidate) => candidate.name === tableName);
    if (table === undefined) {
      throw new GenerateError(
        "UNKNOWN_TABLE",
        `Table ${tableName} is not in the schema. Known tables: ${config.schema.tables
          .map((candidate) => candidate.name)
          .join(", ")}.`,
      );
    }
    return table;
  }
}
