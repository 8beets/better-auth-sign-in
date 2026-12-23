import { afterEach, expect, it, vi } from "vitest";
import { createSignInClient, inviteLink, takeInviteCode } from "../src/client.ts";

afterEach(() => vi.unstubAllGlobals());

it("sends the return path, and an invite and captcha only when there are any", async () => {
  const request = vi.fn(async () => ({}) as never);
  const client = createSignInClient({ request, returnTo: () => "/here" });
  await client.google();
  await client.google("code");
  await client.sendMagicLink("ada@example.com");
  await client.sendMagicLink("ada@example.com", { inviteCode: "code", captcha: "token" });
  await client.signOut();
  const social = { provider: "google", disableRedirect: true, callbackURL: "/here", errorCallbackURL: "/here" };
  expect(request.mock.calls).toEqual([
    ["/sign-in/social", social],
    ["/sign-in/social", { ...social, additionalData: { inviteCode: "code" } }],
    ["/sign-in/magic-link", { email: "ada@example.com", callbackURL: "/here" }, undefined],
    ["/sign-in/magic-link", { email: "ada@example.com", callbackURL: "/here", metadata: { inviteCode: "code" } }, { headers: { "x-captcha-response": "token" } }],
    ["/sign-out", {}],
  ]);
});

it("moves an invite code out of the address bar and remembers it for the tab", () => {
  const saved = new Map<string, string>();
  const replaceState = vi.fn();
  vi.stubGlobal("location", { href: "https://example.com/?invite=a%26b&x=1", origin: "https://example.com" });
  vi.stubGlobal("history", { state: null, replaceState });
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  expect(takeInviteCode("key")).toBe("a&b");
  expect(String(replaceState.mock.calls[0]![2])).toBe("https://example.com/?x=1");
  vi.stubGlobal("location", { href: "https://example.com/", origin: "https://example.com" });
  expect(takeInviteCode("key")).toBe("a&b");
  expect(inviteLink("a&b")).toBe("https://example.com/?invite=a%26b");
});
