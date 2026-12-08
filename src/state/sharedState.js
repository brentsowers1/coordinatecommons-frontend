// App-wide state, shared with make-shared-state-hook. Each hook works like
// useState and needs no provider. Every component that calls a hook
// re-renders when its value changes, even if it only uses the setter, so
// call a hook only where it is needed. Session start and end, which reset
// several of these together, are in session.js.
import React from 'react';
import { makeSharedStateHook } from 'make-shared-state-hook';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { loadGuestVisitedPlaceIds } from './guestVisitedPlacesStorage';

// null when signed out, otherwise { username, accessToken, expiresAt }.
export const useSession = makeSharedStateHook(React, null);

// The place category shown on the map.
export const useSelectedPlaceCategory = makeSharedStateHook(React, 'us-state');

// Visited places: { [placeCategory]: { [placeId]: true } }. This is the only
// copy of the viewer's visited places. It starts with the marks a signed-out
// visitor saved in this browser; a signed-in user's records are loaded into it
// by visitedPlaces.js.
export const useVisitedPlaceIdsByCategory = makeSharedStateHook(
  React,
  loadGuestVisitedPlaceIds()
);

// Loading of the signed-in user's visited places:
// { [placeCategory]: 'loading' | 'ready' | 'error' }. A missing category has
// not been requested in the current session.
export const useVisitedPlacesLoadStatus = makeSharedStateHook(React, {});

// Places with a save in flight, in the same shape as the visited places.
export const usePendingPlaceIds = makeSharedStateHook(React, emptyPlaceIdsByCategory());

// The place shown in the info panel (hovered, or last tapped on touch
// devices): null | placeId in the selected category.
export const useInfoPanelPlaceId = makeSharedStateHook(React, null);

// The place a signed-out visitor just marked or unmarked, shown briefly as
// "Saved locally": null | { placeCategory, placeId }. Every click stores a new
// object, so repeated clicks restart the display time.
export const useLocalSaveNotice = makeSharedStateHook(React, null);

// Result of moving a new account's pre-sign-up marks into it at its first
// login: null | { transferred, failed }.
export const useGuestTransferNotice = makeSharedStateHook(React, null);

// A failed save shown to the user: null | { kind: 'TIMEOUT' | 'FAILURE' |
// 'AUTH_ERROR' }.
export const useToastError = makeSharedStateHook(React, null);

// Why the session most recently ended: null | 'LOGOUT' | 'SESSION_ENDED'.
export const useSignOutReason = makeSharedStateHook(React, null);
