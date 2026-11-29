import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { SqlFile } from "./query.js";
import { SchemaContext } from "./schema.js";
import { moduleSource, queryTypeName } from "./typing.js";

const PROTOCOL_VERSION = 1;
const POSITION_ENCODING = "utf-16";
const DIAGNOSTIC_SOURCE = "kerpa-sql";
const HEADER_SEPARATOR = Buffer.from("\r\n\r\n");

export class MapperError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MapperError";
    this.code = code;
  }
}

export class BaseMapper {
  #pending = Buffer.alloc(0);

  run(io = process) {
    io.stdin.on("data", (chunk) => {
      this.#pending = Buffer.concat([this.#pending, chunk]);
      this.#drain(io);
    });
    io.stdin.on("end", () => {
      process.exitCode = 0;
    });
    io.stdout.on("error", (error) => {
      if (error.code === "EPIPE") process.exit(0);
      throw error;
    });
  }

  onInitialize() {
    return { protocolVersion: PROTOCOL_VERSION };
  }

  async onOpenProject() {
    return {};
  }

  async onCloseProject() {
    return {};
  }

  async onTransform() {
    throw new MapperError(-32601, "transform is not implemented");
  }

  #drain(io) {
    for (;;) {
      const headerEnd = this.#pending.indexOf(HEADER_SEPARATOR);
      if (headerEnd === -1) return;
      const header = this.#pending.subarray(0, headerEnd).toString("ascii");
      const contentLength = readContentLength(header);
      if (contentLength === undefined) {
        process.stderr.write("sql mapper: missing or invalid Content-Length header\n");
        process.exit(1);
      }
      const bodyStart = headerEnd + HEADER_SEPARATOR.length;
      const bodyEnd = bodyStart + contentLength;
      if (this.#pending.length < bodyEnd) return;
      const body = this.#pending.subarray(bodyStart, bodyEnd).toString("utf8");
      this.#pending = this.#pending.subarray(bodyEnd);
      void this.#handle(body, io);
    }
  }

  async #handle(body, io) {
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      send(io, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    if (message === null || typeof message !== "object") {
      send(io, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
      return;
    }
    if (typeof message.method !== "string" || message.id == null) return;

    try {
      const result = await this.#dispatch(message.method, message.params ?? {});
      send(io, { jsonrpc: "2.0", id: message.id, result });
    } catch (error) {
      send(io, {
        jsonrpc: "2.0",
        id: message.id,
        error: {
          code: error instanceof MapperError ? error.code : -32603,
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }

  async #dispatch(method, params) {
    switch (method) {
      case "initialize": {
        const result = { ...this.onInitialize(params) };
        if (params.protocolVersion === undefined) delete result.protocolVersion;
        else if (params.protocolVersion !== PROTOCOL_VERSION) {
          throw new MapperError(
            -32602,
            `Unsupported protocol version ${JSON.stringify(params.protocolVersion)}`,
          );
        }
        return {
          ...result,
          positionEncoding: POSITION_ENCODING,
          diagnosticSource: DIAGNOSTIC_SOURCE,
        };
      }
      case "openProject":
        return this.onOpenProject(params);
      case "closeProject":
        return this.onCloseProject(params);
      case "transform":
        return this.onTransform(params);
      default:
        throw new MapperError(-32601, `Unknown method ${method}`);
    }
  }
}

export class SqlMapper extends BaseMapper {
  #context;
  #contextRoot;

  async onOpenProject() {
    return {};
  }

  async onCloseProject() {
    this.#context?.close();
    this.#context = undefined;
    this.#contextRoot = undefined;
    return {};
  }

  async onTransform(params) {
    if (typeof params.fileName !== "string")
      throw new MapperError(-32602, "transform requires a fileName");
    if (typeof params.content !== "string")
      throw new MapperError(-32602, "transform requires content");
    if (!isQueryFile(params.fileName)) {
      return { text: "export {};\n", extension: ".ts", diagnostics: [] };
    }
    const root = projectRoot(params.fileName);
    if (root !== this.#contextRoot) {
      this.#context?.close();
      this.#context = await SchemaContext.load({ root });
      this.#contextRoot = root;
    }
    const query = await SqlFile.parse(params.content, {
      fileName: params.fileName,
      typeName: contentTypeName(params.fileName),
      schema: this.#context,
    });
    return { text: moduleSource(query), extension: ".ts", diagnostics: query.diagnostics };
  }
}

function isQueryFile(fileName) {
  return fileName.replaceAll("\\", "/").includes("/src/db/queries/");
}

function projectRoot(fileName) {
  const normalized = fileName.replaceAll("\\", "/");
  const marker = "/src/db/queries/";
  const index = normalized.lastIndexOf(marker);
  if (index !== -1) return normalized.slice(0, index) || "/";

  let directory = dirname(resolve(fileName));
  for (;;) {
    if (
      existsSync(join(directory, "src/db/migrations")) ||
      existsSync(join(directory, "src/db/schema.json"))
    ) {
      return directory;
    }
    const parent = dirname(directory);
    if (parent === directory) return process.cwd();
    directory = parent;
  }
}

function contentTypeName(fileName) {
  const normalized = fileName.replaceAll("\\", "/");
  const marker = "/src/db/queries/";
  const index = normalized.lastIndexOf(marker);
  return index === -1 ? undefined : queryTypeName(normalized.slice(index + marker.length), "");
}

function readContentLength(header) {
  for (const line of header.split("\r\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    if (line.slice(0, separator).trim().toLowerCase() !== "content-length") continue;
    const value = Number.parseInt(line.slice(separator + 1).trim(), 10);
    return Number.isInteger(value) && value >= 0 ? value : undefined;
  }
  return undefined;
}

function send(io, message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  io.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  io.stdout.write(body);
}
