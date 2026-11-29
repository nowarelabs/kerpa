import type { SqlDiagnostic, SqlDiscoverOptions } from "./index.js";

export interface SqlQueriesOptions extends SqlDiscoverOptions {}

export interface SqlVitePlugin {
  name: string;
  enforce: "pre";
  buildStart(): Promise<void>;
  configureServer(server: any): Promise<void>;
  handleHotUpdate(context: any): Promise<any[] | undefined>;
  resolveId(source: string, importer: string | undefined): string | null;
  load(id: string): Promise<{ code: string; map: null } | null>;
}

export declare class SqlPlugin {
  constructor(options?: SqlQueriesOptions);
  readonly root: string;
  refresh(): Promise<import("./index.js").Queries>;
  check(): Promise<SqlDiagnostic[]>;
  runtimeFor(file: string): Promise<string>;
  relevant(file: string): boolean;
  invalidate(server: any, file: string): any[];
}

export declare function sqlQueries(options?: SqlQueriesOptions): SqlVitePlugin;
export declare function formatDiagnostics(
  diagnostics: readonly SqlDiagnostic[],
  root?: string,
): string;
