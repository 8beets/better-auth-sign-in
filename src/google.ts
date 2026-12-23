// Google accounts are matched by address, so only addresses Google vouches for still belonging to the person count.

/**
 * The lower-cased address of a Google sign-in when it can be trusted, otherwise null. Google verifies Gmail and
 * Workspace (hosted domain) addresses; a verified third-party address without a hosted domain may have changed hands.
 */
export function trustedGoogleEmail(email: string | null | undefined, verified: boolean | undefined, hostedDomain: unknown): string | null {
  const address = email?.toLowerCase();
  if (!address || !verified) return null;
  return address.endsWith("@gmail.com") || hostedDomain ? address : null;
}
