import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from "better-auth";
import { bearer, captcha, magicLink } from "better-auth/plugins";
import { deletionMail, signInMail, type Mail } from "./emails.ts";
import { trustedGoogleEmail } from "./google.ts";

export type { Mail };

export interface SignInOptions<P extends BetterAuthPlugin[] | [] = []> {
  /** Shown in emails. */
  appName: string;
  /** The site's origin, and the only one trusted. */
  baseURL: string;
  secret: string;
  database: BetterAuthOptions["database"];
  generateId: () => string;
  sendMail: (mail: Mail) => Promise<void>;
  /**
   * The header in which your proxy puts the visitor's address, such as "cf-connecting-ip" on Cloudflare. Better Auth's
   * rate limits count by it. Without it they read x-forwarded-for, where visitors can add values that put them all in
   * one shared count.
   */
  ipHeader?: string | undefined;
  /** Turns on Google. */
  google?: { clientId: string; clientSecret: string } | undefined;
  /** Turns on Cloudflare Turnstile: requests for a sign-in link then need a token for the action "sign-in". */
  turnstileSecretKey?: string | undefined;
  deletion: {
    /** What deleting an account removes, to follow "This removes": "your profile, comments". */
    removes: string;
    /** Replaces the instructions above the link in the email. */
    instructions?: string;
  };
  /** Change it to drop every cached session at once. */
  sessionCacheVersion?: string;
  /**
   * Accepts Google ID tokens and bearer tokens, for native apps. Keep such an instance on the server: its
   * responses carry the session token, so never pass it a browser's request.
   */
  tokens?: boolean;
  /** Better Auth plugins, such as `invites()`. */
  plugins?: P;
}

// Only the stable Google subject is needed for subsequent sign-ins.
const discardTokens = async () => ({ data: { accessToken: null, refreshToken: null, idToken: null } });

// A tuple, because Better Auth reads the fields plugins add, such as the admin plugin's role, only from one.
type Plugins<P extends BetterAuthPlugin[]> = [...P, ReturnType<typeof magicLink>];

/** A Better Auth instance where people sign up and in by emailed link or Google, and delete their account by email. */
export function createSignIn<P extends BetterAuthPlugin[] | [] = []>(options: SignInOptions<P>) {
  const { appName, baseURL, google, sendMail, tokens = false, turnstileSecretKey } = options;
  const { removes, instructions = "Open this link in the browser where you're signed in to confirm:" } = options.deletion;
  return betterAuth({
    appName,
    baseURL,
    basePath: "/api/auth",
    secret: options.secret,
    database: options.database,
    socialProviders: google ? {
      google: {
        ...google,
        disableIdTokenSignIn: !tokens,
        disableDefaultScope: true,
        scope: ["openid", "email"],
        mapProfileToUser: () => ({ name: "", image: undefined }),
      },
    } : {},
    trustedOrigins: [baseURL],
    // disableOriginCheck: false is the default, except under NODE_ENV=test; said here so apps' tests check it too.
    advanced: {
      database: { generateId: options.generateId },
      disableOriginCheck: false,
      ...(options.ipHeader && { ipAddress: { ipAddressHeaders: [options.ipHeader] } }),
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // Signed session cache in a cookie: most API calls skip the database. A session revoked elsewhere
      // (e.g. sign-out on another device) stays usable here for at most these 5 minutes.
      cookieCache: { enabled: true, maxAge: 5 * 60, ...(options.sessionCacheVersion && { version: options.sessionCacheVersion }) },
    },
    rateLimit: { enabled: true, window: 60, max: 100 },
    user: {
      async validateUserInfo({ user, source }) {
        if (source.oauth?.providerId !== "google") return;
        if (!trustedGoogleEmail(user.email, user.emailVerified, source.oauth.profile?.hd)) return { error: "GOOGLE_EMAIL_UNVERIFIED" };
      },
      // Confirmed by email within an hour.
      deleteUser: {
        enabled: true,
        deleteTokenExpiresIn: 60 * 60,
        sendDeleteAccountVerification: ({ user, url }) => sendMail(deletionMail(appName, user.email, url, { removes, instructions })),
      },
    },
    databaseHooks: {
      account: { create: { before: discardTokens }, update: { before: discardTokens } },
    },
    plugins: [
      ...(options.plugins ?? []),
      ...(tokens ? [bearer()] : []),
      // Checked before any email is sent.
      ...(turnstileSecretKey
        ? [captcha({ provider: "cloudflare-turnstile", secretKey: turnstileSecretKey, endpoints: ["/sign-in/magic-link"], expectedAction: "sign-in" })]
        : []),
      magicLink({
        expiresIn: 15 * 60,
        storeToken: "hashed",
        sendMagicLink: ({ email, url }) => sendMail(signInMail(appName, email, url)),
      }),
    ] as unknown as Plugins<P>,
  });
}
