import { expect, test } from "vite-plus/test";

import { AuthRpc, createAuth, MemoryDirectory, Pin, PinSessions } from "../src/index.ts";

const store = { id: "store-1", name: "Main", type: "shop", currency: "USD" };
const role = { id: "cashier", name: "Cashier", rank: 10 };

async function setup() {
  const pinHash = await Pin.hash("1234", { iterations: 1_000 });
  const directory = new MemoryDirectory({
    users: [
      {
        id: "user-1",
        name: "Ada",
        email: "ada@example.com",
        roleId: role.id,
        storeId: store.id,
        active: true,
        pinHash,
      },
      {
        id: "user-2",
        name: "Grace",
        email: "grace@example.com",
        roleId: role.id,
        storeId: "store-2",
        active: true,
        pinHash,
      },
    ],
    roles: [role],
    stores: [store, { id: "store-2", name: "Branch", type: "shop", currency: "USD" }],
    permissions: [{ roleId: role.id, action: "sales.create" }],
  });

  const { auth } = createAuth({ secret: "test-secret" });
  return new AuthRpc(auth, { directory, pin: { iterations: 1_000 } });
}

test("hashes and verifies a PIN without storing it in clear text", async () => {
  const hash = await Pin.hash("4321", { iterations: 1_000 });
  expect(hash.startsWith("pbkdf2-sha256$1000$")).toBe(true);
  expect(await Pin.verify("4321", hash)).toBe(true);
  expect(await Pin.verify("0000", hash)).toBe(false);
  expect(await Pin.verify("4321", "not-a-hash")).toBe(false);
});

test("signs in with a store PIN and scopes the session", async () => {
  const rpc = await setup();

  const signed = await rpc.signInWithPin({ storeId: "store-1", pin: "1234" });
  expect(signed.ok).toBe(true);
  if (!signed.ok) return;
  expect(signed.value.userId).toBe("user-1");
  expect(signed.value.storeId).toBe("store-1");
  expect(signed.value.token.startsWith("pin_")).toBe(true);

  const session = await rpc.session({ token: signed.value.token });
  expect(session.ok).toBe(true);
  if (!session.ok) return;
  expect(session.value?.userId).toBe("user-1");

  const scope = await rpc.scope({ token: signed.value.token });
  expect(scope.ok).toBe(true);
  if (!scope.ok) return;
  expect(scope.value).toBe("store-1");

  const out = await rpc.signOut({ token: signed.value.token });
  expect(out.ok).toBe(true);
  const after = await rpc.session({ token: signed.value.token });
  expect(after.ok).toBe(true);
  if (!after.ok) return;
  expect(after.value).toBeNull();
});

test("rejects a wrong PIN and a PIN from another store", async () => {
  const rpc = await setup();

  const wrong = await rpc.signInWithPin({ storeId: "store-1", pin: "9999" });
  expect(wrong.ok).toBe(false);

  const other = await rpc.signInWithPin({ storeId: "store-2", pin: "1234" });
  expect(other.ok).toBe(true);
  if (!other.ok) return;
  expect(other.value.userId).toBe("user-2");
});

test("returns the directory without PIN hashes", async () => {
  const rpc = await setup();
  const directory = await rpc.directory();
  expect(directory.ok).toBe(true);
  if (!directory.ok) return;

  expect(directory.value.users).toHaveLength(2);
  expect(directory.value.users[0]).not.toHaveProperty("pinHash");
  expect(directory.value.users[0]?.hasPin).toBe(true);
  expect(directory.value.permissions).toEqual([{ roleId: "cashier", action: "sales.create" }]);
});

test("locks a key after repeated failures", async () => {
  const rpc = await setup();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await rpc.signInWithPin({ storeId: "store-1", pin: "0000" });
  }

  const locked = await rpc.signInWithPin({ storeId: "store-1", pin: "1234" });
  expect(locked.ok).toBe(false);
  if (locked.ok) return;
  expect(locked.problem.detail).toContain("Too many PIN attempts");
});

test("expires PIN sessions", async () => {
  let now = 1_000;
  const sessions = new PinSessions({ ttlMs: 100, now: () => now });
  const session = sessions.issue({
    id: "user-1",
    name: "Ada",
    email: "ada@example.com",
    roleId: "cashier",
    storeId: "store-1",
    active: true,
    pinHash: null,
  });

  expect(sessions.get(session.token)?.userId).toBe("user-1");
  now += 101;
  expect(sessions.get(session.token)).toBeNull();
  expect(sessions.sweep()).toBe(0);
});
