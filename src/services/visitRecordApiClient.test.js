import fc from 'fast-check';
import {
  listPublicVisitedPlaces,
  listVisitedPlaces,
  saveUserAttributes,
  saveVisitedPlace,
} from './visitRecordApiClient';
import { PLACE_CATEGORIES } from '../routing/routes';

// Arbitrary for a non-null Session, varying only the accessToken (the field
// that matters for the Authorization header); other fields are along for
// the ride and unused by the client.
const sessionArbitrary = fc
  .record({
    username: fc.string({ maxLength: 20 }),
    accessToken: fc.string(),
    expiresAt: fc.integer(),
  });

// Every Place_Category the app supports (Requirement 15.2; design.md's
// "Visit_Record_API Contract"), including 'us-county'.
const placeCategoryArbitrary = fc.constantFrom(...PLACE_CATEGORIES);

// Tests below assign `global.fetch` directly; put back whatever was there.
const originalFetch = global.fetch;
afterEach(() => {
  if (originalFetch === undefined) {
    delete global.fetch;
  } else {
    global.fetch = originalFetch;
  }
});

describe('visitRecordApiClient', () => {
  it('listVisitedPlaces resolves to an empty array without calling fetch when session is null', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const result = await listVisitedPlaces(null, 'us-state');

    expect(result).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('listPublicVisitedPlaces resolves the username, then requests public visits without Authorization', async () => {
    const fetchSpy = jest.fn((url) => {
      if (url.includes('/user-attribute-public?')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ Username: 'owner/name with spaces', UserId: 'sub-123' }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [{ Id: 'CA' }, { Id: 'NV' }] }),
      });
    });
    global.fetch = fetchSpy;

    await expect(
      listPublicVisitedPlaces('owner/name with spaces', 'us-state')
    ).resolves.toEqual(['CA', 'NV']);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [attributesUrl, attributesInit] = fetchSpy.mock.calls[0];
    expect(attributesUrl).toContain('/user-attribute-public?');
    expect(attributesInit.method).toBe('GET');
    expect(attributesUrl).toContain(
      `username=${encodeURIComponent('owner/name with spaces')}`
    );
    expect(attributesInit.headers).not.toHaveProperty('Authorization');

    const [visitsUrl, visitsInit] = fetchSpy.mock.calls[1];
    expect(visitsInit.method).toBe('GET');
    expect(visitsUrl).toContain('/visit-public?');
    expect(visitsUrl).toContain('placeType=us-state');
    expect(visitsUrl).toContain('sub=sub-123');
    expect(visitsInit.headers).not.toHaveProperty('Authorization');
  });

  // The real GetUserAttributes lambda answers an unknown username with
  // HTTP 500 {"Error":"No user attributes found"}.
  it('listPublicVisitedPlaces rejects with FAILURE and skips the visits request when the username lookup returns the backend\'s 500 for an unknown user', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ Error: 'No user attributes found' }),
    });

    await expect(listPublicVisitedPlaces('unknown', 'us-state')).rejects.toEqual({
      kind: 'FAILURE',
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toContain('/user-attribute-public?');
  });

  it('listPublicVisitedPlaces defensively rejects with FAILURE when a 200 username lookup has no UserId', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ Username: 'unknown' }),
    });

    await expect(listPublicVisitedPlaces('unknown', 'country')).rejects.toEqual({
      kind: 'FAILURE',
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('listPublicVisitedPlaces does not call fetch without an owner username', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    await expect(listPublicVisitedPlaces(null, 'country')).resolves.toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('saveVisitedPlace resolves without calling fetch when session is null', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    await expect(saveVisitedPlace(null, 'us-state', 'CA', true)).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Feature: state-visit-tracker, Property 15: Every Visit_Record_API request carries the session's access token as the Authorization header
  it('listVisitedPlaces always sends a GET with Authorization: <session.accessToken> and returns the Id of each visited place, for any placeCategory', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionArbitrary,
        placeCategoryArbitrary,
        fc.array(fc.string(), { maxLength: 5 }),
        async (session, placeCategory, placeIds) => {
          const fetchSpy = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({ placesVisited: placeIds.map((Id) => ({ Id, UpdatedAt: 'x' })) }),
          });
          global.fetch = fetchSpy;

          const result = await listVisitedPlaces(session, placeCategory);

          expect(result).toEqual(placeIds);
          expect(fetchSpy).toHaveBeenCalledTimes(1);
          const [url, init] = fetchSpy.mock.calls[0];
          expect(url).toContain(`placeType=${placeCategory}`);
          expect(init.method).toBe('GET');
          expect(init.headers.Authorization).toBe(session.accessToken);
        }
      ),
      { numRuns: 100 }
    );
  });

  it('listVisitedPlaces resolves to an empty array when the response has no placesVisited field', async () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: 1 };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });

    await expect(listVisitedPlaces(session, 'us-county')).resolves.toEqual([]);
  });

  // Feature: state-visit-tracker, Property 15: Every Visit_Record_API request carries the session's access token as the Authorization header
  it('saveVisitedPlace always sends Authorization: <session.accessToken>, for any placeCategory', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionArbitrary,
        placeCategoryArbitrary,
        fc.string(),
        fc.boolean(),
        async (session, placeCategory, placeId, visited) => {
          const fetchSpy = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                username: session.username,
                placeId,
                visited,
              }),
          });
          global.fetch = fetchSpy;

          await saveVisitedPlace(session, placeCategory, placeId, visited);

          expect(fetchSpy).toHaveBeenCalledTimes(1);
          const [, init] = fetchSpy.mock.calls[0];
          expect(init.headers.Authorization).toBe(session.accessToken);
        }
      ),
      { numRuns: 100 }
    );
  });

  // The SaveVisit lambda treats anything other than `visited === true` as an
  // unvisit, so the body must carry real booleans and exactly these fields.
  it('saveVisitedPlace POSTs JSON with exactly { placeId, placeType, visited } and resolves with the response body, for any input', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionArbitrary,
        placeCategoryArbitrary,
        fc.string(),
        fc.boolean(),
        async (session, placeCategory, placeId, visited) => {
          const responseBody = { username: session.username, placeId, visited };
          const fetchSpy = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: () => Promise.resolve(responseBody),
          });
          global.fetch = fetchSpy;

          const result = await saveVisitedPlace(session, placeCategory, placeId, visited);

          expect(result).toEqual(responseBody);
          const [url, init] = fetchSpy.mock.calls[0];
          expect(url).toMatch(/\/visit$/);
          expect(init.method).toBe('POST');
          expect(init.headers['Content-Type']).toBe('application/json');
          expect(JSON.parse(init.body)).toEqual({ placeId, placeType: placeCategory, visited });
        }
      ),
      { numRuns: 100 }
    );
  });

  it.each([true, false])(
    'saveVisitedPlace sends visited: %s as a JSON boolean',
    async (visited) => {
      const session = { username: 'alice', accessToken: 'token-123', expiresAt: 1 };
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ username: 'alice', placeId: 'CA', visited }),
      });

      await saveVisitedPlace(session, 'us-state', 'CA', visited);

      const [, init] = global.fetch.mock.calls[0];
      expect(JSON.parse(init.body).visited).toBe(visited);
      expect(init.body).toContain(`"visited":${visited}`);
    }
  );

  it.each(PLACE_CATEGORIES)(
    'listVisitedPlaces requests a URL ending in /visit?placeType=%s, while saveVisitedPlace requests the bare /visit URL with no query string',
    async (placeCategory) => {
      const session = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };

      const listFetchSpy = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ placesVisited: [] }),
      });
      global.fetch = listFetchSpy;
      await listVisitedPlaces(session, placeCategory);
      const [listUrl] = listFetchSpy.mock.calls[0];
      expect(listUrl).toMatch(new RegExp(`/visit\\?placeType=${placeCategory}$`));

      const saveFetchSpy = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ username: 'alice', placeId: 'CA', visited: true }),
      });
      global.fetch = saveFetchSpy;
      await saveVisitedPlace(session, placeCategory, 'CA', true);
      const [saveUrl, saveInit] = saveFetchSpy.mock.calls[0];
      expect(saveUrl).toMatch(/\/visit$/);
      expect(saveUrl).not.toContain('?');
      expect(JSON.parse(saveInit.body).placeType).toBe(placeCategory);
    }
  );

  // The classification below happens in the shared request helper, before the
  // Place_Category is looked at, so a single category is enough per path.
  describe('timeout, failure, and auth-error classification', () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };

    afterEach(() => {
      jest.useRealTimers();
    });

    it('listVisitedPlaces rejects with { kind: "TIMEOUT" } when the request is aborted after 10 seconds', async () => {
      jest.useFakeTimers();
      global.fetch = jest.fn((_url, init) => {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject({ name: 'AbortError' });
          });
        });
      });

      const promise = listVisitedPlaces(session, 'us-state');
      const expectation = expect(promise).rejects.toEqual({ kind: 'TIMEOUT' });
      await jest.advanceTimersByTimeAsync(10000);
      await expectation;
    });

    it('saveVisitedPlace rejects with { kind: "TIMEOUT" } when the request is aborted after 10 seconds', async () => {
      jest.useFakeTimers();
      global.fetch = jest.fn((_url, init) => {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject({ name: 'AbortError' });
          });
        });
      });

      const promise = saveVisitedPlace(session, 'us-state', 'CA', true);
      const expectation = expect(promise).rejects.toEqual({ kind: 'TIMEOUT' });
      await jest.advanceTimersByTimeAsync(10000);
      await expectation;
    });

    it('does not abort the request before the 10 second timeout elapses', async () => {
      jest.useFakeTimers();
      let signal;
      global.fetch = jest.fn((_url, init) => {
        signal = init.signal;
        return new Promise(() => {});
      });

      listVisitedPlaces(session, 'us-state');
      await jest.advanceTimersByTimeAsync(9999);
      expect(signal.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(signal.aborted).toBe(true);
    });

    it('listVisitedPlaces rejects with { kind: "FAILURE" } for a non-ok, non-401/403 response', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });

      await expect(listVisitedPlaces(session, 'us-state')).rejects.toEqual({ kind: 'FAILURE' });
    });

    it('saveVisitedPlace rejects with { kind: "FAILURE" } for a non-ok, non-401/403 response', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });

      await expect(saveVisitedPlace(session, 'us-state', 'CA', true)).rejects.toEqual({ kind: 'FAILURE' });
    });

    it('listVisitedPlaces rejects with { kind: "FAILURE" } when fetch rejects outright (network error)', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('network error'));

      await expect(listVisitedPlaces(session, 'us-state')).rejects.toEqual({ kind: 'FAILURE' });
    });

    it('saveVisitedPlace rejects with { kind: "FAILURE" } when fetch rejects outright (network error)', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('network error'));

      await expect(saveVisitedPlace(session, 'us-state', 'CA', true)).rejects.toEqual({ kind: 'FAILURE' });
    });

    it('listVisitedPlaces rejects with { kind: "FAILURE" } when the response body is malformed JSON', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('bad json')),
      });

      await expect(listVisitedPlaces(session, 'us-state')).rejects.toEqual({ kind: 'FAILURE' });
    });

    it('saveVisitedPlace rejects with { kind: "FAILURE" } when the response body is malformed JSON', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('bad json')),
      });

      await expect(saveVisitedPlace(session, 'us-state', 'CA', true)).rejects.toEqual({ kind: 'FAILURE' });
    });

    it.each([401, 403])(
      'listVisitedPlaces rejects with { kind: "AUTH_ERROR" } for a %i response',
      async (status) => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false, status });

        await expect(listVisitedPlaces(session, 'us-state')).rejects.toEqual({ kind: 'AUTH_ERROR' });
      }
    );

    it.each([401, 403])(
      'saveVisitedPlace rejects with { kind: "AUTH_ERROR" } for a %i response',
      async (status) => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false, status });

        await expect(saveVisitedPlace(session, 'us-state', 'CA', true)).rejects.toEqual({ kind: 'AUTH_ERROR' });
      }
    );
  });
  describe('Property 32: every request sent while a category is selected carries that category\'s placeType', () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };

    // An arbitrary describing one "operation": either a list call or a save
    // (mark/unmark) call. The placeCategory is tagged onto each operation below.
    const operationArbitrary = fc.oneof(
      fc.record({ type: fc.constant('list') }),
      fc.record({
        type: fc.constant('save'),
        placeId: fc.string(),
        visited: fc.boolean(),
      })
    );

    // Captures every fetch call's URL/body as a { placeType } extracted
    // from wherever the client puts it (query param for list, body field
    // for save), regardless of which operation produced it.
    function extractPlaceType(url, init) {
      if (init.method === 'GET') {
        const match = url.match(/placeType=([^&]+)/);
        return match ? match[1] : undefined;
      }
      return JSON.parse(init.body).placeType;
    }

    // An operation tagged with its OWN placeCategory: proves that consecutive
    // calls issued for different categories never leak or drift onto one
    // another's placeType (e.g. through a client that cached placeType).
    const taggedOperationArbitrary = fc.tuple(placeCategoryArbitrary, operationArbitrary).map(
      ([placeCategory, operation]) => ({ placeCategory, ...operation })
    );

    // Feature: state-visit-tracker, Property 32: Every Visit_Record_API request sent while a category is selected carries that category's placeType
    it('every request in a sequence interleaving different placeCategories carries its own operation\'s placeCategory, never another operation\'s', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(taggedOperationArbitrary, { minLength: 1, maxLength: 10 }),
          async (operations) => {
            const capturedPlaceTypes = [];
            global.fetch = jest.fn((url, init) => {
              capturedPlaceTypes.push(extractPlaceType(url, init));
              if (init.method === 'GET') {
                return Promise.resolve({
                  ok: true,
                  status: 200,
                  json: () => Promise.resolve({ placesVisited: [] }),
                });
              }
              return Promise.resolve({
                ok: true,
                status: 200,
                json: () => Promise.resolve({ username: session.username, visited: true }),
              });
            });

            for (const operation of operations) {
              if (operation.type === 'list') {
                await listVisitedPlaces(session, operation.placeCategory);
              } else {
                await saveVisitedPlace(session, operation.placeCategory, operation.placeId, operation.visited);
              }
            }

            expect(capturedPlaceTypes).toEqual(operations.map((operation) => operation.placeCategory));
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});

describe('saveUserAttributes', () => {
  it('resolves without calling fetch when session is null', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    await expect(saveUserAttributes(null, { LastLogin: 'x' })).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('POSTs the attributes as JSON to /user-attribute with the session token as Authorization', async () => {
    const fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
    global.fetch = fetchSpy;
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: 1 };

    await saveUserAttributes(session, { LastLogin: '2026-12-05T00:00:00.000Z' });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url.endsWith('/user-attribute')).toBe(true);
    expect(url).not.toContain('user-attribute-public');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('token-123');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ LastLogin: '2026-12-05T00:00:00.000Z' });
  });

  it('classifies a 401 as an AUTH_ERROR and other failures as FAILURE', async () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: 1 };

    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, json: () => Promise.resolve({}) });
    await expect(saveUserAttributes(session, {})).rejects.toEqual({ kind: 'AUTH_ERROR' });

    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({}) });
    await expect(saveUserAttributes(session, {})).rejects.toEqual({ kind: 'FAILURE' });
  });
});