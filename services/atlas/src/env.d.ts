declare global {
  namespace Cloudflare {
    interface Env {
      /** The loopback SQLite process this Worker reaches over a service binding. */
      ATLAS_DB: {
        fetch(input: string | Request, init?: RequestInit): Promise<Response>;
      };
    }
  }

  interface Env extends Cloudflare.Env {}
}

export {};
