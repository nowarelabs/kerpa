// Builds the full set of generated files for a project.
//
// `buildProject` is the whole schema; `buildTable` is one vertical and does not
// touch the registry or the API. Both return files in sorted path order, so a
// caller can diff two runs directly.

import type { TableSchema } from "@kerpa/schema";

import { GenerateError, includedTables, resolveConfig, type GenerateConfig } from "./config.js";
import * as emit from "./emit.js";
import { shapeTable, type TableShape } from "./table.js";
import type { GeneratedFile } from "./types.js";

export function verticalFiles(
  config: ReturnType<typeof resolveConfig>,
  shape: TableShape,
): GeneratedFile[] {
  const files = [emit.emitTableFile(config, shape), ...emit.emitServiceFiles(config, shape)];
  const rpc = emit.emitRpcFile(config, shape);
  if (rpc !== null) files.push(rpc);
  return files;
}

function finalise(files: GeneratedFile[]): GeneratedFile[] {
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

/** Every file a project needs for the configured schema. */
export function buildProject(input: GenerateConfig): GeneratedFile[] {
  const config = resolveConfig(input);
  const shapes = includedTables(config).map((table) => shapeTable(config, table));

  return finalise([
    emit.emitSchemaFile(config),
    emit.emitRelationsFile(config),
    emit.emitPlannerFile(config),
    emit.emitNormalisersFile(config),
    ...shapes.flatMap((shape) => verticalFiles(config, shape)),
    emit.emitRegistryFile(config, shapes),
    emit.emitRegistryIndexFile(config),
    emit.emitApiFile(config, shapes),
    emit.emitApiIndexFile(config),
  ]);
}

/** One table's vertical: metadata, services and its RPC adapter. */
export function buildTable(input: GenerateConfig, tableName: string): GeneratedFile[] {
  const config = resolveConfig(input);
  const table = findTable(config, tableName);

  if (!includedTables(config).some((candidate) => candidate.name === table.name)) {
    throw new GenerateError(
      "EXCLUDED_TABLE",
      `Table ${table.name} is excluded by the generate configuration.`,
    );
  }

  return finalise(verticalFiles(config, shapeTable(config, table)));
}

/** The scaffold for a use case and its transport-neutral adapter. */
export function buildUseCase(input: GenerateConfig, name: string): GeneratedFile[] {
  return finalise(emit.emitUseCaseFiles(resolveConfig(input), name));
}

/** The scaffold for a scheduling or transport cell. */
export function buildCell(input: GenerateConfig, name: string): GeneratedFile[] {
  return finalise([emit.emitCellFile(resolveConfig(input), name)]);
}

/** Table names a project would generate, in schema order. */
export function generatedTableNames(input: GenerateConfig): string[] {
  return includedTables(resolveConfig(input)).map((table) => table.name);
}

function findTable(config: ReturnType<typeof resolveConfig>, tableName: string): TableSchema {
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
