// Builds the whole set of generated files, or one vertical at a time.
//
// `build` is the schema; `table` is one table and does not touch the registry
// or the API. Both return files in sorted path order, so a caller can diff two
// runs directly.

import type { TableSchema } from "@kerpa/schema";

import { ApiEmitter } from "./ApiEmitter.js";
import { ApiIndexEmitter } from "./ApiIndexEmitter.js";
import { CapabilityRpcEmitter } from "./CapabilityRpcEmitter.js";
import { CapabilityUseCasesEmitter } from "./CapabilityUseCasesEmitter.js";
import { CellEmitter } from "./CellEmitter.js";
import { ClientEmitter } from "./ClientEmitter.js";
import { ClientIndexEmitter } from "./ClientIndexEmitter.js";
import { ConfigResolver } from "./ConfigResolver.js";
import { GenerateError } from "./GenerateError.js";
import { NormalisersEmitter } from "./NormalisersEmitter.js";
import { PlannerEmitter } from "./PlannerEmitter.js";
import { QueryPolicyEmitter } from "./QueryPolicyEmitter.js";
import { QueryRpcEmitter } from "./QueryRpcEmitter.js";
import { QueryUseCasesEmitter } from "./QueryUseCasesEmitter.js";
import { RegistryEmitter } from "./RegistryEmitter.js";
import { RegistryIndexEmitter } from "./RegistryIndexEmitter.js";
import { RelationsEmitter } from "./RelationsEmitter.js";
import { RpcEmitter } from "./RpcEmitter.js";
import { SchemaEmitter } from "./SchemaEmitter.js";
import { ServerEmitter } from "./ServerEmitter.js";
import { ServiceEmitter } from "./ServiceEmitter.js";
import { TableEmitter } from "./TableEmitter.js";
import { TableShape } from "./TableShape.js";
import { UseCaseEmitter } from "./UseCaseEmitter.js";
import type { GenerateConfig, GeneratedFile, ResolvedConfig } from "./types.js";

export class ProjectBuilder {
  /** Every file a project needs for the configured schema. */
  static build(input: GenerateConfig): GeneratedFile[] {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));

    return ProjectBuilder.finalise([
      ...new SchemaEmitter(config).emit(),
      ...new RelationsEmitter(config).emit(),
      ...new PlannerEmitter(config).emit(),
      ...new NormalisersEmitter(config).emit(),
      ...shapes.flatMap((shape) => ProjectBuilder.vertical(config, shape)),
      ...new RegistryEmitter(config, shapes).emit(),
      ...(config.emitRegistryIndex ? new RegistryIndexEmitter(config).emit() : []),
      ...new QueryPolicyEmitter(config).emit(),
      ...new QueryUseCasesEmitter(config).emit(),
      ...new QueryRpcEmitter(config).emit(),
      ...new CapabilityUseCasesEmitter(config).emit(),
      ...new CapabilityRpcEmitter(config).emit(),
      ...new ApiEmitter(config, shapes).emit(),
      ...new ApiIndexEmitter(config).emit(),
      ...new ClientEmitter(config, shapes).emit(),
      ...new ClientIndexEmitter(config).emit(),
      ...new ServerEmitter(config).emit(),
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

  /** Table names a project would generate, in schema order. */
  static tableNames(input: GenerateConfig): string[] {
    return ConfigResolver.included(ConfigResolver.resolve(input)).map((table) => table.name);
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
