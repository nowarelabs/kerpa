import { newWebSocketRpcSession, type RpcTarget } from "capnweb";

interface Api extends RpcTarget {
  ping(): string;
}

interface Config {
  backendUrl: string;
}

class KerpaBackend extends HTMLElement {
  connectedCallback(): void {
    this.innerHTML = `
      <main class="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-8 px-6 py-16">
        <header class="space-y-2">
          <p class="text-sm font-medium uppercase tracking-widest text-zinc-500">Kerpa</p>
          <h1 class="text-3xl font-semibold tracking-tight">Backend shell</h1>
        </header>
        <section class="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <dl class="grid gap-4 text-sm sm:grid-cols-2">
            <div class="space-y-1">
              <dt class="text-zinc-500">Shell</dt>
              <dd data-ref="shell" class="font-mono font-medium text-amber-700">loading</dd>
            </div>
            <div class="space-y-1">
              <dt class="text-zinc-500">Backend</dt>
              <dd data-ref="backend" class="font-mono break-all">unknown</dd>
            </div>
            <div class="space-y-1">
              <dt class="text-zinc-500">API</dt>
              <dd data-ref="api" class="font-mono font-medium text-amber-700">connecting</dd>
            </div>
          </dl>
        </section>
      </main>
    `;

    void this.load();
    void this.ping();
  }

  private async load(): Promise<void> {
    const shell = this.querySelector<HTMLElement>("[data-ref=shell]");
    const backend = this.querySelector<HTMLElement>("[data-ref=backend]");

    try {
      const config = (await fetch("/config.json").then((response) => {
        if (!response.ok) throw new Error(`config ${response.status}`);
        return response.json();
      })) as Config;

      if (shell) {
        shell.textContent = "ready";
        shell.classList.replace("text-amber-700", "text-emerald-700");
      }
      if (backend) backend.textContent = config.backendUrl;
    } catch {
      if (shell) {
        shell.textContent = "config unavailable";
        shell.classList.replace("text-amber-700", "text-red-700");
      }
    }
  }

  private async ping(): Promise<void> {
    const api = this.querySelector<HTMLElement>("[data-ref=api]");
    const session = newWebSocketRpcSession<Api>("/api");

    try {
      const result = await session.ping();
      if (api) {
        api.textContent = String(result);
        api.classList.replace("text-amber-700", "text-emerald-700");
      }
    } catch {
      if (api) {
        api.textContent = "unavailable";
        api.classList.replace("text-amber-700", "text-red-700");
      }
    } finally {
      session[Symbol.dispose]();
    }
  }
}

customElements.define("kerpa-backend", KerpaBackend);
