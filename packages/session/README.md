# `@kerpa/session`

Session lifecycle for a Kerpa client: persisted sign-in, one gateway, an
optional normalized directory, and expiry that is checked from session data
rather than trusted from a timer.

The package knows no backend URL, role vocabulary or PIN policy. The
application supplies a `SessionGateway` that performs the real authentication
exchange.

## Gateway and vault

```ts
import type { SessionData, SessionGateway, SignInResult } from "@kerpa/session";

interface User {
  id: string;
  name: string;
}

class ApiGateway implements SessionGateway<User> {
  signIn(credentials: unknown): Promise<SignInResult<User>> {
    return this.client.call("auth.signIn", credentials);
  }

  authenticate(token: string): Promise<SignInResult<User>> {
    return this.client.call("auth.authenticate", { token });
  }

  signOut(session: SessionData<User>): Promise<void> {
    return this.client.call("auth.signOut", { token: session.token });
  }
}
```

A `SignInResult` carries the session and, optionally, `directory` rows to
hydrate.

Only the token is persisted. The user, roles and expiry come back from the
gateway on restore, so stale authorization data is never trusted from disk.

```ts
import { LocalStorageVault, MemoryVault } from "@kerpa/session";

new LocalStorageVault("my-app.session"); // default key: "kerpa.session"
new MemoryVault(); // tests and non-browser hosts
```

## Lifecycle

```ts
import { Directory, SessionManager } from "@kerpa/session";

const sessions = new SessionManager<User>({
  gateway: new ApiGateway(),
  vault: new LocalStorageVault("my-app.session"),
  directory: new Directory<User>({ key: (user) => user.id }),
});

await sessions.start(); // restore + arm expiry
await sessions.signIn(credentials);
await sessions.refresh();
await sessions.signOut();
```

`sessions.data`, `user`, `roles`, `permissions`, `signedIn` and `expired` are
derived from the current session. `subscribe()` reports every change, including
expiry and sign-out.

Restore semantics are deliberate:

- no token: signed out, no network call;
- network failure: the error propagates and the token is kept for the next
  start;
- an expired or rejected session: the token is cleared and the session is null.

`stop()` cancels the expiry timer without changing the session.

## Local adoption

Not every credential round-trips to the backend. A till verifies a PIN against
a loaded directory, a cookie exchange completes in the page, and a test already
holds the session it wants. `use()` adopts that verified session; `clear()`
drops it locally when the backend is unreachable or the credential was local
only.

```ts
sessions.use(verifiedSession); // applies now, persists the token in the background
sessions.clear(); // applies null now, clears the vault in the background
```

Both are synchronous by design: the caller has already decided, so the UI must
not wait for storage.

## Expiry

`SessionExpiry` is arithmetic over `expiresAt`:

```ts
SessionExpiry.expired(session, Date.now());
SessionExpiry.remaining(session, Date.now());
SessionExpiry.assert(session, Date.now()); // throws SessionError("EXPIRED")
```

`SessionManager` checks expiry before accepting a session and schedules one
local expiry for the remaining time. A test can replace `clock` with a recording
`SessionClock`, or call `expire()` directly.

## Directory hydration

`Directory<T>` is a small normalized set keyed by the application's `key`. A
`SignInResult.directory` replaces it on sign-in and on restore; `upsert`,
`remove`, `clear`, `get`, `all` and `subscribe` cover the rest.

## Classes

| Class            | Responsibility                                   |
| :--------------- | :----------------------------------------------- |
| `SessionManager` | Sign-in, restore, refresh, sign-out and expiry.  |
| `SessionExpiry`  | Expiry arithmetic and assertion.                 |
| `SessionClock`   | Time and timer seam.                             |
| `Directory`      | One normalized row set carried with the session. |
| `SessionError`   | Stable failure code.                             |
| `SessionVault`   | `MemoryVault`, `LocalStorageVault`, `CookieVault`. |

Types: `SessionData`, `SignInResult`, `SessionGateway`, `SessionVault`,
`DirectoryOptions`.

## Runtime

The package is browser/worker code and never imports `node:*`. Cookie-based
sessions can replace the vault with an in-memory implementation and let the
browser carry the credential.
