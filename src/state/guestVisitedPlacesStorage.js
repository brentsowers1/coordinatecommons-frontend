// Browser-local storage for the places a signed-out visitor has marked as
// visited, so the marks are still there when they return to the site.
//
// These marks are only ever stored in this browser. They are never sent to the
// Visit_Record_API and are never merged into a signed-in user's records (see
// LoginPage.jsx, which discards them from the shared store at login).
//
// Each click is stored as a single change (one place added or removed) instead
// of writing the whole shared store. The shared store can briefly hold a
// signed-in user's records after a session ends, and those must not end up in
// local storage as if the guest had marked them.
//
// Storage can be unavailable (blocked cookies, private browsing) or full. Every
// function here treats that as "nothing stored" rather than throwing, and
// `setGuestPlaceVisited` reports whether the change was really stored so the
// caller does not claim a save that did not happen.

import { PLACE_CATEGORIES } from '../routing/routes';

export const GUEST_VISITED_PLACES_STORAGE_KEY = 'coordinatecommons.guestVisitedPlaces.v1';

/** @returns {{ [placeCategory: string]: { [placeId: string]: true } }} */
export function emptyVisitedPlaceIds() {
  return Object.fromEntries(PLACE_CATEGORIES.map((placeCategory) => [placeCategory, {}]));
}

function getStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage || null : null;
  } catch {
    // Some browsers throw when storage access is blocked.
    return null;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads the stored marks, ignoring anything that is not in the expected shape.
 *
 * @returns {{ [placeCategory: string]: { [placeId: string]: true } }}
 */
export function loadGuestVisitedPlaceIds() {
  const visitedPlaceIds = emptyVisitedPlaceIds();
  const storage = getStorage();
  if (!storage) {
    return visitedPlaceIds;
  }

  try {
    const stored = JSON.parse(storage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY));
    if (!isPlainObject(stored)) {
      return visitedPlaceIds;
    }
    PLACE_CATEGORIES.forEach((placeCategory) => {
      if (!isPlainObject(stored[placeCategory])) {
        return;
      }
      Object.keys(stored[placeCategory]).forEach((placeId) => {
        if (stored[placeCategory][placeId] === true) {
          visitedPlaceIds[placeCategory][placeId] = true;
        }
      });
    });
  } catch {
    // Unreadable or corrupt data is treated as no marks.
  }
  return visitedPlaceIds;
}

// The marks are moved to an account only when the visitor signs up for it. Once
// a sign-up is confirmed, the new account's username is remembered here until
// that account first logs in and the marks are transferred. It is stored beside
// the marks (not in memory) so it survives a page reload or a later visit.
export const GUEST_TRANSFER_USERNAME_STORAGE_KEY = 'coordinatecommons.guestTransferUsername.v1';

/**
 * Remembers which newly created account should receive the marks at its next
 * login. Replaces any username remembered earlier.
 *
 * @param {string} username
 * @returns {boolean} `true` if it was stored.
 */
export function setPendingGuestTransferUsername(username) {
  const storage = getStorage();
  if (!storage || typeof username !== 'string' || username.trim() === '') {
    return false;
  }
  try {
    storage.setItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY, username.trim());
    return true;
  } catch {
    return false;
  }
}

/** @returns {string | null} the account waiting to receive the marks, if any. */
export function getPendingGuestTransferUsername() {
  const storage = getStorage();
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Removes every mark and the pending-transfer username from local storage. */
export function clearGuestVisitedPlaces() {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(GUEST_VISITED_PLACES_STORAGE_KEY);
    storage.removeItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY);
  } catch {
    // Nothing more can be done if storage refuses the removal.
  }
}

/**
 * Stores one place as visited or not visited, leaving every other stored mark
 * unchanged.
 *
 * @param {string} placeCategory
 * @param {string} placeId
 * @param {boolean} visited
 * @returns {boolean} `true` if the change was stored.
 */
export function setGuestPlaceVisited(placeCategory, placeId, visited) {
  const storage = getStorage();
  if (!storage || !PLACE_CATEGORIES.includes(placeCategory)) {
    return false;
  }

  try {
    const visitedPlaceIds = loadGuestVisitedPlaceIds();
    if (visited) {
      visitedPlaceIds[placeCategory][placeId] = true;
    } else {
      delete visitedPlaceIds[placeCategory][placeId];
    }
    storage.setItem(GUEST_VISITED_PLACES_STORAGE_KEY, JSON.stringify(visitedPlaceIds));
    return true;
  } catch {
    return false;
  }
}
