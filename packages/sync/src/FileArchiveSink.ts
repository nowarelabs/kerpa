// Filesystem archive sink (Node only).
//
// Import this from a Node script or a local worker launcher, not from a
// workerd bundle. The object key is treated as a relative path below `root`;
// keys that escape the root are rejected.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

import { etag } from "./ArchiveSinks.js";
import type { ArchiveSink } from "./types.js";

export interface FileArchiveSinkOptions {
  root: string;
}

export class FileArchiveSink implements ArchiveSink {
  readonly root: string;

  constructor(options: FileArchiveSinkOptions) {
    this.root = resolve(options.root);
  }

  async put(key: string, body: string): Promise<{ etag: string; size: number }> {
    const target = resolve(this.root, key);
    if (target !== this.root && !target.startsWith(`${this.root}${sep}`)) {
      throw new Error(`Archive key "${key}" escapes ${this.root}.`);
    }

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body, "utf8");
    return { etag: etag(body), size: Buffer.byteLength(body, "utf8") };
  }
}
