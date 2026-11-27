// Scaffolds, runs, and packages a Tauri v2 desktop shell for a Kerpa app.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { SdkLocator } from "./SdkLocator.js";
import { TauriPreset, type DesktopConfig } from "./TauriPreset.js";

export interface DesktopBuildOptions {
  target?: string;
  bundles?: string;
  debug?: boolean;
}

export interface DesktopDevOptions {
  /** Optional command to start the local web server when `devUrl` is not yet reachable. */
  serveCommand?: { command: string; args?: string[]; cwd?: string };
  /** Health URL polled before launching Tauri. Defaults to `config.devUrl`. */
  healthUrl?: string;
  /** Maximum seconds to wait for `healthUrl`. Defaults to 60. */
  timeoutSeconds?: number;
}

export class DesktopRunner {
  constructor(
    private readonly root: string,
    private readonly config: DesktopConfig,
  ) {}

  init(): string[] {
    const written: string[] = [];
    for (const file of TauriPreset.files(this.config)) {
      const abs = join(this.root, file.path);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, file.content);
      written.push(file.path);
    }
    return written;
  }

  async dev(options: DesktopDevOptions = {}): Promise<number> {
    const tauriDir = join(this.root, this.config.tauriDir ?? "src-tauri");
    const healthUrl = options.healthUrl ?? this.config.devUrl ?? "http://127.0.0.1:3000";
    let companion: ChildProcess | undefined;

    if (options.serveCommand && !(await isReachable(healthUrl))) {
      companion = spawn(options.serveCommand.command, options.serveCommand.args ?? [], {
        cwd: options.serveCommand.cwd ?? this.root,
        stdio: "inherit",
      });
      await waitForReachable(healthUrl, options.timeoutSeconds ?? 60);
    }

    try {
      return await runCargo(["tauri", "dev"], tauriDir);
    } finally {
      if (companion && !companion.killed) companion.kill("SIGTERM");
    }
  }

  async package(options: DesktopBuildOptions = {}): Promise<number> {
    const tauriDir = join(this.root, this.config.tauriDir ?? "src-tauri");
    const args = ["tauri", "build"];
    if (options.debug) args.push("--debug");
    if (options.target) args.push("--target", options.target);
    if (options.bundles) args.push("--bundles", options.bundles);
    return runCargo(args, tauriDir);
  }
}

function runCargo(args: string[], cwd: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn("cargo", args, {
      cwd,
      stdio: "inherit",
      env: SdkLocator.cargoEnv(),
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function isReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForReachable(url: string, timeoutSeconds: number): Promise<void> {
  for (let i = 0; i < timeoutSeconds; i += 1) {
    if (await isReachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Desktop server did not become reachable at ${url} within ${timeoutSeconds}s.`);
}
