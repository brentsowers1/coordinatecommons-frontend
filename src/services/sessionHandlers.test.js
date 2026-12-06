import fc from 'fast-check';
import { handleLoginSuccess } from './sessionHandlers';

describe('handleLoginSuccess', () => {
  test('returns the login result as the session', () => {
    const loginResult = { username: 'alice', accessToken: 'token', expiresAt: 1700000000000 };

    expect(handleLoginSuccess(loginResult).session).toEqual(loginResult);
  });
});

import { handleLogout } from './sessionHandlers';

describe('handleLogout', () => {
  test('clears the session and reports a manual LOGOUT', () => {
    expect(handleLogout()).toMatchObject({ session: null, signOutReason: 'LOGOUT' });
  });
});

import { isSessionExpired, checkSessionBeforeApiCall } from './sessionHandlers';

// Arbitrary for a Session whose `expiresAt` is strictly before "now".
// The offset is drawn from a wide range (up to ~11.5 days in the past) so
// that, even accounting for any delay between generating the value and the
// function-under-test re-checking against a fresh `Date.now()`, the
// session remains expired at call time (avoiding flakiness).
const expiredSessionArb = fc.record({
  username: fc.string(),
  accessToken: fc.string(),
  expiresAt: fc.integer({ min: 0, max: 1_000_000_000 }).map((offset) => Date.now() - offset - 1),
});

describe('expired session handling', () => {
  // Feature: state-visit-tracker, Property 5: An expired access token blocks the API call and clears the session
  test('property: for any Session whose expiresAt is before now, isSessionExpired is true and checkSessionBeforeApiCall blocks the call and clears the session', () => {
    fc.assert(
      fc.property(expiredSessionArb, (session) => {
        expect(isSessionExpired(session)).toBe(true);

        const result = checkSessionBeforeApiCall(session);

        expect(result.shouldCallApi).toBe(false);
        expect(result.sessionCleared.session).toBeNull();
        expect(result.sessionCleared.visitedStateIds).toEqual({});
      }),
      { numRuns: 100 }
    );
  });
});

import { handleApiAuthError } from './sessionHandlers';

describe('handleApiAuthError', () => {
  test('clears the session and reports SESSION_ENDED', () => {
    expect(handleApiAuthError()).toMatchObject({ session: null, signOutReason: 'SESSION_ENDED' });
  });
});

describe('signOutReason wording distinction (task 5.8)', () => {
  // Requirements: 2.4 — LoginPromptBanner (task 17.3) needs to distinguish
  // a manual logout from an involuntary session-ended sign-out.
  test('checkSessionBeforeApiCall() for an expired session yields sessionCleared.signOutReason "SESSION_ENDED"', () => {
    const expiredSession = { username: 'a', accessToken: 't', expiresAt: Date.now() - 10000 };
    const result = checkSessionBeforeApiCall(expiredSession);
    expect(result.sessionCleared.signOutReason).toBe('SESSION_ENDED');
  });
});
