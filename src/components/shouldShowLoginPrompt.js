/**
 * The login prompt is shown only to signed-out visitors.
 *
 * @param {{ username: string, accessToken: string, expiresAt: number } | null} session
 * @returns {boolean} `true` if and only if `session === null`.
 */
export function shouldShowLoginPrompt(session) {
  return session === null;
}
