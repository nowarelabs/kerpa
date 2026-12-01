// A session vault backed by an httpOnly cookie.
//
// The token never touches JavaScript: the browser attaches the cookie to every
// request and the server reads it. `read()` therefore always returns `null` and
// `write()`/`clear()` are no-ops. A project using cookie-based auth restores
// its session through an RPC (`auth.session()`) and adopts it with
// `sessions.use()`, rather than from a persisted token.

export class CookieVault {
  async read(): Promise<string | null> {
    return null;
  }

  async write(_token: string): Promise<void> {
    // The cookie is set by the server's Set-Cookie header.
  }

  async clear(): Promise<void> {
    // The cookie is cleared by the server.
  }
}
