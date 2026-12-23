# better-auth-sign-in

[![Release](https://github.com/8beets/better-auth-sign-in/actions/workflows/release.yml/badge.svg)](https://github.com/8beets/better-auth-sign-in/actions/workflows/release.yml)

Passwordless sign-up and sign-in on [Better Auth](https://www.better-auth.com), shared by our sites. People get in with
an emailed link or Google, and delete their account through an emailed link. Invites are a plugin that each site turns
on or leaves out.

## Set up

```ts
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createSignIn } from "@8beets/better-auth-sign-in";

export const auth = createSignIn({
  appName: "Example",
  baseURL: "https://example.com",
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  generateId: () => crypto.randomUUID(),
  sendMail: (mail) => send(mail), // { to, subject, text, html }
  deletion: { removes: "your notes" },
});
```

Serve `auth.handler` under `/api/auth`. The database needs Better Auth's `user`, `session`, `account` and `verification`
tables.

| Option | Meaning |
| --- | --- |
| `ipHeader` | The header your proxy puts the visitor's address in, such as `cf-connecting-ip` on Cloudflare. Better Auth's rate limits count by it |
| `google` | `{ clientId, clientSecret }` turns on Google |
| `turnstileSecretKey` | Requests for a link then need a Cloudflare Turnstile token |
| `deletion` | What deleting an account removes, and other instructions for that email if needed |
| `sessionCacheVersion` | Change it to drop every cached session at once |
| `tokens` | Accepts Google ID tokens and bearer tokens, for native apps. Never serve a browser from such an instance |
| `plugins` | More Better Auth plugins |

What it decides for you: links work once, for 15 minutes. Sessions last 30 days. Google counts only for addresses it
vouches for, and none of its tokens are stored. Better Auth's limits are per server instance, so put a shared limit in
front of `/sign-in/magic-link` and `/delete-user`, which send email.

Better Auth keeps an expired session, with its IP address and browser, until someone presents it again. Call
`deleteExpired(auth)` on a schedule, such as hourly, to delete expired sessions and sign-in links.

## Invites

```ts
import { admin } from "better-auth/plugins";
import { createSignIn, invites } from "@8beets/better-auth-sign-in";

createSignIn({ /* … */ plugins: [admin(), invites({ firstAdmin: env.FIRST_ADMIN_EMAIL })] });
```

- Leave the plugin out and anyone can sign up. No table or column is needed.
- With `invites()`, only people who have an account or an open invite can sign in, and nobody else is sent an email.
- With `invites({ required: false })`, anyone can sign up, and links still record who invited whom.

`firstAdmin` is the only address that can become an admin by signing up, and it needs no invite. It stops counting once
there is an admin. Without it, nobody gets the first account on an invite-only site. It doesn't promote an account that
already exists: set its `role` to `admin` in the database instead.

The last admin can't delete their account. Refusals carry the code `INVITE_REQUIRED` or `LAST_ADMIN`, for the site to
translate.

It needs the `admin` plugin's columns, a number `invitesGranted` on the user (3 by default, set with `perUser`), and an
`invitation` table:

| Column | Type | |
| --- | --- | --- |
| `id` | text | Primary key |
| `code` | text | Unique. Make it with `newInviteCode()` |
| `inviterId` | text | The user who made it. Delete with them |
| `email` | text, null | The address that last used the link |
| `createdAt` | integer | Milliseconds |
| `acceptedBy` | text, null | The account made with it. Set to null with them |
| `acceptedAt` | integer, null | Milliseconds |

Creating, listing and withdrawing links is the site's own code, because it depends on who may invite and how people are
named. `invitesLeft(role, granted, made)` holds the limit.

## In the browser

```ts
import { createSignInClient, inviteLink, takeInviteCode } from "@8beets/better-auth-sign-in/client";

const client = createSignInClient({ request, returnTo: () => location.pathname });
await client.sendMagicLink("ada@example.com", { inviteCode: takeInviteCode("example:invite"), captcha });
```

`request(path, body, init)` sends JSON to a path under `/api/auth` and throws on an error answer. The form, its wording and
its translations belong to each site.

## Install

The package isn't on a registry yet. Each [release](https://github.com/8beets/better-auth-sign-in/releases) has it as
a file, which npm installs without an access token:

```sh
npm install https://github.com/8beets/better-auth-sign-in/releases/download/v<version>/8beets-better-auth-sign-in-<version>.tgz
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to work on it, and [SECURITY.md](SECURITY.md) to report a vulnerability.
