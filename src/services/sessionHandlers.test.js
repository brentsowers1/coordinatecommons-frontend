import fc from 'fast-check';
import {
  handleLoginSuccess,
  handleLogout,
  handleSessionCleared,
  handleApiAuthError,
  isSessionExpired,
  checkSessionBeforeApiCall,
} from './sessionHandlers';

describe('handleLoginSuccess', () => {
  // Feature: state-visit-tracker, Property 2: Successful login discards prior visited-place data for every category
  // handleLoginSuccess takes only the login result (the prior visited-place
  // data is discarded unconditionally and is not an input), so one example
  // pins the behavior.
  test('returns the login result as the session and empty visited-place slices', () => {
    const loginResult = { username: 'alice', accessToken: 'id-jwt', expiresAt: 1700000000000 };

    const result = handleLoginSuccess(loginResult);

    expect(result.session).toEqual(loginResult);
    expect(result.visitedPlaceIdsByCategory['us-state']).toEqual({});
    expect(result.visitedPlaceIdsByCategory['canada-state']).toEqual({});
    expect(result.visitedPlaceIdsByCategory.country).toEqual({});
  });
});

describe('handleLogout', () => {
  // Feature: state-visit-tracker, Property 4: Logout always clears session and visited-state data
  // handleLogout takes no arguments, so one example pins its whole result.
  test('returns a cleared session with the LOGOUT reason', () => {
    expect(handleLogout()).toEqual({
      session: null,
      visitedStateIds: {},
      signOutReason: 'LOGOUT',
    });
  });
});

describe('handleSessionCleared', () => {
  test.each(['LOGOUT', 'SESSION_ENDED'])(
    'returns a cleared session carrying the %s reason it was given',
    (reason) => {
      expect(handleSessionCleared(reason)).toEqual({
        session: null,
        visitedStateIds: {},
        signOutReason: reason,
      });
    }
  );
});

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

  describe('expiry boundary', () => {
    const NOW = 1_700_000_000_000;

    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    const sessionExpiringAt = (expiresAt) => ({ username: 'alice', accessToken: 't', expiresAt });

    test('a session expiring one millisecond ago is expired', () => {
      expect(isSessionExpired(sessionExpiringAt(NOW - 1))).toBe(true);
    });

    test('a session expiring at exactly the current millisecond is still valid', () => {
      expect(isSessionExpired(sessionExpiringAt(NOW))).toBe(false);
      expect(checkSessionBeforeApiCall(sessionExpiringAt(NOW))).toEqual({ shouldCallApi: true });
    });

    test('a session expiring in the future is valid and allows the API call', () => {
      expect(isSessionExpired(sessionExpiringAt(NOW + 1))).toBe(false);
      expect(checkSessionBeforeApiCall(sessionExpiringAt(NOW + 60_000))).toEqual({
        shouldCallApi: true,
      });
    });

    test('a null session is not treated as expired and allows the API call', () => {
      expect(isSessionExpired(null)).toBe(false);
      expect(checkSessionBeforeApiCall(null)).toEqual({ shouldCallApi: true });
    });
  });
});

describe('handleApiAuthError', () => {
  // Feature: state-visit-tracker, Property 6: An authentication-error response always clears the session
  // handleApiAuthError takes no arguments (it doesn't depend on which
  // Visit_Record_API operation produced the AUTH_ERROR), so one example
  // pins its whole result.
  test('returns a cleared session with the SESSION_ENDED reason', () => {
    expect(handleApiAuthError()).toEqual({
      session: null,
      visitedStateIds: {},
      signOutReason: 'SESSION_ENDED',
    });
  });
});

describe('signOutReason wording distinction (task 5.8)', () => {
  // Requirements: 2.4 — LoginPromptBanner (task 17.3) needs to distinguish
  // a manual logout from an involuntary session-ended sign-out.
  test('handleLogout() always yields signOutReason "LOGOUT" (manual sign-out)', () => {
    expect(handleLogout().signOutReason).toBe('LOGOUT');
  });

  test('checkSessionBeforeApiCall() for an expired session yields the full SESSION_ENDED cleared state', () => {
    const expiredSession = { username: 'a', accessToken: 't', expiresAt: Date.now() - 10000 };
    const result = checkSessionBeforeApiCall(expiredSession);
    expect(result).toEqual({
      shouldCallApi: false,
      sessionCleared: { session: null, visitedStateIds: {}, signOutReason: 'SESSION_ENDED' },
    });
  });
});
