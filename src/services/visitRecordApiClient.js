// Client for the visit record API.
//
// Signed-in calls do nothing when `session` is null, and otherwise send the
// session's ID token (refreshed first if it is about to expire) as
// `Authorization`. Public calls send no token. Every request rejects with:
//   - `{ kind: 'AUTH_ERROR' }` for a 401 or 403 response, or a session that
//     can no longer be refreshed;
//   - `{ kind: 'TIMEOUT' }` after 10 seconds without a response;
//   - `{ kind: 'FAILURE' }` for any other error response, network error or
//     unreadable JSON.

import { config } from '../config.js';

const REQUEST_TIMEOUT_MS = 10000;

function buildVisitUrl() {
  return `${config.visitRecordApiBaseUrl}/visit`;
}

// Listing needs `placeType` in the query. Saving sends it in the body.
function buildVisitListUrl(placeCategory) {
  return `${buildVisitUrl()}?placeType=${encodeURIComponent(placeCategory)}`;
}

function buildUserAttributesUrl() {
  return `${config.visitRecordApiBaseUrl}/user-attribute`;
}

function buildPublicUserAttributesUrl(username) {
  return `${config.visitRecordApiBaseUrl}/user-attribute-public?username=${encodeURIComponent(
    username
  )}`;
}

function buildPublicVisitListUrl(placeCategory, userId) {
  return `${config.visitRecordApiBaseUrl}/visit-public?placeType=${encodeURIComponent(
    placeCategory
  )}&sub=${encodeURIComponent(userId)}`;
}

/**
 * @param {object} init - fetch options without `signal`.
 * @param {string} url
 * @param {string} [authorizationToken] - sent as `Authorization` when set.
 * @returns {Promise<any>} the parsed JSON response body.
 */
async function performRequest(init, url, authorizationToken) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers = { ...(init && init.headers) };
  if (authorizationToken !== undefined) {
    headers.Authorization = authorizationToken;
  }

  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw { kind: 'TIMEOUT' };
    }
    throw { kind: 'FAILURE' };
  } finally {
    clearTimeout(timeoutId);
  }

  if (response.status === 401 || response.status === 403) {
    throw { kind: 'AUTH_ERROR' };
  }
  if (!response.ok) {
    throw { kind: 'FAILURE' };
  }
  try {
    return await response.json();
  } catch {
    throw { kind: 'FAILURE' };
  }
}

async function performAuthenticatedRequest(init, url, session) {
  // Guest map use never needs Cognito. Load it only for a signed-in API call.
  const { getAuthorizationToken } = await import('./authenticationService');
  return performRequest(init, url, await getAuthorizationToken(session));
}

function postJson(body) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function placeIdsFromVisitList(body) {
  return ((body && body.placesVisited) || []).map((entry) => entry.Id);
}

/**
 * Lists the signed-in user's visited place IDs in a category.
 *
 * @param {object|null} session
 * @param {string} placeCategory
 * @returns {Promise<string[]>} e.g. `['04', '06']`; `[]` when signed out.
 */
export async function listVisitedPlaces(session, placeCategory) {
  if (!session) {
    return [];
  }
  const body = await performAuthenticatedRequest(
    { method: 'GET' },
    buildVisitListUrl(placeCategory),
    session
  );
  return placeIdsFromVisitList(body);
}

/**
 * Lists another user's shared visited place IDs. Visits are stored by Cognito
 * user ID, so the username is first looked up through
 * `/user-attribute-public`. Works for signed-out viewers too.
 *
 * @param {string|null} username
 * @param {string} placeCategory
 * @returns {Promise<string[]>}
 */
export async function listPublicVisitedPlaces(username, placeCategory) {
  if (!username) {
    return [];
  }
  const userAttributes = await performRequest(
    { method: 'GET' },
    buildPublicUserAttributesUrl(username)
  );
  const userId = userAttributes && userAttributes.UserId;
  if (!userId) {
    throw { kind: 'FAILURE' };
  }
  const body = await performRequest(
    { method: 'GET' },
    buildPublicVisitListUrl(placeCategory, userId)
  );
  return placeIdsFromVisitList(body);
}

/**
 * Marks one place as visited or not visited for the signed-in user.
 *
 * @param {object|null} session
 * @param {string} placeCategory
 * @param {string} placeId
 * @param {boolean} visited
 */
export async function saveVisitedPlace(session, placeCategory, placeId, visited) {
  if (!session) {
    return;
  }
  return performAuthenticatedRequest(
    postJson({ placeId, placeType: placeCategory, visited }),
    buildVisitUrl(),
    session
  );
}

/**
 * Creates or updates the signed-in user's row in the UserAttributes table.
 * The backend takes the user from the token and stores only the attributes
 * it allows (`AllowPublicAccess`, `LastLogin`). Shared links need this row to
 * look up the username (see `listPublicVisitedPlaces`).
 *
 * @param {object|null} session
 * @param {{ AllowPublicAccess?: boolean, LastLogin?: string }} attributes
 */
export async function saveUserAttributes(session, attributes) {
  if (!session) {
    return;
  }
  return performAuthenticatedRequest(postJson(attributes), buildUserAttributesUrl(), session);
}
