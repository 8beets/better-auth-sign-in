import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins";
import type { BetterAuthPlugin } from "better-auth";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSignIn, deleteExpired, invites, invitesLeft, newInviteCode, type InvitesOptions, type Mail, type SignInOptions } from "../src/index.ts";

const origin = "https://example.com";
type Row = Record<string, any>;
let db: Record<string, Row[]>;
let mails: Mail[];
let requests = 0;
let handle: (path: string, body?: object, cookie?: string) => Promise<Response>;

function start(options: Partial<SignInOptions<BetterAuthPlugin[]>> = {}) {
  db = { user: [], session: [], account: [], verification: [], invitation: [] };
  mails = [];
  const auth = createSignIn<BetterAuthPlugin[]>({
    appName: "A & B", baseURL: origin, secret: "x".repeat(40), database: memoryAdapter(db),
    generateId: () => crypto.randomUUID(), sendMail: async mail => void mails.push(mail),
    deletion: { removes: "your notes" }, ...options,
  });
  handle = (path, body, cookie) => auth.handler(new Request(path.startsWith("http") ? path : origin + "/api/auth" + path, {
    method: body ? "POST" : "GET",
    // A new address each time, so Better Auth's own rate limit stays out of the way.
    headers: { origin, "x-forwarded-for": `10.0.${requests >> 8}.${requests++ & 255}`, ...(body && { "content-type": "application/json" }), ...(cookie && { cookie }) },
    body: body && JSON.stringify(body),
  }));
  return auth;
}
const withInvites = (options?: InvitesOptions) => start({ plugins: [admin(), invites({ firstAdmin: "ada@example.com", ...options })] });
const invite = (code: string, row: Row = {}) =>
  void db.invitation!.push({ id: code, code, inviterId: "someone", email: null, createdAt: db.invitation!.length, acceptedBy: null, acceptedAt: null, ...row });

const cookies = (res: Response) => res.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
const link = (mail: Mail) => mail.text.match(/https?:\/\/\S+/)![0];
const ask = (email: unknown, inviteCode?: string) =>
  handle("/sign-in/magic-link", { email, callbackURL: "/", ...(inviteCode && { metadata: { inviteCode } }) });
async function signIn(email: string, code?: string) {
  const asked = await ask(email, code);
  expect(asked.status).toBe(200);
  const opened = await handle(link(mails.at(-1)!));
  return { opened, cookie: cookies(opened), user: db.user!.find(u => u.email === email.toLowerCase()) };
}
const codeOf = async (res: Response) => (await res.json() as { code: string }).code;

/** A Google sign-in in the browser, with Google's token answer faked. */
async function google(claims: Row, inviteCode?: string) {
  const token = [{ alg: "none" }, { sub: claims.email, email_verified: true, ...claims }, {}].map(part => btoa(JSON.stringify(part)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")).join(".");
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ access_token: "secret", token_type: "Bearer", id_token: token }));
  const begun = await handle("/sign-in/social", { provider: "google", disableRedirect: true, callbackURL: "/", ...(inviteCode && { additionalData: { inviteCode } }) });
  const state = new URL((await begun.json() as { url: string }).url).searchParams.get("state");
  return handle(`/callback/google?code=x&state=${state}`, undefined, cookies(begun));
}
const withGoogle = (plugins: BetterAuthPlugin[] = []) => start({ google: { clientId: "id", clientSecret: "secret" }, plugins });

beforeEach(() => void start());
afterEach(() => vi.restoreAllMocks());

it("signs anyone up by an emailed link that works once", async () => {
  const { opened, cookie, user } = await signIn("Ada@example.com");
  expect(mails[0]).toMatchObject({ to: "Ada@example.com", subject: "Sign in to A & B" });
  expect(mails[0]!.html).toContain("A &amp; B");
  expect(opened.headers.get("location")).toBe(origin + "/");
  expect(user).toMatchObject({ email: "ada@example.com", emailVerified: true });
  expect((await (await handle("/get-session", undefined, cookie)).json() as Row).user.email).toBe("ada@example.com");
  expect((await handle(link(mails[0]!))).headers.get("location")).toContain("error=");
});

it("won't send people to another site after sign-in", async () => {
  expect((await handle("/sign-in/magic-link", { email: "ada@example.com", callbackURL: "https://example.org/" })).status).toBe(403);
});

it("counts requests by the address in the site's own header", async () => {
  const auth = start({ ipHeader: "cf-connecting-ip" });
  const from = async (address: string) => (await auth.handler(new Request(origin + "/api/auth/sign-in/magic-link", {
    method: "POST", body: JSON.stringify({ email: "ada@example.com" }),
    // A visitor's own x-forwarded-for changes nothing.
    headers: { origin, "content-type": "application/json", "cf-connecting-ip": address, "x-forwarded-for": `10.1.0.${requests++ & 255}` },
  }))).status;
  for (let i = 0; i < 5; i++) expect(await from("192.0.2.1")).toBe(200);
  expect(await from("192.0.2.1")).toBe(429);
  expect(await from("192.0.2.2")).toBe(200);
});

it("asks for a Turnstile token before sending a link, once it has the secret", async () => {
  start({ turnstileSecretKey: "secret" });
  expect(await codeOf(await ask("ada@example.com"))).toBe("MISSING_RESPONSE");
  expect(mails).toEqual([]);
});

it("deletes an account only once the emailed link is opened", async () => {
  start({ deletion: { removes: "your <notes>", instructions: "Paste this:" }, sessionCacheVersion: "2" });
  const { cookie } = await signIn("ada@example.com");
  await handle("/delete-user", { callbackURL: "/bye" }, cookie);
  expect(db.user).toHaveLength(1);
  expect(mails[1]!.text).toContain("This removes your <notes> and everything else in it");
  expect(mails[1]!.html).toContain("your &lt;notes&gt;");
  expect(mails[1]!.text).toContain("Paste this:");
  await handle(link(mails[1]!), undefined, cookie);
  expect(db.user).toHaveLength(0);
});

it("deletes expired sessions and links, and keeps the others", async () => {
  const auth = start();
  await signIn("ada@example.com");
  await ask("bob@example.com");
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);
  await deleteExpired(auth);
  expect([db.session!.length, db.verification!.length]).toEqual([1, 1]);
  await deleteExpired(auth, minutes(16));
  expect([db.session!.length, db.verification!.length]).toEqual([1, 0]);
  await deleteExpired(auth, minutes(31 * 24 * 60));
  expect(db.session).toEqual([]);
  expect(db.user).toHaveLength(1);
});

it("signs people in with Google when it vouches for the address, and keeps none of its tokens", async () => {
  withGoogle();
  expect((await google({ email: "ada@gmail.com" })).headers.get("location")).toBe("/");
  expect((await google({ email: "bob@example.org", hd: "example.org" })).headers.get("location")).toBe("/");
  expect(db.account).toHaveLength(2);
  for (const row of db.account!) expect([row.accessToken, row.refreshToken, row.idToken]).toEqual([null, null, null]);
  const refused = await google({ email: "eve@example.org" });
  expect(refused.headers.get("location")).toContain("error=GOOGLE_EMAIL_UNVERIFIED");
  expect(db.user).toHaveLength(2);
});

it("takes bearer tokens only on an instance made for native apps", async () => {
  for (const tokens of [false, true]) {
    const auth = start({ tokens });
    await signIn("ada@example.com");
    const headers = new Headers({ authorization: "Bearer " + db.session![0]!.token });
    expect(!!(await auth.api.getSession({ headers }))).toBe(tokens);
  }
});

it("makes only the named address the first admin, however early others arrive", async () => {
  withInvites({ firstAdmin: " Ada@Example.com " });
  expect(await codeOf(await ask("eve@example.com"))).toBe("INVITE_REQUIRED");
  expect((await signIn("ada@example.com")).user!.role).toBe("admin");
  withInvites({ required: false });
  expect((await signIn("eve@example.com")).user!.role).toBe("user");
  expect((await signIn("ada@example.com")).user!.role).toBe("admin");
});

it("lets nobody in without an invite when no first admin is named", async () => {
  withInvites({ firstAdmin: undefined });
  expect(await codeOf(await ask("ada@example.com"))).toBe("INVITE_REQUIRED");
  expect(mails).toEqual([]);
});

it("stops counting the first admin's address once there is an admin", async () => {
  withInvites();
  db.user!.push({ id: "bob", email: "bob@example.com", role: "admin" });
  expect(await codeOf(await ask("ada@example.com"))).toBe("INVITE_REQUIRED");
  invite("one");
  expect((await signIn("ada@example.com", "one")).user!.role).toBe("user");
});

it("needs an invite before sending a link", async () => {
  withInvites();
  expect((await signIn("ada@example.com")).user).toMatchObject({ role: "admin", invitesGranted: 3 });
  for (const code of [undefined, "wrong"]) {
    const refused = await ask("bob@example.com", code);
    expect(refused.status).toBe(403);
    expect(await codeOf(refused)).toBe("INVITE_REQUIRED");
  }
  expect(mails).toHaveLength(1);
  expect((await ask("nonsense")).status).toBe(400);
  expect((await ask(undefined)).status).toBe(400);
  // People with an account need no invite.
  expect((await ask(" ADA@example.com")).status).not.toBe(403);
});

it("uses an invite up, and lets the last address that asked with it take it over", async () => {
  withInvites({ perUser: 5 });
  await signIn("ada@example.com");
  invite("one");
  expect((await ask("typo@example.com", "one")).status).toBe(200);
  const { user } = await signIn("Bob@Example.com", "one");
  expect(user).toMatchObject({ role: "user", invitesGranted: 5 });
  expect(db.invitation![0]).toMatchObject({ email: "bob@example.com", acceptedBy: user!.id, acceptedAt: expect.any(Number) });
  // The first address lost the invite, although its link was already sent.
  expect((await handle(link(mails[1]!))).headers.get("location")).toContain("error=INVITE_REQUIRED");
  expect((await ask("eve@example.com", "one")).status).toBe(403);
  // An address keeps its claim without sending the code again, and uses the oldest of several.
  invite("three", { email: "cy@example.com", createdAt: 3 });
  invite("two", { email: "cy@example.com", createdAt: 2 });
  await signIn("cy@example.com");
  expect(db.invitation!.find(i => i.code === "two")!.acceptedAt).not.toBeNull();
  expect(db.invitation!.find(i => i.code === "three")!.acceptedAt).toBeNull();
});

it("keeps people from raising their own invites, and doesn't show them the number", async () => {
  withInvites();
  const { cookie, user } = await signIn("ada@example.com");
  await handle("/update-user", { name: "Ada", invitesGranted: 99 }, cookie);
  expect(user!.invitesGranted).toBe(3);
  expect(await (await handle("/get-session", undefined, cookie)).text()).not.toContain("invitesGranted");
});

it("claims the invite of a Google sign-in only for a trusted address", async () => {
  withGoogle([admin(), invites({ firstAdmin: "ada@example.com" })]);
  await signIn("ada@example.com");
  invite("one");
  expect((await google({ email: "bob@gmail.com" })).headers.get("location")).toContain("error=");
  expect((await google({ email: "bob@example.org" }, "one")).headers.get("location")).toContain("GOOGLE_EMAIL_UNVERIFIED");
  expect(db.invitation![0]!.email).toBeNull();
  expect((await google({ email: "bob@gmail.com" }, "one")).headers.get("location")).toBe("/");
  expect(db.invitation![0]).toMatchObject({ email: "bob@gmail.com", acceptedAt: expect.any(Number) });
});

it("opens sign-up when invites aren't required, and still records who used one", async () => {
  withInvites({ required: false });
  await signIn("ada@example.com");
  invite("one");
  const { user } = await signIn("bob@example.com");
  expect(user!.role).toBe("user");
  const cy = await signIn("cy@example.com", "one");
  expect(db.invitation![0]!.acceptedBy).toBe(cy.user!.id);
});

it("keeps the last admin's account, and forgets the address of an invited person who leaves", async () => {
  withInvites();
  const ada = await signIn("ada@example.com");
  invite("one");
  const bob = await signIn("bob@example.com", "one");
  const leave = (cookie: string) => handle("/delete-user", { callbackURL: "/bye" }, cookie);
  const confirm = (cookie: string) => handle(link(mails.at(-1)!), undefined, cookie);
  const sent = mails.length;
  expect(await codeOf(await leave(ada.cookie))).toBe("LAST_ADMIN");
  expect(mails).toHaveLength(sent);
  expect((await leave("")).status).toBe(401);
  await leave(bob.cookie);
  expect((await confirm(bob.cookie)).status).toBe(302);
  expect(db.invitation![0]!.email).toBeNull();
  invite("two");
  const cy = (await signIn("cy@example.com", "two")).user!;
  cy.role = "admin";
  await leave(ada.cookie);
  // The other admin steps down before the link is opened.
  cy.role = "user";
  expect(await codeOf(await confirm(ada.cookie))).toBe("LAST_ADMIN");
  cy.role = "admin";
  await leave(ada.cookie);
  expect((await confirm(ada.cookie)).status).toBe(302);
  expect(db.user!.map(u => u.email)).toEqual(["cy@example.com"]);
});

it("refuses the last admin's request from a native app too", async () => {
  const auth = start({ tokens: true, plugins: [admin(), invites({ firstAdmin: "ada@example.com" })] });
  await signIn("ada@example.com");
  const headers = new Headers({ authorization: "Bearer " + db.session![0]!.token });
  await expect(auth.api.deleteUser({ headers, body: {} })).rejects.toMatchObject({ body: { code: "LAST_ADMIN" } });
  const stranger = new Headers({ authorization: "Bearer wrong" });
  await expect(auth.api.deleteUser({ headers: stranger, body: {} })).rejects.toMatchObject({ status: "UNAUTHORIZED" });
});

it("counts the invites someone has left, and makes codes nobody can guess", async () => {
  expect([invitesLeft("admin", 3, 9), invitesLeft("user", 3, 1), invitesLeft(null, 3, 4)]).toEqual([null, 2, 0]);
  expect(newInviteCode()).toMatch(/^[A-Za-z0-9]{20}$/);
});

it("gives callers the types their plugins add", async () => {
  const auth = createSignIn({
    appName: "A", baseURL: origin, secret: "x".repeat(40), database: memoryAdapter({}), generateId: () => "id",
    sendMail: async () => {}, deletion: { removes: "" }, plugins: [admin(), invites()],
  });
  const session = await auth.api.getSession({ headers: new Headers() });
  const role: string | null | undefined = session?.user.role;
  expect(role).toBeUndefined();
});
