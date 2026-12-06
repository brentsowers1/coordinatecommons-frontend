import fc from 'fast-check';
import { renderHook, waitFor, act } from '@testing-library/react';
import {
  useVisitedPlacesLoader,
  toVisitedStateIdsMap,
  updateVisitedPlacesCache,
  clearVisitedPlacesCache,
} from './useVisitedPlacesLoader';
import { PLACE_CATEGORIES } from '../routing/routes';

// Property tests control every mocked request themselves. Let React flush the
// request's promise chain inside act instead of repeatedly polling hook state.
async function waitForLoaderStatus(result, expectedStatus) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(result.current.status).toBe(expectedStatus);
}

const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

// A successful Visit_Record_API list response containing exactly `placeIds`.
function okResponse(placeIds) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ placesVisited: placeIds.map((placeId) => ({ Id: placeId })) }),
  };
}

// The Place_Category a listVisitedPlaces request was made for.
function placeTypeOf(url) {
  return new URL(url).searchParams.get('placeType');
}

// The loader keeps its per-category cache and in-flight requests at module
// level, so every test starts from an empty cache and gets its own fetch.
let originalFetch;

beforeEach(() => {
  originalFetch = global.fetch;
  clearVisitedPlacesCache();
});

afterEach(() => {
  jest.useRealTimers();
  global.fetch = originalFetch;
});

// Smoke tests for the authenticated load-on-mount effect, status/retry
// plumbing (task 8.1), and the load-success map-shaping (task 8.2).
// Comprehensive coverage (Property 8, Property 9, and the 10-second
// timeout/retry unit tests) is added by tasks 8.3, 8.5, 8.6. Task 21.9
// renamed this hook to useVisitedPlacesLoader(session, placeCategory) and
// its returned `visitedStateIds` field to `visitedPlaceIds`; the tests
// below were updated in place (not duplicated) to match, and a new
// per-category cache-reuse test was added.

describe('useVisitedPlacesLoader', () => {
  it('does not call fetch and reports ready when there is no session', () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const { result } = renderHook(() => useVisitedPlacesLoader(null, 'us-state'));

    expect(result.current.status).toBe('ready');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not let a guest mount populate or use the cache for an authenticated mount of the same category', async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(['CA']));

    const guest = renderHook(() => useVisitedPlacesLoader(null, 'us-state'));
    expect(guest.result.current.visitedPlaceIds).toEqual({});
    guest.unmount();

    const signedIn = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    expect(signedIn.result.current.status).toBe('loading');
    await waitFor(() => expect(signedIn.result.current.status).toBe('ready'));
    expect(signedIn.result.current.visitedPlaceIds).toEqual({ CA: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('starts loading and becomes ready with the returned stateIds on success', async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(['CA', 'AZ']));

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ CA: true, AZ: true });
    expect(placeTypeOf(global.fetch.mock.calls[0][0])).toBe('us-state');
  });

  it('reports error status when listVisitedPlaces rejects, and retry() re-issues the call', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(okResponse([]));

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'country'));

    await waitFor(() => expect(result.current.status).toBe('error'));

    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({});
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe('useVisitedPlacesLoader - 10-second load timeout and retry (task 8.6)', () => {
  it('reports status "error" once the internal 10-second timeout fires (Requirements 4.1, 4.2, 4.4)', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_url, init) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject({ name: 'AbortError' });
        });
      });
    });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    // Loading indicator shown while the request is in flight.
    expect(result.current.status).toBe('loading');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });

    expect(result.current.status).toBe('error');
  });

  it('retry() re-issues the request and transitions loading -> ready after a timed-out attempt (Requirement 4.5)', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockImplementationOnce((_url, init) => {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject({ name: 'AbortError' });
          });
        });
      })
      .mockResolvedValueOnce(okResponse(['NY']));

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });

    expect(result.current.status).toBe('error');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.retry();
    });

    expect(result.current.status).toBe('loading');

    // The second fetch resolves immediately; flush its promise chain.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

// "__proto__" is excluded: assigning to that key of a plain object sets the
// prototype instead of creating an own property, so it is covered by its own
// explicit test below rather than by the key-set assertion.
const placeIdsArbitrary = fc.array(
  fc.string().filter((s) => s !== '__proto__'),
  { maxLength: 20 }
);

describe('toVisitedStateIdsMap', () => {
  // Feature: state-visit-tracker, Property 8: Loading visited states replaces the store with exactly what the API returned
  test('property: always yields a map whose keys are exactly the returned placeIds, with every value true', () => {
    fc.assert(
      fc.property(placeIdsArbitrary, (placeIds) => {
        const result = toVisitedStateIdsMap(placeIds);

        expect(new Set(Object.keys(result))).toEqual(new Set(placeIds));
        Object.values(result).forEach((value) => {
          expect(value).toBe(true);
        });
      }),
      { numRuns: 100 }
    );
  });

  test('returns {} for an empty returned list', () => {
    expect(toVisitedStateIdsMap([])).toEqual({});
  });

  test('collapses duplicate placeIds into a single entry', () => {
    expect(toVisitedStateIdsMap(['CA', 'AZ', 'CA'])).toEqual({ CA: true, AZ: true });
  });

  test('keeps ids named like Object.prototype members as ordinary own entries', () => {
    const result = toVisitedStateIdsMap(['constructor', 'toString', 'hasOwnProperty']);

    expect(Object.keys(result).sort()).toEqual(['constructor', 'hasOwnProperty', 'toString']);
    expect(result.constructor).toBe(true);
  });

  test('a "__proto__" placeId cannot change the prototype of the map or of other objects', () => {
    const result = toVisitedStateIdsMap(['CA', '__proto__', 'AZ']);

    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
    expect({}.true).toBeUndefined();
    // The other ids are still recorded.
    expect(result).toMatchObject({ CA: true, AZ: true });
  });
});

describe('useVisitedPlacesLoader - guest initialization after a session (task 8.5)', () => {
  const placeCategoryArbitrary = fc.constantFrom(...PLACE_CATEGORIES);

  // Feature: state-visit-tracker, Property 9: Guest initialization never calls the API and preserves local marks
  it(
    'property: switching to a falsy session after an authenticated load never calls fetch again and leaves visitedPlaceIds unchanged',
    async () => {
      await fc.assert(
        fc
          .asyncProperty(placeCategoryArbitrary, placeIdsArbitrary, async (category, placeIds) => {
            global.fetch = jest.fn().mockResolvedValue(okResponse(placeIds));

            const { result, rerender, unmount } = renderHook(
              ({ session: currentSession }) => useVisitedPlacesLoader(currentSession, category),
              { initialProps: { session } }
            );

            // Load as an authenticated user first, so visitedPlaceIds holds a
            // "pre-existing local map" before we simulate becoming a guest.
            await waitForLoaderStatus(result, 'ready');
            const expectedVisitedPlaceIds = toVisitedStateIdsMap(placeIds);
            expect(result.current.visitedPlaceIds).toEqual(expectedVisitedPlaceIds);

            const fetchCallCountBeforeGuest = global.fetch.mock.calls.length;

            // Simulate logout / an unauthenticated session by rerendering with
            // a falsy session.
            rerender({ session: null });

            // Flush any pending effects triggered by the rerender.
            await act(async () => {});

            expect(result.current.status).toBe('ready');
            expect(global.fetch.mock.calls.length).toBe(fetchCallCountBeforeGuest);
            expect(result.current.visitedPlaceIds).toEqual(expectedVisitedPlaceIds);

            unmount();
          })
          // Each run (and each replay while shrinking) must begin uncached.
          .beforeEach(() => {
            clearVisitedPlacesCache();
          }),
        { numRuns: 25 }
      );
    },
    30000
  );
});

describe('useVisitedPlacesLoader - per-category caching (Requirement 14.5, task 21.9)', () => {
  it('reuses the cached result for an already-successfully-loaded category instead of re-fetching', async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(['NY']));

    const first = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Unmount and mount again for the same category: should reuse the
    // cached result rather than issuing a second request.
    first.unmount();

    const second = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not reuse one category\'s cached result for a different category', async () => {
    global.fetch = jest.fn((url) =>
      Promise.resolve(okResponse(placeTypeOf(url) === 'us-state' ? ['NY'] : ['CA']))
    );

    const first = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));

    const second = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));
    expect(second.result.current.status).toBe('loading');
    await waitFor(() => expect(second.result.current.status).toBe('ready'));

    expect(second.result.current.visitedPlaceIds).toEqual({ CA: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('de-dupes concurrent mounts for the same category while the first request is still in flight (task 26.1)', async () => {
    let resolveFetch;
    global.fetch = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    // Mount twice for the same not-yet-cached category before the first
    // request resolves.
    const first = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));
    const second = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));

    expect(first.result.current.status).toBe('loading');
    expect(second.result.current.status).toBe('loading');
    // Only one underlying fetch should have been issued for both mounts.
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch(okResponse(['TX']));
      // Allow the in-flight promise's .then chains to flush.
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    await waitFor(() => expect(second.result.current.status).toBe('ready'));

    expect(first.result.current.visitedPlaceIds).toEqual({ TX: true });
    expect(second.result.current.visitedPlaceIds).toEqual({ TX: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retry() discards the cached result for its category and fetches it again', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(okResponse(['CA']))
      .mockResolvedValueOnce(okResponse(['NY']));

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ CA: true });

    act(() => {
      result.current.retry();
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);

    // The refreshed result is what later mounts reuse.
    const later = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    expect(later.result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('retry() leaves other categories\' cached results alone', async () => {
    global.fetch = jest.fn((url) => Promise.resolve(okResponse([placeTypeOf(url) === 'us-state' ? 'CA' : 'ON'])));

    const usState = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(usState.result.current.status).toBe('ready'));
    const canada = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));
    await waitFor(() => expect(canada.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(2);

    act(() => {
      usState.result.current.retry();
    });
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(usState.result.current.status).toBe('ready'));

    const canadaAgain = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));
    expect(canadaAgain.result.current.status).toBe('ready');
    expect(canadaAgain.result.current.visitedPlaceIds).toEqual({ ON: true });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
});

describe('clearVisitedPlacesCache', () => {
  it('makes the next mount of an already-loaded category fetch it again', async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(['CA']));
    const first = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    first.unmount();

    clearVisitedPlacesCache();

    const second = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    expect(second.result.current.status).toBe('loading');
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('clears every category, including data written by updateVisitedPlacesCache', () => {
    global.fetch = jest.fn(() => new Promise(() => {}));
    PLACE_CATEGORIES.forEach((category) => updateVisitedPlacesCache(category, { CA: true }));

    clearVisitedPlacesCache();

    PLACE_CATEGORIES.forEach((category) => {
      const { result } = renderHook(() => useVisitedPlacesLoader(session, category));
      expect(result.current.status).toBe('loading');
      expect(result.current.visitedPlaceIds).toEqual({});
    });
    expect(global.fetch).toHaveBeenCalledTimes(PLACE_CATEGORIES.length);
  });

  it('stops a later mount from joining a request that was already in flight', () => {
    global.fetch = jest.fn(() => new Promise(() => {}));
    renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    clearVisitedPlacesCache();
    renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('makes a different session fetch its own data instead of seeing the previous session\'s', async () => {
    // The cache and in-flight requests are keyed by category only, so a
    // session boundary has to clear them for a new session to get its own data.
    const otherSession = { username: 'bob', accessToken: 'other-token', expiresAt: Date.now() + 100000 };
    global.fetch = jest.fn((_url, init) =>
      Promise.resolve(okResponse(init.headers.Authorization === 'token' ? ['CA'] : ['NY']))
    );

    const alice = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(alice.result.current.status).toBe('ready'));
    expect(alice.result.current.visitedPlaceIds).toEqual({ CA: true });
    alice.unmount();

    clearVisitedPlacesCache();

    const bob = renderHook(() => useVisitedPlacesLoader(otherSession, 'us-state'));
    expect(bob.result.current.status).toBe('loading');
    await waitFor(() => expect(bob.result.current.status).toBe('ready'));

    expect(bob.result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls[1][1].headers.Authorization).toBe('other-token');
  });
});

// The Place_Category values supported by the Visit_Record_API.
const placeCategoryArbitrary = fc.constantFrom(...PLACE_CATEGORIES);

describe('useVisitedPlacesLoader - per-category loading/error/retry independence (Requirements 14.2, 14.4, task 26.6)', () => {
  // Mirrors placeBoundaries.test.js's analogous describe block: mounts
  // TWO independent useVisitedPlacesLoader instances for two DIFFERENT
  // categories at once, simulating what MapView will do once task 29
  // wires the real useSelectedPlaceCategory() through. The caching tests
  // above use one category per test, but never assert two categories'
  // loaders are independent of EACH OTHER within the same test -- this
  // fills that gap for the visited-places loader specifically.
  it('issues one request per category and keeps both loading independently of each other (Requirement 14.2)', () => {
    global.fetch = jest.fn(() => new Promise(() => {}));

    const loaderA = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    const loaderB = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));

    expect(loaderA.result.current.status).toBe('loading');
    expect(loaderB.result.current.status).toBe('loading');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls.map(([url]) => placeTypeOf(url)).sort()).toEqual([
      'canada-state',
      'us-state',
    ]);
  });

  it("does not let one category's failure affect a different category's ready status, and each retry() only re-issues its own category's request (Requirement 14.4)", async () => {
    // categoryA's first request fails; every other request succeeds.
    let categoryAHasFailed = false;
    global.fetch = jest.fn((url) => {
      if (placeTypeOf(url) === 'us-state' && !categoryAHasFailed) {
        categoryAHasFailed = true;
        return Promise.reject(new Error('network down for categoryA'));
      }
      return Promise.resolve(okResponse([]));
    });

    const loaderA = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    const loaderB = renderHook(() => useVisitedPlacesLoader(session, 'canada-state'));

    await waitFor(() => expect(loaderA.result.current.status).toBe('error'));
    await waitFor(() => expect(loaderB.result.current.status).toBe('ready'));

    expect(global.fetch).toHaveBeenCalledTimes(2);

    act(() => {
      loaderA.result.current.retry();
    });

    await waitFor(() => expect(loaderA.result.current.status).toBe('ready'));

    // Retrying categoryA must not have re-fetched or altered categoryB,
    // which never called retry(): exactly one additional fetch call, for
    // categoryA, and categoryB's status/data untouched.
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(placeTypeOf(global.fetch.mock.calls[2][0])).toBe('us-state');
    expect(loaderB.result.current.status).toBe('ready');
    expect(loaderB.result.current.visitedPlaceIds).toEqual({});
  });
});

describe('Property 30: stale in-flight results are always discarded', () => {
  // Feature: state-visit-tracker, Property 30: A stale in-flight request's result is always discarded without mutating the store
  //
  // For ANY two distinct categories and ANY returned placeId data, a request
  // that goes stale because the same hook instance switches away from its
  // category before the request settles must never be reflected in that
  // instance's later state, and must never poison the module-level cache for
  // the stale category -- regardless of whether the late-arriving stale
  // result is a success or a rejection (Requirement 14.7's "resolves
  // (success or failure)" wording).
  const placeIdsArb = fc.array(
    fc.string({ minLength: 1, maxLength: 10 }).filter((s) => s !== '__proto__'),
    { maxLength: 8 }
  );

  const propertyArb = fc.record({
    categories: fc
      .tuple(placeCategoryArbitrary, placeCategoryArbitrary)
      .filter(([staleCategory, newCategory]) => staleCategory !== newCategory),
    newPlaceIds: placeIdsArb,
    stalePlaceIds: placeIdsArb,
    staleOutcomeIsSuccess: fc.boolean(),
    freshPlaceIdsAfterDiscard: placeIdsArb,
  });

  test(
    "property: a stale category's late-arriving result (success or failure) never mutates a switched-away instance's state, and never populates that category's cache",
    async () => {
      await fc.assert(
        fc
          .asyncProperty(
            propertyArb,
            async ({
              categories: [staleCategory, newCategory],
              newPlaceIds,
              stalePlaceIds,
              staleOutcomeIsSuccess,
              freshPlaceIdsAfterDiscard,
            }) => {
              let settleStaleFetch;
              global.fetch = jest.fn().mockImplementation(
                () =>
                  new Promise((resolve, reject) => {
                    settleStaleFetch = { resolve, reject };
                  })
              );

              const { result, rerender, unmount } = renderHook(
                ({ placeCategory }) => useVisitedPlacesLoader(session, placeCategory),
                { initialProps: { placeCategory: staleCategory } }
              );

              // The request for staleCategory is in flight.
              expect(result.current.status).toBe('loading');

              // Switch the SAME hook instance away from staleCategory before
              // its request settles, and let newCategory's own request
              // succeed.
              global.fetch = jest.fn().mockResolvedValue(okResponse(newPlaceIds));

              rerender({ placeCategory: newCategory });

              await waitForLoaderStatus(result, 'ready');
              const expectedNewVisitedPlaceIds = toVisitedStateIdsMap(newPlaceIds);
              expect(result.current.visitedPlaceIds).toEqual(expectedNewVisitedPlaceIds);

              // Now let the stale, original staleCategory request settle
              // late -- either as a success or as a rejection, per this
              // run's generated outcome.
              await act(async () => {
                if (staleOutcomeIsSuccess) {
                  settleStaleFetch.resolve(okResponse(stalePlaceIds));
                } else {
                  settleStaleFetch.reject(new Error('stale request failed late'));
                }
                await Promise.resolve();
                await Promise.resolve();
                await Promise.resolve();
              });

              // (a) The instance's current rendered state still reflects
              // newCategory's data, completely unaffected by the stale
              // resolution, whether it was a late success or a late
              // failure.
              expect(result.current.status).toBe('ready');
              expect(result.current.visitedPlaceIds).toEqual(expectedNewVisitedPlaceIds);

              // (b) A FRESH instance for staleCategory afterward must
              // trigger a genuine new fetch (proving no cache entry was
              // created for the discarded stale result -- true whether the
              // stale result was a success or a failure, since only
              // successful loads are ever cached), and that fresh fetch's
              // own (different, arbitrary) result -- not the discarded one
              // -- is what gets reported.
              global.fetch = jest.fn().mockResolvedValue(okResponse(freshPlaceIdsAfterDiscard));

              const freshMount = renderHook(() => useVisitedPlacesLoader(session, staleCategory));
              expect(freshMount.result.current.status).toBe('loading');
              expect(global.fetch).toHaveBeenCalledTimes(1);

              await waitForLoaderStatus(freshMount.result, 'ready');
              expect(freshMount.result.current.visitedPlaceIds).toEqual(
                toVisitedStateIdsMap(freshPlaceIdsAfterDiscard)
              );

              freshMount.unmount();
              unmount();
            }
          )
          // fast-check replays generated cases while shrinking, and each run
          // fills the module-level cache, so every run starts uncached.
          .beforeEach(() => {
            clearVisitedPlacesCache();
          }),
        { numRuns: 20 }
      );
    },
    30000
  );
});

// Bugfix regression tests: updateVisitedPlacesCache (exported so
// useStateBoundaryClickHandler can keep this module's per-category cache in
// sync with direct writes it makes to the Shared_State_Store after a save
// settles -- see that export's doc comment above for the full bug this
// closes: a stale cache entry being reapplied over freshly-saved data when
// switching Selected_Place_Category away and back).
describe('updateVisitedPlacesCache', () => {
  it('writes the cache entry for a category, so a subsequent mount reports ready with exactly that data without calling fetch', () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    updateVisitedPlacesCache('us-state', { NY: true, NJ: true });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));

    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({ NY: true, NJ: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('overwrites a previously-cached (e.g. stale pre-save) entry for the same category', async () => {
    // Populate the cache the normal way (a real successful load).
    global.fetch = jest.fn().mockResolvedValue(okResponse([]));
    const first = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    expect(first.result.current.visitedPlaceIds).toEqual({});
    first.unmount();

    // Simulate a save settling: directly update the cache to reflect the
    // new authoritative membership map for this category.
    updateVisitedPlacesCache('us-state', { CA: true });

    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const second = renderHook(() => useVisitedPlacesLoader(session, 'us-state'));
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.visitedPlaceIds).toEqual({ CA: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
