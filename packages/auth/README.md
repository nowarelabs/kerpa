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

Pass a better-auth database adapter via `createAuth({ database: adapter })`;
omit it for the in-memory adapter used in development.

### Production adapters

```ts
import { createAuth, d1Adapter, memoryAdapter, drizzleAdapter } from "@kerpa/auth";

// Cloudflare D1 (worker)
const { auth } = createAuth({ database: d1Adapter(env.DB) });

// drizzle (any supported driver)
const { auth } = createAuth({ database: drizzleAdapter(drizzleDb, { provider: "sqlite" }) });

// development
const { auth } = createAuth({ database: memoryAdapter({}) });
```

`d1Adapter` requires `drizzle-orm` to be installed in the consuming project.
`drizzle-orm` and `kysely` are optional peer dependencies.

The `directory()` method returns an empty Kerpa directory by default, because
better-auth has no store/role vocabulary. Apps that need a POS-style directory
keep their own users table and merge it with the auth session.
