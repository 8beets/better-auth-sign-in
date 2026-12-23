// Invites. Without this plugin, or with `required: false`, anyone can create an account.
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthMiddleware, getOAuthState, getSessionFromCtx } from "better-auth/api";
import { generateRandomString } from "better-auth/crypto";

/** Invite links each new account may make. */
export const INVITES_PER_USER = 3;

/** Invite links still available: `null` means no limit (admins). */
export function invitesLeft(role: string | null | undefined, granted: number, made: number): number | null {
  return role === "admin" ? null : Math.max(0, granted - made);
}

/** 20 characters from 62: about 119 bits, so codes can't be guessed. */
export const newInviteCode = () => generateRandomString(20, "a-z", "A-Z", "0-9");

export const INVITE_REQUIRED = { code: "INVITE_REQUIRED", message: "Sign-up is by invitation only for now." } as const;
export const LAST_ADMIN = {
  code: "LAST_ADMIN",
  message: "You're the only admin. Make someone else an admin before deleting your account.",
} as const;

export interface InvitesOptions {
  /** Invite links each new account may make. Default 3. */
  perUser?: number;
  /** `false` opens sign-up to everyone. Links still work, and record who invited whom. Default true. */
  required?: boolean;
  /**
   * The address of the first admin, who needs no invite. It only counts while there is no admin, and only when
   * its account is created. Without it, nobody becomes an admin by signing up.
   */
  firstAdmin?: string | undefined;
}

type Adapter = GenericEndpointContext["context"]["adapter"];
type Invitation = { id: string };

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const text = (value: unknown) => (typeof value === "string" ? value : "");
/** An invite is open until an account is created with it. */
const open = { field: "acceptedBy", value: null };

/** An open invite claimed by this address, the oldest first. */
async function openInviteFor(db: Adapter, email: string) {
  const [invite] = await db.findMany<Invitation>({
    model: "invitation", where: [{ field: "email", value: normalizeEmail(email) }, open], sortBy: { field: "createdAt", direction: "asc" }, limit: 1,
  });
  return invite;
}

/**
 * Point an open invite at the address that wants to use it. A later request with the same code and another
 * address takes it over, so someone who mistyped their email can try again.
 */
const claimInvite = async (db: Adapter, code: string, email: string) =>
  await db.updateMany({ model: "invitation", where: [{ field: "code", value: code }, open], update: { email: normalizeEmail(email) } }) > 0;

const admins = (db: Adapter, limit: number) =>
  db.findMany<{ id: string }>({ model: "user", where: [{ field: "role", value: "admin" }], limit });
const userExists = async (db: Adapter, email: string) =>
  !!await db.findOne({ model: "user", where: [{ field: "email", value: normalizeEmail(email) }] });

/** Refuses when nobody would be left to run invites. */
async function keepLastAdmin(db: Adapter, userId: string) {
  const [first, second] = await admins(db, 2);
  if (first?.id === userId && !second) throw new APIError("BAD_REQUEST", LAST_ADMIN);
}

/** The code sent with a Google sign-in: in the OAuth state from a browser, in the request from a native app. */
async function googleInviteCode(ctx: GenericEndpointContext | null) {
  return text(ctx?.body?.additionalData?.inviteCode) || text((await getOAuthState())?.inviteCode);
}

/**
 * Only people with an account or an open invite can sign in, and nobody else is sent an email, unless
 * `required` is false. The address in `firstAdmin` needs no invite and becomes an admin, and the last admin can't
 * delete their account. Needs Better Auth's `admin` plugin for the role.
 */
export const invites = ({ perUser = INVITES_PER_USER, required = true, firstAdmin }: InvitesOptions = {}) => {
  const isFirstAdmin = async (db: Adapter, email: string) =>
    !!firstAdmin && normalizeEmail(email) === normalizeEmail(firstAdmin) && !(await admins(db, 1)).length;
  return {
    id: "invites",
    schema: {
      // Never settable or returned through Better Auth's own endpoints.
      user: { fields: { invitesGranted: { type: "number", defaultValue: perUser, input: false, returned: false } } },
      invitation: {
        fields: {
          code: { type: "string", required: true, unique: true },
          inviterId: { type: "string", required: true, references: { model: "user", field: "id", onDelete: "cascade" } },
          email: { type: "string", required: false },
          createdAt: { type: "number", required: true, bigint: true },
          acceptedBy: { type: "string", required: false, references: { model: "user", field: "id", onDelete: "set null" } },
          acceptedAt: { type: "number", required: false, bigint: true },
        },
      },
    },
    init: ({ adapter: db }) => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              async before(user, ctx) {
                if (await isFirstAdmin(db, user.email)) return { data: { ...user, role: "admin" } };
                const code = await googleInviteCode(ctx);
                if (code) await claimInvite(db, code, user.email);
                if (required && !await openInviteFor(db, user.email)) throw new APIError("FORBIDDEN", INVITE_REQUIRED);
              },
              async after(user) {
                const invite = await openInviteFor(db, user.email);
                if (invite) await db.update({ model: "invitation", where: [{ field: "id", value: invite.id }], update: { acceptedBy: user.id, acceptedAt: Date.now() } });
              },
            },
            delete: {
              async before(user) {
                await keepLastAdmin(db, user.id);
                // The invite this person joined with belongs to whoever sent it and stays (used up), but it must
                // not keep their email address.
                await db.updateMany({ model: "invitation", where: [{ field: "acceptedBy", value: user.id }], update: { email: null } });
              },
            },
          },
        },
      },
    }),
    hooks: {
      before: [
        {
          matcher: ctx => ctx.path === "/sign-in/magic-link",
          // No email is spent on people who couldn't create an account anyway.
          handler: createAuthMiddleware(async ctx => {
            const { adapter: db } = ctx.context;
            const email = text(ctx.body?.email);
            const code = text(ctx.body?.metadata?.inviteCode);
            // Better Auth rejects a missing or malformed address itself.
            if (!email.includes("@") || await userExists(db, email)) return;
            if (code && await claimInvite(db, code, email)) return;
            if (!required || await openInviteFor(db, email) || await isFirstAdmin(db, email)) return;
            throw new APIError("FORBIDDEN", INVITE_REQUIRED);
          }),
        },
        {
          matcher: ctx => ctx.path === "/delete-user",
          // Refused at once, rather than after opening the emailed link.
          handler: createAuthMiddleware(async ctx => {
            // Hooks run before the bearer plugin's session is in place, so its token is looked up here.
            const token = new Headers(ctx.headers).get("authorization")?.match(/^Bearer ([^\s.]+)/i)?.[1];
            const session = token ? await ctx.context.internalAdapter.findSession(token) : await getSessionFromCtx(ctx);
            if (!session) return;
            await keepLastAdmin(ctx.context.adapter, session.user.id);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
};
