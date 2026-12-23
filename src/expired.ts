import type { AuthContext } from "better-auth";

/**
 * Deletes expired sessions, with their addresses and browsers, and expired sign-in links. Better Auth only drops a
 * session when someone presents it again, so run this on a schedule.
 */
export async function deleteExpired(auth: { $context: Promise<{ adapter: Pick<AuthContext["adapter"], "deleteMany"> }> }, now = new Date()): Promise<void> {
  const { adapter } = await auth.$context;
  const where = [{ field: "expiresAt", operator: "lt" as const, value: now }];
  await Promise.all(["session", "verification"].map(model => adapter.deleteMany({ model, where })));
}
