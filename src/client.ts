// The browser's side: requests to Better Auth, and invite links.

/** Sends JSON to a path under the auth server's base path, by GET without a body, and throws on an error answer. */
export type AuthRequest = <T>(path: string, body?: object, init?: { headers?: Record<string, string> }) => Promise<T>;

export interface SignInClientOptions {
  request: AuthRequest;
  /** Where sign-in brings people back to: a path on this site. */
  returnTo: () => string;
}

export const createSignInClient = ({ request, returnTo }: SignInClientOptions) => ({
  /** Answers with the address to send the browser to. */
  google(inviteCode?: string | null) {
    const callbackURL = returnTo();
    return request<{ url: string }>("/sign-in/social", {
      provider: "google", disableRedirect: true, callbackURL, errorCallbackURL: callbackURL,
      ...(inviteCode && { additionalData: { inviteCode } }),
    });
  },
  /** `inviteCode` lets a new address create its account where sign-up needs an invite; `captcha` is the Turnstile token. */
  sendMagicLink: (email: string, { inviteCode, captcha }: { inviteCode?: string | null; captcha?: string | null } = {}) =>
    request<{ status: boolean }>(
      "/sign-in/magic-link",
      { email, callbackURL: returnTo(), ...(inviteCode && { metadata: { inviteCode } }) },
      captcha ? { headers: { "x-captcha-response": captcha } } : undefined,
    ),
  signOut: () => request<{ success: boolean }>("/sign-out", {}),
});

/**
 * The code from an invite link (/?invite=CODE). It moves from the address bar to the tab's session under
 * `storageKey`, so it survives a reload.
 */
export function takeInviteCode(storageKey: string): string | null {
  const url = new URL(location.href);
  const code = url.searchParams.get("invite");
  if (!code) return sessionStorage.getItem(storageKey);
  sessionStorage.setItem(storageKey, code);
  url.searchParams.delete("invite");
  history.replaceState(history.state, "", url);
  return code;
}

export const inviteLink = (code: string) => `${location.origin}/?invite=${encodeURIComponent(code)}`;
