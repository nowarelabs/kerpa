# `@kerpa/auth`

better-auth wrapped as a Kerpa RPC adapter.

```ts
import { createAuth, AuthRpc } from "@kerpa/auth";

const { auth, AuthRpc } = createAuth({ secret: process.env.AUTH_SECRET });
const rpc = new AuthRpc(auth);
```

`AuthRpc extends RpcTarget` and exposes `signUp`, `signIn`, `signOut`, `session`
and `directory`, returning `@kerpa/backend` `Result` values so it composes with
the rest of a Kerpa worker.

Pass a better-auth database adapter (D1, drizzle, kysely, …) via
`createAuth({ database: adapter })`; omit it for the in-memory adapter used in
development.

The `directory()` method returns an empty Kerpa directory by default, because
better-auth has no store/role vocabulary. Apps that need a POS-style directory
keep their own users table and merge it with the auth session.
