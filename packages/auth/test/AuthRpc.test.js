import { expect, test } from "vite-plus/test";
import { createAuth } from "../src/index.ts";
test("signs up and signs in with the memory adapter", async () => {
    const { auth, AuthRpc } = createAuth({ secret: "test-secret" });
    const rpc = new AuthRpc(auth);
    const signup = await rpc.signUp({ email: "a@b.com", password: "password123", name: "Ada" });
    expect(signup.ok).toBe(true);
    if (!signup.ok)
        return;
    expect(signup.value.email).toBe("a@b.com");
    const signin = await rpc.signIn({ email: "a@b.com", password: "password123" });
    expect(signin.ok).toBe(true);
    if (!signin.ok)
        return;
    expect(signin.value.token).toBeTruthy();
    const sess = await rpc.session({ token: signin.value.token });
    expect(sess.ok).toBe(true);
    if (!sess.ok)
        return;
    expect(sess.value?.userId).toBe(signup.value.userId);
    const out = await rpc.signOut({ token: signin.value.token });
    expect(out.ok).toBe(true);
});
//# sourceMappingURL=AuthRpc.test.js.map