// Orchestrates companion services, watchers, optional HTTP proxying, and
// workerd during `kerpa dev`.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { createServer, request as httpRequest, type Server } from "node:http";
import { dirname, join } from "node:path";

import { consola } from "consola";
import { pascalCase } from "scule";

import { BuildCommand } from "../commands/build.js";
import { ClientCommand } from "../commands/client.js";
import { CssCommand } from "../commands/css.js";
import { defaultPort } from "../commands/start.js";
import { TypesCommand } from "../commands/types.js";
import type { ProjectContext } from "../context.js";
import type { CompanionServiceConfig, KerpaConfig } from "../project-config.js";
import { exit, Runner, waitForHttp } from "../runner.js";
import { CapnpGenerator } from "../shell/capnp-generator.js";
import { resolveProjectParts } from "../shell/resolve.js";

export interface DevRunOptions {
  port?: string;
  build: boolean;
  watch: boolean;
}

export class DevOrchestrator {
  private readonly children: ChildProcess[] = [];
  private readonly watchers: FSWatcher[] = [];
  private proxyServer?: Server;
  private shuttingDown = false;

  constructor(
    private readonly context: ProjectContext,
    private readonly config: KerpaConfig,
  ) {}

  async run(options: DevRunOptions): Promise<void> {
    const parts = resolveProjectParts(this.context, this.config);
    const externalPort = String(options.port ?? defaultPort(this.context, this.config.shell?.port));
    const proxyMap = this.config.dev?.proxy ?? {};
    const hasProxy = Object.keys(proxyMap).length > 0;
    const workerPort = hasProxy ? String(Number(externalPort) + 1) : externalPort;

    const cleanup = () => this.stopAll();
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);

    try {
      const injectedEnv = await this.startCompanions();

      if (options.build) {
        await new BuildCommand().run(this.context);
      }

      const capnpPath = this.resolveDevCapnp(parts, injectedEnv);
      const workerChild = new Runner(this.context).start(
        "workerd",
        ["serve", capnpPath, "--socket-addr", `http=*:${workerPort}`],
        injectedEnv,
      );
      this.children.push(workerChild);

      let workerStopped: number | undefined;
      const workerFinished = exit(workerChild).then((code) => (workerStopped = code));

      await waitForHttp(`http://127.0.0.1:${workerPort}${parts.healthPath}`, () => workerStopped);

      if (hasProxy) {
        await this.startProxy(Number(externalPort), Number(workerPort), proxyMap);
      }

      if (options.watch && this.config.dev?.watch !== false) {
        this.startWatchers(parts);
      }

      consola.success(
        `Kerpa ${pascalCase(this.context.name)} dev -> http://localhost:${externalPort}`,
      );

      process.exitCode = await workerFinished;
    } finally {
      process.off("SIGINT", cleanup);
      process.off("SIGTERM", cleanup);
      this.stopAll();
    }
  }

  private async startCompanions(): Promise<Record<string, string>> {
    const injected: Record<string, string> = {};
    const services = this.config.dev?.services ?? [];

    for (const service of services) {
      await this.startCompanion(service, injected);
    }

    return injected;
  }

  private async startCompanion(
    service: CompanionServiceConfig,
    injected: Record<string, string>,
  ): Promise<void> {
    consola.start(`Starting companion service: ${service.name}`);
    const cwd = service.cwd ? this.context.path(service.cwd) : this.context.root;
    const child = spawn(service.command, service.args ?? [], {
      cwd,
      stdio: "inherit",
      env: { ...process.env, ...injected, ...service.env },
    });
    this.children.push(child);

    let stopped: number | undefined;
    void exit(child).then((code) => {
      stopped = code;
      if (!this.shuttingDown) {
        consola.warn(`Companion service "${service.name}" exited with code ${code}`);
      }
    });

    if (service.healthUrl) {
      await waitForHttp(service.healthUrl, () => stopped);
    }

    if (service.urlEnvVar) {
      const url =
        service.urlValue ?? (service.port ? `http://127.0.0.1:${service.port}` : undefined);
      if (url) injected[service.urlEnvVar] = url;
    }
  }

  private resolveDevCapnp(
    parts: ReturnType<typeof resolveProjectParts>,
    bindingOverrides: Record<string, string>,
  ): string {
    if (this.context.has("workerd.capnp") && Object.keys(bindingOverrides).length === 0) {
      return "workerd.capnp";
    }

    if (!this.config.shell && this.context.has("workerd.capnp")) {
      return "workerd.capnp";
    }

    const out = this.context.path("node_modules", ".cache", "kerpa", "workerd.dev.capnp");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(
      out,
      CapnpGenerator.generate({
        projectName: this.context.name,
        config: this.config,
        hasClient: parts.hasClient,
        hasHtml: parts.hasHtml,
        hasCss: parts.hasCss,
        bindingOverrides,
      }),
    );
    return out;
  }

  private startWatchers(parts: ReturnType<typeof resolveProjectParts>): void {
    const templateRoot = parts.templatesDir
      ? this.context.path(parts.templatesDir)
      : this.context.has("src")
        ? this.context.path("src")
        : undefined;

    if (templateRoot) {
      let timer: NodeJS.Timeout | undefined;
      const watcher = watch(templateRoot, { recursive: true }, (_event, filename) => {
        if (!filename || !filename.endsWith(".template.html")) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          void this.rebuildTemplates(parts);
        }, 120);
      });
      this.watchers.push(watcher);
    }

    if (parts.hasCss && parts.cssInput) {
      const cssAbs = this.context.path(parts.cssInput);
      let cssTimer: NodeJS.Timeout | undefined;
      const watcher = watch(dirname(cssAbs), (_event, filename) => {
        if (!filename || !join(dirname(cssAbs), filename).endsWith(".css")) return;
        clearTimeout(cssTimer);
        cssTimer = setTimeout(() => {
          void new CssCommand().run(this.context).catch((err) => {
            consola.error(err instanceof Error ? err.message : String(err));
          });
        }, 120);
      });
      this.watchers.push(watcher);
    }
  }

  private async rebuildTemplates(parts: ReturnType<typeof resolveProjectParts>): Promise<void> {
    try {
      await new TypesCommand().run(this.context, { _: [] });
      if (parts.hasClient) await new ClientCommand().run(this.context);
      consola.success("Templates rebuilt");
    } catch (error) {
      consola.error(error instanceof Error ? error.message : String(error));
    }
  }

  private startProxy(
    listenPort: number,
    workerPort: number,
    proxyMap: Record<string, string>,
  ): Promise<void> {
    const entries = Object.entries(proxyMap).sort((a, b) => b[0].length - a[0].length);
    const server = createServer((req, res) => {
      const urlPath = req.url ?? "/";
      const match = entries.find(([prefix]) => urlPath.startsWith(prefix));
      const targetBase = match ? match[1] : `http://127.0.0.1:${workerPort}`;
      const target = new URL(urlPath, targetBase);

      const upstream = httpRequest(
        target,
        { method: req.method, headers: req.headers },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on("error", (err) => {
        if (!res.headersSent) res.writeHead(502);
        res.end(`Proxy error: ${err.message}`);
      });
      req.pipe(upstream);
    });

    this.proxyServer = server;
    return new Promise((resolve) => {
      server.listen(listenPort, "127.0.0.1", () => resolve());
    });
  }

  private stopAll(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;

    for (const watcher of this.watchers.splice(0)) {
      watcher.close();
    }
    this.proxyServer?.close();
    for (const child of this.children.splice(0)) {
      if (!child.killed) child.kill("SIGTERM");
    }
  }
}
