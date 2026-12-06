import fc from 'fast-check';
import { handlePlaceBoundaryClick } from './handlePlaceBoundaryClick';
import { PLACE_CATEGORIES } from '../routing/routes';

// Excludes "__proto__" (and other reserved/prototype-chain keys): a plain
// object used as a map treats a "__proto__" key specially (it sets the
// prototype rather than an own property), which is a JS object-literal
// pitfall unrelated to handlePlaceBoundaryClick's actual behavior — real
// placeIds are USPS state codes, ISO country codes, or five-digit county
// GEOIDs and never take this value. This is used both for the clicked
// `placeId` itself and for the dictionary keys that stand in for other,
// unrelated visited/pending entries, since a "__proto__" key there would
// trigger the exact same prototype-pollution pitfall via the `{ ...obj }`
// spreads in handlePlaceBoundaryClick.
const placeIdArbitrary = fc
  .string()
  .filter((s) => s !== '__proto__' && s !== 'constructor' && s !== 'prototype');

// Every Place_Category the app routes to (src/routing/routes.js'
// PLACE_CATEGORIES: us-state, us-county, canada-state, country). Varying
// this across the property tests below exercises that `placeCategory` is
// threaded through to `saveVisitedState` unchanged (Requirement 15.2).
const placeCategoryArbitrary = fc.constantFrom(...PLACE_CATEGORIES);

const sessionArbitrary = fc.record({
  username: fc.string(),
  accessToken: fc.string(),
  expiresAt: fc.integer(),
});

const membershipMapArbitrary = fc.dictionary(placeIdArbitrary, fc.constant(true));

function hasKey(map, key) {
  return Object.prototype.hasOwnProperty.call(map, key);
}

// Returns a copy of `others` in which `placeId`'s presence is exactly
// `present`, independent of whatever `others` happened to generate.
function withMembership(others, placeId, present) {
  const map = { ...others };
  delete map[placeId];
  if (present) {
    map[placeId] = true;
  }
  return map;
}

// Feature: state-visit-tracker, Property 10: Clicking a place as an authenticated user always
// toggles it and issues the matching request
describe('handlePlaceBoundaryClick - Property 10', () => {
  it('always flips membership, marks the place pending, preserves unrelated entries, issues the matching saveVisitedState call, and settles with the flipped membership and pending cleared, for an authenticated session when placeId is not pending', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionArbitrary,
        placeCategoryArbitrary,
        placeIdArbitrary,
        membershipMapArbitrary,
        membershipMapArbitrary,
        fc.boolean(),
        async (
          session,
          placeCategory,
          placeId,
          otherVisitedPlaceIdsForCategory,
          otherPendingPlaceIdsForCategory,
          placeIdWasVisited
        ) => {
          const visitedPlaceIdsForCategory = withMembership(
            otherVisitedPlaceIdsForCategory,
            placeId,
            placeIdWasVisited
          );
          // pendingPlaceIdsForCategory guaranteed not to contain placeId,
          // per Property 10's scope ("not currently pending"), but may
          // hold other places' pending requests.
          const pendingPlaceIdsForCategory = withMembership(
            otherPendingPlaceIdsForCategory,
            placeId,
            false
          );

          const apiClient = {
            saveVisitedState: jest.fn().mockResolvedValue(undefined),
          };

          const result = handlePlaceBoundaryClick(
            session,
            placeCategory,
            visitedPlaceIdsForCategory,
            pendingPlaceIdsForCategory,
            placeId,
            apiClient
          );

          expect(result).not.toBeNull();

          // Optimistic update: membership flipped, every other visited
          // entry kept, and placeId (only) added to the pending entries.
          const expectedVisitedAfterClick = withMembership(
            visitedPlaceIdsForCategory,
            placeId,
            !placeIdWasVisited
          );
          expect(result.visitedPlaceIdsForCategory).toEqual(expectedVisitedAfterClick);
          expect(result.pendingPlaceIdsForCategory).toEqual({
            ...pendingPlaceIdsForCategory,
            [placeId]: true,
          });

          // No request is issued until settle() is called.
          expect(apiClient.saveVisitedState).not.toHaveBeenCalled();

          const settled = await result.settle();

          expect(apiClient.saveVisitedState).toHaveBeenCalledTimes(1);
          expect(apiClient.saveVisitedState).toHaveBeenCalledWith(
            session,
            placeCategory,
            placeId,
            !placeIdWasVisited
          );

          // Success keeps the flipped membership, clears only placeId from
          // pending, and surfaces no error.
          expect(settled.visitedPlaceIdsForCategory).toEqual(expectedVisitedAfterClick);
          expect(settled.pendingPlaceIdsForCategory).toEqual(pendingPlaceIdsForCategory);
          expect(settled.toastError).toBeNull();
        }
      ),
      { numRuns: 100 }
    );
  });
});

// Feature: state-visit-tracker, Property 11: A failed or timed-out save always reverts the
// optimistic update
describe('handlePlaceBoundaryClick - Property 11', () => {
  it('always reverts to the pre-click visited map, clears pending, and surfaces the rejection as the save error when saveVisitedState fails or times out', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionArbitrary,
        placeCategoryArbitrary,
        placeIdArbitrary,
        membershipMapArbitrary,
        membershipMapArbitrary,
        fc.boolean(),
        fc.constantFrom('AUTH_ERROR', 'TIMEOUT', 'FAILURE'),
        async (
          session,
          placeCategory,
          placeId,
          otherVisitedPlaceIdsForCategory,
          otherPendingPlaceIdsForCategory,
          placeIdWasVisited,
          rejectionKind
        ) => {
          const visitedPlaceIdsForCategory = withMembership(
            otherVisitedPlaceIdsForCategory,
            placeId,
            placeIdWasVisited
          );
          const pendingPlaceIdsForCategory = withMembership(
            otherPendingPlaceIdsForCategory,
            placeId,
            false
          );

          const apiClient = {
            saveVisitedState: jest.fn().mockRejectedValue({ kind: rejectionKind }),
          };

          const result = handlePlaceBoundaryClick(
            session,
            placeCategory,
            visitedPlaceIdsForCategory,
            pendingPlaceIdsForCategory,
            placeId,
            apiClient
          );

          expect(result).not.toBeNull();

          const settled = await result.settle();

          // The save failed/timed out, so the visited map must be exactly
          // what it was before the click: placeId's membership reverted,
          // and every other entry still present.
          expect(settled.visitedPlaceIdsForCategory).toEqual(visitedPlaceIdsForCategory);
          expect(hasKey(settled.visitedPlaceIdsForCategory, placeId)).toBe(placeIdWasVisited);

          // Pending must always be cleared, even on failure, without
          // disturbing other places' pending entries.
          expect(settled.pendingPlaceIdsForCategory).toEqual(pendingPlaceIdsForCategory);

          // The rejection is surfaced as-is.
          expect(settled.toastError).toEqual({ kind: rejectionKind });
        }
      ),
      { numRuns: 100 }
    );
  });

  it.each([undefined, null, 0, '', false])(
    'surfaces a generic FAILURE error when saveVisitedState rejects with the falsy value %p',
    async (rejection) => {
      const apiClient = { saveVisitedState: jest.fn().mockRejectedValue(rejection) };

      const result = handlePlaceBoundaryClick(
        { accessToken: 'token' },
        'us-state',
        { CA: true },
        {},
        'TX',
        apiClient
      );
      const settled = await result.settle();

      expect(settled.toastError).toEqual({ kind: 'FAILURE' });
      expect(settled.visitedPlaceIdsForCategory).toEqual({ CA: true });
      expect(settled.pendingPlaceIdsForCategory).toEqual({});
    }
  );

  it('reverts an unmark (removal of a visited place) by restoring the entry', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockRejectedValue({ kind: 'TIMEOUT' }) };

    const result = handlePlaceBoundaryClick(
      { accessToken: 'token' },
      'us-county',
      { '06075': true, '06037': true },
      {},
      '06075',
      apiClient
    );

    expect(result.visitedPlaceIdsForCategory).toEqual({ '06037': true });

    const settled = await result.settle();

    expect(apiClient.saveVisitedState).toHaveBeenCalledWith(
      { accessToken: 'token' },
      'us-county',
      '06075',
      false
    );
    expect(settled.visitedPlaceIdsForCategory).toEqual({ '06075': true, '06037': true });
  });
});

// Feature: state-visit-tracker, Property 12: Repeated clicks on a pending state have no
// additional effect
describe('handlePlaceBoundaryClick - Property 12', () => {
  it('always no-ops and issues zero additional API calls for repeated clicks on an already-pending place', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.option(sessionArbitrary, { nil: null }),
        placeCategoryArbitrary,
        placeIdArbitrary,
        membershipMapArbitrary,
        membershipMapArbitrary,
        fc.integer({ min: 1, max: 10 }),
        async (
          session,
          placeCategory,
          placeId,
          visitedPlaceIdsForCategory,
          otherPendingPlaceIdsForCategory,
          additionalClickCount
        ) => {
          // Simulate placeId already pending from a prior click, alongside
          // whatever other unrelated pending entries were generated.
          const pendingPlaceIdsForCategory = { ...otherPendingPlaceIdsForCategory, [placeId]: true };

          const apiClient = {
            saveVisitedState: jest.fn().mockResolvedValue(undefined),
          };

          // Repeated calls before the in-flight request settles reuse the
          // same (unchanged) visitedPlaceIdsForCategory/
          // pendingPlaceIdsForCategory inputs each time, since nothing has
          // settled yet.
          for (let i = 0; i < additionalClickCount; i += 1) {
            const result = handlePlaceBoundaryClick(
              session,
              placeCategory,
              visitedPlaceIdsForCategory,
              pendingPlaceIdsForCategory,
              placeId,
              apiClient
            );

            // Every repeated click while pending is a complete no-op.
            expect(result).toBeNull();
          }

          // No additional API calls are ever issued for a place that stays
          // pending across repeated clicks.
          expect(apiClient.saveVisitedState).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 100 }
    );
  });
});

// Feature: state-visit-tracker, Property 13: Clicking a place as an unauthenticated user always
// toggles it locally and never calls the API
describe('handlePlaceBoundaryClick - Property 13', () => {
  it('always flips membership locally and issues zero saveVisitedState calls for an unauthenticated session, when placeId is not pending', async () => {
    await fc.assert(
      fc.asyncProperty(
        placeCategoryArbitrary,
        placeIdArbitrary,
        membershipMapArbitrary,
        membershipMapArbitrary,
        fc.boolean(),
        async (
          placeCategory,
          placeId,
          otherVisitedPlaceIdsForCategory,
          otherPendingPlaceIdsForCategory,
          placeIdWasVisited
        ) => {
          const session = null;

          const visitedPlaceIdsForCategory = withMembership(
            otherVisitedPlaceIdsForCategory,
            placeId,
            placeIdWasVisited
          );
          const pendingPlaceIdsForCategory = withMembership(
            otherPendingPlaceIdsForCategory,
            placeId,
            false
          );

          const apiClient = {
            saveVisitedState: jest.fn(),
          };

          const result = handlePlaceBoundaryClick(
            session,
            placeCategory,
            visitedPlaceIdsForCategory,
            pendingPlaceIdsForCategory,
            placeId,
            apiClient
          );

          expect(result).not.toBeNull();

          const expectedVisited = withMembership(
            visitedPlaceIdsForCategory,
            placeId,
            !placeIdWasVisited
          );
          // Membership must be flipped from its prior value, with every
          // other entry preserved.
          expect(result.visitedPlaceIdsForCategory).toEqual(expectedVisited);

          const settled = await result.settle();

          // The API client must never be called for an unauthenticated
          // session, even after settling.
          expect(apiClient.saveVisitedState).not.toHaveBeenCalled();

          // With no API call, there is nothing to revert: the settled
          // membership must keep the flipped value.
          expect(settled.visitedPlaceIdsForCategory).toEqual(expectedVisited);

          // Pending must be cleared once settled, leaving other places'
          // pending entries alone.
          expect(settled.pendingPlaceIdsForCategory).toEqual(pendingPlaceIdsForCategory);
          expect(settled.toastError).toBeNull();
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('handlePlaceBoundaryClick - missing maps', () => {
  it.each([null, undefined])(
    'treats pendingPlaceIdsForCategory = %p as nothing pending',
    async (pendingPlaceIdsForCategory) => {
      const result = handlePlaceBoundaryClick(
        null,
        'us-state',
        { CA: true },
        pendingPlaceIdsForCategory,
        'TX',
        { saveVisitedState: jest.fn() }
      );

      expect(result).not.toBeNull();
      expect(result.visitedPlaceIdsForCategory).toEqual({ CA: true, TX: true });
      expect(result.pendingPlaceIdsForCategory).toEqual({ TX: true });
      expect((await result.settle()).pendingPlaceIdsForCategory).toEqual({});
    }
  );

  it.each([null, undefined])(
    'treats visitedPlaceIdsForCategory = %p as nothing visited, so the click marks the place',
    async (visitedPlaceIdsForCategory) => {
      const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };

      const result = handlePlaceBoundaryClick(
        { accessToken: 'token' },
        'country',
        visitedPlaceIdsForCategory,
        {},
        'FR',
        apiClient
      );

      expect(result.visitedPlaceIdsForCategory).toEqual({ FR: true });
      expect((await result.settle()).visitedPlaceIdsForCategory).toEqual({ FR: true });
      expect(apiClient.saveVisitedState).toHaveBeenCalledWith(
        { accessToken: 'token' },
        'country',
        'FR',
        true
      );
    }
  );
});

describe('handlePlaceBoundaryClick - inputs are not mutated', () => {
  it('leaves the caller\'s visited and pending maps untouched through the click and every kind of settle()', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.option(sessionArbitrary, { nil: null }),
        placeCategoryArbitrary,
        placeIdArbitrary,
        membershipMapArbitrary,
        membershipMapArbitrary,
        fc.boolean(),
        fc.boolean(),
        async (
          session,
          placeCategory,
          placeId,
          otherVisitedPlaceIdsForCategory,
          otherPendingPlaceIdsForCategory,
          placeIdWasVisited,
          saveSucceeds
        ) => {
          // Frozen inputs: any in-place mutation throws (modules are
          // strict mode) instead of silently corrupting shared state.
          const visitedPlaceIdsForCategory = Object.freeze(
            withMembership(otherVisitedPlaceIdsForCategory, placeId, placeIdWasVisited)
          );
          const pendingPlaceIdsForCategory = Object.freeze(
            withMembership(otherPendingPlaceIdsForCategory, placeId, false)
          );
          const visitedSnapshot = { ...visitedPlaceIdsForCategory };
          const pendingSnapshot = { ...pendingPlaceIdsForCategory };

          const apiClient = {
            saveVisitedState: saveSucceeds
              ? jest.fn().mockResolvedValue(undefined)
              : jest.fn().mockRejectedValue({ kind: 'FAILURE' }),
          };

          const result = handlePlaceBoundaryClick(
            session,
            placeCategory,
            visitedPlaceIdsForCategory,
            pendingPlaceIdsForCategory,
            placeId,
            apiClient
          );
          const settled = await result.settle();

          expect(visitedPlaceIdsForCategory).toEqual(visitedSnapshot);
          expect(pendingPlaceIdsForCategory).toEqual(pendingSnapshot);

          // The returned maps are new objects, not the caller's.
          expect(result.visitedPlaceIdsForCategory).not.toBe(visitedPlaceIdsForCategory);
          expect(result.pendingPlaceIdsForCategory).not.toBe(pendingPlaceIdsForCategory);
          expect(settled.visitedPlaceIdsForCategory).not.toBe(visitedPlaceIdsForCategory);
          expect(settled.pendingPlaceIdsForCategory).not.toBe(pendingPlaceIdsForCategory);
        }
      ),
      { numRuns: 100 }
    );
  });
});
