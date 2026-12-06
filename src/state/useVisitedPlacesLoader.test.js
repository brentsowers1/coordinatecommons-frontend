import fc from 'fast-check';
import { renderHook, waitFor, act } from '@testing-library/react';
import {
  useVisitedPlacesLoader,
  toVisitedStateIdsMap,
  updateVisitedPlacesCache,
  clearVisitedPlacesCache,
} from './useVisitedPlacesLoader';

// Property tests control every mocked request themselves. Let React flush the
// request's promise chain inside act instead of repeatedly polling hook state.
async function waitForLoaderStatus(result, expectedStatus) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(result.current.status).toBe(expectedStatus);
}

// Smoke tests for the authenticated load-on-mount effect, status/retry
// plumbing (task 8.1), and the load-success map-shaping (task 8.2).
// Comprehensive coverage (Property 8, Property 9, and the 10-second
// timeout/retry unit tests) is added by tasks 8.3, 8.5, 8.6. Task 21.9
// renamed this hook to useVisitedPlacesLoader(session, placeCategory) and
// its returned `visitedStateIds` field to `visitedPlaceIds`; the tests
// below were updated in place (not duplicated) to match, and a new
// per-category cache-reuse test was added.

beforeEach(() => {
  clearVisitedPlacesCache();
});

describe('useVisitedPlacesLoader', () => {
  afterEach(() => {
    global.fetch = undefined;
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  it('does not call fetch and reports ready when there is no session', () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const { result } = renderHook(() => useVisitedPlacesLoader(null, 'us-state'));

    expect(result.current.status).toBe('ready');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('starts loading and becomes ready with the returned stateIds on success', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ placesVisited: [{ Id: 'CA' }, { Id: 'AZ' }] }),
    });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state-smoke-1'));

    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ CA: true, AZ: true });
  });

  it('reports error status when listVisitedPlaces rejects, and retry() re-issues the call', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [] }),
      });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state-smoke-2'));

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
  afterEach(() => {
    global.fetch = undefined;
    jest.useRealTimers();
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  it('reports status "error" once the internal 10-second timeout fires (Requirements 4.1, 4.2, 4.4)', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_url, init) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject({ name: 'AbortError' });
        });
      });
    });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state-timeout-1'));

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
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [{ Id: 'NY' }] }),
      });

    const { result } = renderHook(() => useVisitedPlacesLoader(session, 'us-state-timeout-2'));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });

    expect(result.current.status).toBe('error');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.retry();
    });

    expect(result.current.status).toBe('loading');

    // Switch back to real timers so the second (successful, non-aborting)
    // fetch's promise microtasks resolve without needing to advance fake
    // timers further.
    jest.useRealTimers();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

// Arbitrary for an arbitrary "prior visitedPlaceIds map" (including the
// empty map). `toVisitedStateIdsMap` doesn't actually take this as an
// input (see useVisitedPlacesLoader.js: the result unconditionally
// replaces whatever visitedPlaceIds held before, so the function doesn't
// need the prior value as a parameter at all -- consistent with how
// sessionHandlers.test.js's Property 2/4 tests handle this same pattern),
// so the property below demonstrates the outcome is the same regardless of
// this value by simply not passing it in. This reduces the property to:
// for any list of placeIds returned by the Visit_Record_API, the resulting
// map's keys are always exactly that list's unique values.
const priorVisitedStateIdsArb = fc.dictionary(fc.string(), fc.constant(true));

// Excludes "__proto__" (and other reserved/prototype-chain keys): a plain
// object used as a map treats a "__proto__" key specially (it sets the
// prototype rather than an own property), which is a JS object-literal
// pitfall unrelated to toVisitedStateIdsMap's actual behavior -- real
// placeIds are USPS codes and never take this value. Without this filter,
// fc.string() can generate "__proto__" as an array element, which
// toVisitedStateIdsMap assigns via `visitedPlaceIdsMap[placeId] = true` on
// a plain `{}` -- reassigning the prototype instead of creating an own
// property, so it never shows up in Object.keys(result) and spuriously
// fails the property's key-set assertion.
const returnedStateIdsArb = fc.array(
  fc.string().filter((s) => s !== '__proto__' && s !== 'constructor' && s !== 'prototype'),
  { maxLength: 20 }
);

describe('toVisitedStateIdsMap', () => {
  // Feature: state-visit-tracker, Property 8: Loading visited states replaces the store with exactly what the API returned
  test('property: always yields a map whose keys are exactly the returned placeIds, with every value true, regardless of any prior visitedPlaceIds', () => {
    fc.assert(
      fc.property(priorVisitedStateIdsArb, returnedStateIdsArb, (priorVisitedPlaceIds, placeIds) => {
        // priorVisitedPlaceIds is generated to demonstrate the property
        // holds "for any prior visitedPlaceIds map", but is intentionally
        // not passed to toVisitedStateIdsMap since it unconditionally
        // replaces the prior value rather than accepting it as input.
        const result = toVisitedStateIdsMap(placeIds);

        const expectedKeys = new Set(placeIds);
        expect(new Set(Object.keys(result))).toEqual(expectedKeys);
        Object.values(result).forEach((value) => {
          expect(value).toBe(true);
        });
      }),
      { numRuns: 100 }
    );
  });

  // Empty-list case is naturally covered by returnedStateIdsArb (fc.array
  // defaults to minLength: 0), but pin it down explicitly too.
  test('returns {} for an empty returned list', () => {
    expect(toVisitedStateIdsMap([])).toEqual({});
  });
});

describe('useVisitedPlacesLoader - guest initialization after a session (task 8.5)', () => {
  afterEach(() => {
    global.fetch = undefined;
  });

  // Feature: state-visit-tracker, Property 9: Guest initialization never calls the API and preserves local marks
  it(
    'property: switching to a falsy session after an authenticated load never calls fetch again and leaves visitedPlaceIds unchanged',
    async () => {
      await fc.assert(
        fc.asyncProperty(returnedStateIdsArb, async (placeIds) => {
          const session = {
            username: 'alice',
            accessToken: 'token',
            expiresAt: Date.now() + 100000,
          };

          global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                placesVisited: placeIds.map((placeId) => ({ Id: placeId })),
              }),
          });

          // A fresh, unique category per property run so this test's
          // mounts never hit useVisitedPlacesLoader's per-category cache
          // from an earlier run/property case.
          const category = `us-state-guest-property-${Math.random()}`;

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
        }),
        { numRuns: 25 }
      );
    },
    30000
  );
});

describe('useVisitedPlacesLoader - per-category caching (Requirement 14.5, task 21.9)', () => {
  afterEach(() => {
    global.fetch = undefined;
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  it('reuses the cached result for an already-successfully-loaded category instead of re-fetching', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ placesVisited: [{ Id: 'NY' }] }),
    });

    const category = 'us-state-test-unique-cache';

    const first = renderHook(() => useVisitedPlacesLoader(session, category));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Unmount and mount again for the same category: should reuse the
    // cached result rather than issuing a second request.
    first.unmount();

    const second = renderHook(() => useVisitedPlacesLoader(session, category));
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.visitedPlaceIds).toEqual({ NY: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('de-dupes concurrent mounts for the same category while the first request is still in flight (task 26.1)', async () => {
    let resolveFetch;
    global.fetch = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    const category = 'us-state-test-concurrent-inflight';

    // Mount twice for the same not-yet-cached category before the first
    // request resolves.
    const first = renderHook(() => useVisitedPlacesLoader(session, category));
    const second = renderHook(() => useVisitedPlacesLoader(session, category));

    expect(first.result.current.status).toBe('loading');
    expect(second.result.current.status).toBe('loading');
    // Only one underlying fetch should have been issued for both mounts.
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [{ Id: 'TX' }] }),
      });
      // Allow the in-flight promise's .then chains to flush.
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    await waitFor(() => expect(second.result.current.status).toBe('ready'));

    expect(first.result.current.visitedPlaceIds).toEqual({ TX: true });
    expect(second.result.current.visitedPlaceIds).toEqual({ TX: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);

    first.unmount();
    second.unmount();
  });
});

describe('useVisitedPlacesLoader - per-category loading/error/retry independence (Requirements 14.2, 14.4, task 26.6)', () => {
  // Mirrors placeBoundaries.test.js's analogous describe block: mounts
  // TWO independent useVisitedPlacesLoader instances for two DIFFERENT
  // categories at once, simulating what MapView will do once task 29
  // wires the real useSelectedPlaceCategory() through (MapView.jsx
  // currently hardcodes 'us-state' for this loader too; see that file's
  // task 21.9 comment). Asserts that two categories' loaders are
  // independent of EACH OTHER within the same test.
  afterEach(() => {
    global.fetch = undefined;
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  it("does not let one category's failure affect a different category's ready status, and each retry() only re-issues its own category's request (Requirement 14.4)", async () => {
    const categoryA = 'us-state-test-independence-error-a';
    const categoryB = 'canada-state-test-independence-error-b';

    // Category A's first request fails; every other request, including A's
    // retry, succeeds. Requests are told apart by the placeType in the URL.
    let categoryAFailed = false;
    global.fetch = jest.fn((url) => {
      if (!categoryAFailed && url.includes(`placeType=${categoryA}`)) {
        categoryAFailed = true;
        return Promise.reject(new Error('network down for categoryA'));
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [] }),
      });
    });

    const loaderA = renderHook(() => useVisitedPlacesLoader(session, categoryA));
    const loaderB = renderHook(() => useVisitedPlacesLoader(session, categoryB));

    await waitFor(() => expect(loaderA.result.current.status).toBe('error'));
    await waitFor(() => expect(loaderB.result.current.status).toBe('ready'));

    // categoryB remains 'ready' -- categoryA's error never touched it.
    expect(loaderB.result.current.status).toBe('ready');

    const fetchCallsBeforeRetry = global.fetch.mock.calls.length;
    expect(fetchCallsBeforeRetry).toBe(2);

    act(() => {
      loaderA.result.current.retry();
    });

    await waitFor(() => expect(loaderA.result.current.status).toBe('ready'));

    // Retrying categoryA must not have re-fetched or altered categoryB,
    // which never called retry(): exactly one additional fetch call (for
    // categoryA's retry), and categoryB's status/data untouched.
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(loaderB.result.current.status).toBe('ready');
    expect(loaderB.result.current.visitedPlaceIds).toEqual({});

    loaderA.unmount();
    loaderB.unmount();
  });
});

describe('Property 30: stale in-flight results are always discarded', () => {
  // Feature: state-visit-tracker, Property 30: A stale in-flight request's result is always discarded without mutating the store
  //
  // For ANY two distinct categories and ANY returned placeId data, a
  // request that goes stale because the same hook instance switches away
  // from its category before the request settles must never be reflected
  // in that instance's later state, and must never poison the module-level
  // cache for the stale category -- regardless of whether the late-arriving
  // stale result is a success or a rejection (Requirement 14.7's "resolves
  // (success or failure)" wording).
  afterEach(() => {
    global.fetch = undefined;
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  // A monotonically increasing counter suffix guarantees every property
  // run (and every fixed example elsewhere in this file) uses a category
  // never seen before by the module-level visitedPlacesCacheByCategory
  // cache, which otherwise persists across property runs and across the
  // whole test file (same technique as placeBoundaries.test.js's
  // Property 28 test).
  let runCounter = 0;
  function uniqueCategoryArb(label) {
    return fc.string({ minLength: 3, maxLength: 12 }).map((s) => {
      runCounter += 1;
      return `prop30-${label}-${runCounter}-${s}`;
    });
  }

  const placeIdsArb = fc.array(
    fc.string({ minLength: 1, maxLength: 10 }).filter((s) => s !== '__proto__' && s !== 'constructor' && s !== 'prototype'),
    { maxLength: 8 }
  );

  const propertyArb = fc.record({
    staleCategory: uniqueCategoryArb('stale'),
    newCategory: uniqueCategoryArb('new'),
    newPlaceIds: placeIdsArb,
    stalePlaceIds: placeIdsArb,
    staleOutcomeIsSuccess: fc.boolean(),
    freshPlaceIdsAfterDiscard: placeIdsArb,
  });

  test(
    "property: a stale category's late-arriving result (success or failure) never mutates a switched-away instance's state, and never populates that category's cache",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          propertyArb,
          async ({
            staleCategory,
            newCategory,
            newPlaceIds,
            stalePlaceIds,
            staleOutcomeIsSuccess,
            freshPlaceIdsAfterDiscard,
          }) => {
            // fast-check can replay a generated case while shrinking. Clear
            // the module-scoped cache so a replay starts with the same
            // uncached precondition as its original execution.
            clearVisitedPlacesCache();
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
            global.fetch = jest.fn().mockResolvedValue({
              ok: true,
              status: 200,
              json: () => Promise.resolve({ placesVisited: newPlaceIds.map((placeId) => ({ Id: placeId })) }),
            });

            rerender({ placeCategory: newCategory });

            await waitForLoaderStatus(result, 'ready');
            const expectedNewVisitedPlaceIds = toVisitedStateIdsMap(newPlaceIds);
            expect(result.current.visitedPlaceIds).toEqual(expectedNewVisitedPlaceIds);

            // Now let the stale, original staleCategory request settle
            // late -- either as a success or as a rejection, per this
            // run's generated outcome.
            await act(async () => {
              if (staleOutcomeIsSuccess) {
                settleStaleFetch.resolve({
                  ok: true,
                  status: 200,
                  json: () => Promise.resolve({ placesVisited: stalePlaceIds.map((placeId) => ({ Id: placeId })) }),
                });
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
            global.fetch = jest.fn().mockResolvedValue({
              ok: true,
              status: 200,
              json: () =>
                Promise.resolve({
                  placesVisited: freshPlaceIdsAfterDiscard.map((placeId) => ({ Id: placeId })),
                }),
            });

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
        ),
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
  afterEach(() => {
    global.fetch = undefined;
  });

  const session = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

  it('writes/overwrites the cache entry for a category, so a subsequent mount reports ready with exactly that data without calling fetch', () => {
    const category = 'us-state-test-update-cache-direct';
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    updateVisitedPlacesCache(category, { NY: true, NJ: true });

    const { result, unmount } = renderHook(() => useVisitedPlacesLoader(session, category));

    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({ NY: true, NJ: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    unmount();
  });

  it('overwrites a previously-cached (e.g. stale pre-save) entry for the same category', async () => {
    const category = 'us-state-test-update-cache-overwrite';

    // Populate the cache the normal way (a real successful load).
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ placesVisited: [] }),
    });
    const first = renderHook(() => useVisitedPlacesLoader(session, category));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    expect(first.result.current.visitedPlaceIds).toEqual({});
    first.unmount();

    // Simulate a save settling: directly update the cache to reflect the
    // new authoritative membership map for this category.
    updateVisitedPlacesCache(category, { CA: true });

    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const second = renderHook(() => useVisitedPlacesLoader(session, category));
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.visitedPlaceIds).toEqual({ CA: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    second.unmount();
  });
});
