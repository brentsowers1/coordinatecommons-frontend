import * as fc from 'fast-check';
import { PLACE_CATEGORIES } from '../data/placeCategories';
import { getAuthorizationToken } from './authenticationService';
import {
  listPublicVisitedPlaces,
  listVisitedPlaces,
  saveUserAttributes,
  saveVisitedPlace,
} from './visitRecordApiClient';

// The session's own token is used unless a test says otherwise, so no test
// depends on the clock or on Cognito.
jest.mock('./authenticationService', () => ({
  getAuthorizationToken: jest.fn(),
}));

beforeEach(() => {
  getAuthorizationToken.mockReset();
  getAuthorizationToken.mockImplementation((session) => Promise.resolve(session.accessToken));
});

// Arbitrary for a non-null Session, varying only the accessToken (the field
// that matters for the Authorization header); other fields are along for
// the ride and unused by the client.
const sessionArbitrary = fc
  .record({
    username: fc.string({ maxLength: 20 }),
    accessToken: fc.string(),
    expiresAt: fc.integer(),
  });

// Every Place_Category value the app supports.
const placeCategoryArbitrary = fc.constantFrom(...PLACE_CATEGORIES);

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
        json: () => Promise.resolve({ placesVisited: [{ Id: '06' }, { Id: '32' }] }),
      });
    });
    global.fetch = fetchSpy;

    await expect(
      listPublicVisitedPlaces('owner/name with spaces', 'us-state')
    ).resolves.toEqual(['06', '32']);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [attributesUrl, attributesInit] = fetchSpy.mock.calls[0];
    expect(attributesUrl).toContain('/user-attribute-public?');
    expect(attributesUrl).toContain(
      `username=${encodeURIComponent('owner/name with spaces')}`
    );
    expect(attributesInit.headers).not.toHaveProperty('Authorization');

    const [visitsUrl, visitsInit] = fetchSpy.mock.calls[1];
    expect(visitsUrl).toContain('/visit-public?');
    expect(visitsUrl).toContain('placeType=us-state');
    expect(visitsUrl).toContain('sub=sub-123');
    expect(visitsInit.headers).not.toHaveProperty('Authorization');
  });

  it('listPublicVisitedPlaces rejects when the username lookup has no UserId', async () => {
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

    await expect(saveVisitedPlace(null, 'us-state', '06', true)).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Feature: state-visit-tracker, Property 15: Every Visit_Record_API request carries the session's access token as the Authorization header
  it('listVisitedPlaces always sends Authorization: <session.accessToken>, for any placeCategory', async () => {
    await fc.assert(
      fc.asyncProperty(sessionArbitrary, placeCategoryArbitrary, async (session, placeCategory) => {
        const fetchSpy = jest.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ placesVisited: [] }),
        });
        global.fetch = fetchSpy;

        await listVisitedPlaces(session, placeCategory);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(url).toContain(`placeType=${placeCategory}`);
        expect(init.headers.Authorization).toBe(session.accessToken);
      }),
      { numRuns: 100 }
    );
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

  it('sends the refreshed token for a session whose token is expiring', async () => {
    const session = { username: 'alice', accessToken: 'expiring-token', expiresAt: Date.now() };
    getAuthorizationToken.mockResolvedValueOnce('refreshed-token');
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ placesVisited: [] }),
    });

    await listVisitedPlaces(session, 'us-state');

    expect(getAuthorizationToken).toHaveBeenCalledWith(session);
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('refreshed-token');
  });

  it('rejects with AUTH_ERROR without fetching when the session cannot be refreshed', async () => {
    const session = { username: 'alice', accessToken: 'expired-token', expiresAt: 1 };
    getAuthorizationToken.mockRejectedValueOnce({ kind: 'AUTH_ERROR' });
    global.fetch = jest.fn();

    await expect(saveVisitedPlace(session, 'us-state', '06', true)).rejects.toEqual({
      kind: 'AUTH_ERROR',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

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
        json: () => Promise.resolve({ username: 'alice', placeId: '06', visited: true }),
      });
      global.fetch = saveFetchSpy;
      await saveVisitedPlace(session, placeCategory, '06', true);
      const [saveUrl, saveInit] = saveFetchSpy.mock.calls[0];
      expect(saveUrl).toMatch(/\/visit$/);
      expect(saveUrl).not.toContain('?');
      expect(saveInit.method).toBe('POST');
      expect(saveInit.headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(saveInit.body)).toEqual({ placeId: '06', placeType: placeCategory, visited: true });
    }
  );

  describe('timeout, failure, and auth-error classification', () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };
    const operations = [
      () => listVisitedPlaces(session, 'us-state'),
      () => saveVisitedPlace(session, 'us-state', '06', true),
    ];

    afterEach(() => {
      delete global.fetch;
      jest.useRealTimers();
    });

    it.each([
      ['TIMEOUT', { name: 'AbortError' }],
      ['FAILURE', new Error('network error')],
    ])('classifies a %s rejection consistently for list and save operations', async (kind, rejection) => {
      if (kind === 'TIMEOUT') {
        jest.useFakeTimers();
      }

      for (const operation of operations) {
        global.fetch = jest.fn((_url, init) => {
          if (kind === 'TIMEOUT') {
            return new Promise((_resolve, reject) => {
              init.signal.addEventListener('abort', () => reject(rejection));
            });
          }
          return Promise.reject(rejection);
        });

        const expectation = expect(operation()).rejects.toEqual({ kind });
        if (kind === 'TIMEOUT') {
          await jest.advanceTimersByTimeAsync(10000);
        }
        await expectation;
      }
    });

    it.each([
      [401, 'AUTH_ERROR'],
      [403, 'AUTH_ERROR'],
      [500, 'FAILURE'],
    ])('classifies an HTTP %s response consistently for list and save operations', async (status, kind) => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status });

      for (const operation of operations) {
        await expect(operation()).rejects.toEqual({ kind });
      }
    });

    it('classifies malformed JSON consistently for list and save operations', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('bad json')),
      });

      for (const operation of operations) {
        await expect(operation()).rejects.toEqual({ kind: 'FAILURE' });
      }
    });
  });

  describe('Property 32: every request sent while a category is selected carries that category\'s placeType', () => {
    const session = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };

    // An arbitrary describing one operation: either a list call or a save
    // (mark/unmark) call. The placeCategory is not part of it.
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

    // An operation tagged with its own placeCategory: consecutive calls for
    // different categories must never leak onto one another's placeType.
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