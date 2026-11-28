export declare class MapperError extends Error {
  readonly code: number;
}

export declare class SqlMapper {
  run(io?: { stdin: NodeJS.ReadableStream; stdout: NodeJS.WritableStream }): void;
}
