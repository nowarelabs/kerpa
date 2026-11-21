// JSON-RPC server for TypeScript content mappers.
//
// `BaseMapper` owns the transport and lifecycle: LSP framing on stdin/stdout,
// protocol negotiation, request dispatch and error replies. A mapper subclass
// only says what a transformed file becomes.
//
// See https://github.com/microsoft/typescript-go/tree/main/internal/contentmapper

import { dirname } from "node:path";

import { Template, TEMPLATE_EXTENSION } from "./template.js";
import { findTemplate, importSpecifier } from "./pages.js";

const PROTOCOL_VERSION = 1;
// linkedom reports positions in JavaScript string indices, which are UTF-16
// code units, so the compiler must use the same coordinate space.
const POSITION_ENCODING = "utf-16";
const DIAGNOSTIC_SOURCE = "kerpa-template";
const VIRTUAL_EXTENSION = ".ts";
const HEADER_SEPARATOR = Buffer.from("\r\n\r\n");

export class MapperError extends Error {
  /** @param {number} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = "MapperError";
    this.code = code;
  }
}

export class BaseMapper {
  /** @type {Buffer} */
  #pending = Buffer.alloc(0);

  /** @param {{ stdin?: NodeJS.ReadableStream, stdout?: NodeJS.WritableStream }} [io] */
  run(io = process) {
    io.stdin.on("data", (chunk) => {
      this.#pending = Buffer.concat([this.#pending, chunk]);
      this.#drain(io);
    });
    io.stdin.on("end", () => {
      process.exitCode = 0;
    });
    io.stdout.on("error", (error) => {
      // The compiler closed the pipe; there is nowhere left to report it.
      if (error.code === "EPIPE") process.exit(0);
      throw error;
    });
  }

  /** @param {Record<string, unknown>} _params */
  onInitialize(_params) {
    return { protocolVersion: PROTOCOL_VERSION };
  }

  onOpenProject() {
    return {};
  }

  onCloseProject() {
    return {};
  }

  /** @param {Record<string, unknown>} _params */
  onTransform(_params) {
    throw new MapperError(-32601, "transform is not implemented");
  }

  /** @param {{ stdout: NodeJS.WritableStream }} io */
  #drain(io) {
    for (;;) {
      const headerEnd = this.#pending.indexOf(HEADER_SEPARATOR);
      if (headerEnd === -1) return;

      const header = this.#pending.subarray(0, headerEnd).toString("ascii");
      const contentLength = readContentLength(header);
      if (contentLength === undefined) {
        process.stderr.write("content mapper: missing or invalid Content-Length header\n");
        process.exit(1);
      }

      const bodyStart = headerEnd + HEADER_SEPARATOR.length;
      const bodyEnd = bodyStart + contentLength;
      if (this.#pending.length < bodyEnd) return;

      const body = this.#pending.subarray(bodyStart, bodyEnd).toString("utf8");
      this.#pending = this.#pending.subarray(bodyEnd);
      this.#handle(body, io);
    }
  }

  /** @param {string} body @param {{ stdout: NodeJS.WritableStream }} io */
  #handle(body, io) {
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

    // Responses from the compiler are not expected; notifications are ignored
    // because every mapper request currently expects a result.
    if (typeof message.method !== "string") return;

    const id = message.id ?? null;
    if (id === null) return;

    try {
      const result = this.#dispatch(message.method, message.params ?? {});
      send(io, { jsonrpc: "2.0", id, result });
    } catch (error) {
      const code = error instanceof MapperError ? error.code : -32603;
      const text = error instanceof Error ? error.message : String(error);
      send(io, { jsonrpc: "2.0", id, error: { code, message: text } });
    }
  }

  /** @param {string} method @param {Record<string, unknown>} params */
  #dispatch(method, params) {
    switch (method) {
      case "initialize": {
        const result = {
          ...this.onInitialize(params),
          positionEncoding: POSITION_ENCODING,
          diagnosticSource: DIAGNOSTIC_SOURCE,
        };

        // Earlier protocol revisions did not send a version. Echo it back only
        // when the compiler supplied one.
        if (params.protocolVersion === undefined) delete result.protocolVersion;
        else if (params.protocolVersion !== PROTOCOL_VERSION) {
          throw new MapperError(
            -32602,
            `Unsupported protocol version ${JSON.stringify(params.protocolVersion)}`,
          );
        }

        return result;
      }

      case "openProject":
        return this.onOpenProject();
      case "closeProject":
        return this.onCloseProject();
      case "transform":
        return this.onTransform(params);
      default:
        throw new MapperError(-32601, `Unknown method ${method}`);
    }
  }
}

export class TemplateMapper extends BaseMapper {
  onTransform(params) {
    if (typeof params.fileName !== "string") {
      throw new MapperError(-32602, "transform requires a fileName");
    }

    if (typeof params.content !== "string") {
      throw new MapperError(-32602, "transform requires content");
    }

    const fileName = params.fileName;
    const { template, diagnostics } = Template.parse(params.content, { fileName });

    return {
      text: template?.moduleSource({ importSpecifier: specifierFor(fileName) }) ?? "",
      extension: VIRTUAL_EXTENSION,
      diagnostics,
    };
  }
}

/**
 * Resolve a child template id to a relative specifier. The mapper sees one file
 * and no project discovery, so it looks around the referencing file and falls
 * back to the sibling convention.
 *
 * @param {string} fileName
 * @returns {(id: string) => string}
 */
function specifierFor(fileName) {
  const fromDir = dirname(fileName);

  return (id) => {
    const target = findTemplate(id, fromDir);
    return target ? importSpecifier(fromDir, target) : `./${id}${TEMPLATE_EXTENSION}`;
  };
}

/** @param {string} header */
function readContentLength(header) {
  for (const line of header.split("\r\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;

    const name = line.slice(0, separator).trim().toLowerCase();
    if (name !== "content-length") continue;

    const value = Number.parseInt(line.slice(separator + 1).trim(), 10);
    return Number.isInteger(value) && value >= 0 ? value : undefined;
  }

  return undefined;
}

/**
 * @param {{ stdout: NodeJS.WritableStream }} io
 * @param {unknown} message
 */
function send(io, message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  io.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  io.stdout.write(body);
}
