// Moves the places a visitor marked before signing up into their new account.
//
// The marks live in this browser's local storage (see
// state/guestVisitedPlacesStorage.js). They are transferred only for the
// account that was just created from this browser: sign-up confirmation
// remembers its username, and the transfer runs only when that same username
// logs in. Logging in to any other account never touches the marks.
//
// The Visit_Record_API has no bulk endpoint, so each place is saved with its own
// request. The SaveVisit lambda reads, changes and rewrites one document per
// user and place category with no locking, so two saves for the same category
// running at once could overwrite each other. Saves within a category are
// therefore sent one after another; separate categories use separate documents
// and run side by side.
//
// A mark is removed from local storage once its save succeeds. When every mark
// has been saved, local storage is cleared completely. If a save fails, that
// category stops, its remaining marks stay in local storage and the account
// stays pending, so the next login retries them.

import { PLACE_CATEGORIES } from '../data/placeCategories';
import { saveVisitedPlace } from './visitRecordApiClient';
import {
  clearGuestVisitedPlaces,
  getPendingGuestTransferUsername,
  loadGuestVisitedPlaceIds,
  setGuestPlaceVisited,
} from '../state/guestVisitedPlacesStorage';

function normalizeUsername(username) {
  return typeof username === 'string' ? username.trim().toLowerCase() : '';
}

/**
 * @param {string} username - the account that is logging in.
 * @returns {boolean} `true` if that account was just created from this browser
 *   and has not yet received the marks.
 */
export function hasPendingGuestTransferFor(username) {
  const pendingUsername = getPendingGuestTransferUsername();
  return (
    pendingUsername != null &&
    normalizeUsername(pendingUsername) !== '' &&
    normalizeUsername(pendingUsername) === normalizeUsername(username)
  );
}

/**
 * Removes the marks made while signed out when someone logs in, unless a
 * sign-up is still waiting to hand them to its new account. While a sign-up is
 * pending the marks are kept, even for a login to some other account, so they
 * are not lost before the new account's first login.
 *
 * Call this only for a login that is not that pending account's own (that login
 * uses `transferGuestMarksToAccount` instead).
 */
export function discardGuestMarksUnlessSignUpPending() {
  if (getPendingGuestTransferUsername() == null) {
    clearGuestVisitedPlaces();
  }
}

/**
 * Saves the stored marks to the logged-in account and removes them from local
 * storage. Never throws.
 *
 * @param {{ username: string, accessToken: string }} session
 * @param {(session: object, placeCategory: string, placeId: string, visited: boolean) => Promise<any>} [saveVisited]
 *   defaults to the real API client; override in tests.
 * @returns {Promise<{ transferred: number, failed: number }>} how many marks
 *   were saved and how many are still in local storage.
 */
export async function transferGuestMarksToAccount(session, saveVisited = saveVisitedPlace) {
  if (!hasPendingGuestTransferFor(session && session.username)) {
    return { transferred: 0, failed: 0 };
  }

  const marks = loadGuestVisitedPlaceIds();
  let transferred = 0;
  let failed = 0;

  await Promise.all(
    PLACE_CATEGORIES.map(async (placeCategory) => {
      const placeIds = Object.keys(marks[placeCategory]);
      for (let index = 0; index < placeIds.length; index += 1) {
        try {
          // Deliberately one at a time within a category: see the module comment.
          await saveVisited(session, placeCategory, placeIds[index], true);
        } catch {
          failed += placeIds.length - index;
          return;
        }
        setGuestPlaceVisited(placeCategory, placeIds[index], false);
        transferred += 1;
      }
    })
  );

  if (failed === 0) {
    clearGuestVisitedPlaces();
  }
  return { transferred, failed };
}
