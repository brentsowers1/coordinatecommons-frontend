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
