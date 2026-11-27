// Scaffolds, runs, and packages a Tauri v2 desktop shell for a Kerpa app.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { SdkLocator } from "./SdkLocator.js";
import { TauriPreset, type DesktopConfig } from "./TauriPreset.js";

export interface DesktopInitOptions {
  /** Overwrite files that already exist. Defaults to `false`. */
  force?: boolean;
}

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

  init(options: DesktopInitOptions = {}): string[] {
    const root = resolve(this.root);
    const targets = TauriPreset.files(this.config).map((file) => ({
      path: file.path,
      absolute: resolveInside(root, file.path),
      content: file.content,
    }));

    if (options.force !== true) {
      const existing = targets.filter((file) => existsSync(file.absolute));
      if (existing.length > 0) {
        throw new Error(
          `Refusing to overwrite ${existing.map((file) => file.path).join(", ")}. Pass --force to replace generated desktop files.`,
        );
      }
    }

    const written: string[] = [];
    for (const file of targets) {
      mkdirSync(dirname(file.absolute), { recursive: true });
      writeFileSync(file.absolute, file.content);
      written.push(file.path);
    }
    return written;
  }

  async dev(options: DesktopDevOptions = {}): Promise<number> {
    const tauriDir = this.tauriDir();
    const healthUrl = options.healthUrl ?? this.config.devUrl ?? "http://127.0.0.1:3000";
    let companion: ChildProcess | undefined;

    try {
      if (options.serveCommand && !(await isReachable(healthUrl))) {
        companion = await spawnCompanion(options.serveCommand, this.root);
        await waitForReachable(healthUrl, options.timeoutSeconds ?? 60);
      }

      return await runCargo(["tauri", "dev"], tauriDir);
    } finally {
      if (companion && !companion.killed) companion.kill("SIGTERM");
    }
  }

  async package(options: DesktopBuildOptions = {}): Promise<number> {
    const args = ["tauri", "build"];
    if (options.debug) args.push("--debug");
    if (options.target) args.push("--target", options.target);
    if (options.bundles) args.push("--bundles", options.bundles);
    return runCargo(args, this.tauriDir());
  }

  private tauriDir(): string {
    return resolveInside(resolve(this.root), this.config.tauriDir ?? "src-tauri");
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

function spawnCompanion(
  command: { command: string; args?: string[]; cwd?: string },
  root: string,
): Promise<ChildProcess> {
  return new Promise((resolveChild, reject) => {
    const child = spawn(command.command, command.args ?? [], {
      cwd: command.cwd ?? root,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("spawn", () => resolveChild(child));
  });
}

function resolveInside(root: string, path: string): string {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Desktop path ${JSON.stringify(path)} must stay inside the project root.`);
  }
  return absolute;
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
