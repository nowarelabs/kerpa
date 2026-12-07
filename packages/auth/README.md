# `@kerpa/auth`

better-auth wrapped as a Kerpa RPC adapter.

```ts
import { createAuth, AuthRpc } from "@kerpa/auth";

const { auth, AuthRpc } = createAuth({ secret: process.env.AUTH_SECRET });
const rpc = new AuthRpc(auth);
```

`AuthRpc extends RpcTarget` and exposes `signUp`, `signIn`, `signInWithPin`,
`signOut`, `session`, `scope` and `directory`, returning `@kerpa/backend`
`Result` values so it composes with the rest of a Kerpa worker.

Pass a better-auth database adapter via `createAuth({ database: adapter })`;
omit it for the in-memory adapter used in development. The bearer plugin is
enabled by default, so the token returned by `signIn` works with `session()`
and `signOut()` over the RPC transport.

### Directory and PIN sign-in

The directory is a `DirectorySource`, not a fixed schema:

```ts
import { MemoryDirectory, Pin, createAuth, createSqlAuth } from "@kerpa/auth";

const pinHash = await Pin.hash("1234");
const directory = new MemoryDirectory({
  users: [
    {
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
      roleId: "cashier",
      storeId: "store-1",
      active: true,
      pinHash,
    },
  ],
  roles: [{ id: "cashier", name: "Cashier", rank: 10 }],
  stores: [{ id: "store-1", name: "Main", type: "shop", currency: "USD" }],
  permissions: [{ roleId: "cashier", action: "sales.create" }],
});

const { auth, AuthRpc } = createAuth({ secret: "change-me" });
const rpc = new AuthRpc(auth, { directory, pin: { minLength: 4, maxLength: 8 } });

const signed = await rpc.signInWithPin({ storeId: "store-1", pin: "1234" });
```

For SQL, `createSqlAuth(db, options)` wires `SqlDirectory` (configurable table
and column names) and `createRpc()` with the same options. `Pin.hash` uses
PBKDF2-SHA-256; `directory()` never returns a hash, only `hasPin`. PIN failures
are rate-limited by `PinAttempts`, and `PinSessions` keeps signed-in tills for
one shift by default. `scope({ token })` resolves the store id a generated
scoped service should receive.

### Production adapters

```ts
import { createAuth, d1Adapter, memoryAdapter, drizzleAdapter } from "@kerpa/auth";

// Cloudflare D1 (worker)
const { auth } = createAuth({ database: d1Adapter(env.DB) });

// drizzle (any supported driver)
const { auth } = createAuth({ database: drizzleAdapter(drizzleDb, { provider: "sqlite" }) });

// development
const { auth } = createAuth({
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
});
```

`d1Adapter` requires `drizzle-orm` to be installed in the consuming project.
`drizzle-orm` and `kysely` are optional peer dependencies.
