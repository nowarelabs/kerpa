import { expect, test } from "vite-plus/test";

import { MemoryVault, SessionError, SessionManager, type SessionData } from "../src/index.ts";

const user = { id: "usr_1", name: "Amina" };

const session = (overrides: Partial<SessionData> = {}): SessionData => ({
  token: "tok_1",
  user,
  roles: ["cashier"],
  issuedAt: Date.now(),
  expiresAt: Date.now() + 60_000,
  ...overrides,
});

const manager = () =>
  new SessionManager({
    gateway: {
      signIn: async () => ({ session: session() }),
      authenticate: async () => ({ session: session() }),
      signOut: async () => undefined,
    },
    vault: new MemoryVault(),
  });

test("use adopts a locally verified session without the gateway", async () => {
  const sessions = manager();
  let changes = 0;
  sessions.subscribe(() => changes++);

  sessions.use(session());

  expect(sessions.signedIn).toBe(true);
  expect(sessions.user).toEqual(user);
  expect(changes).toBe(1);
  expect(await sessions.vault.read()).toBe("tok_1");
});

test("use refuses an expired session", () => {
  const sessions = manager();

  expect(() => sessions.use(session({ expiresAt: Date.now() - 1 }))).toThrow(SessionError);
  expect(sessions.signedIn).toBe(false);
});

test("clear drops the session locally and empties the vault", async () => {
  const sessions = manager();
  sessions.use(session());

  sessions.clear();

  expect(sessions.signedIn).toBe(false);
  expect(await sessions.vault.read()).toBeNull();
});
