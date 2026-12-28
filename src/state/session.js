// Starting and ending a signed-in session. Every session change goes through
// useSessionActions(), so login, restore after reload, logout and an expired
// session all reset the same state.
import React from 'react';
import {
  useGuestTransferNotice,
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSession,
  useSignOutReason,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from './sharedState';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { loadGuestVisitedPlaceIds } from './guestVisitedPlacesStorage';
import { clearSessionHint, storeSessionHint } from './sessionPersistence';

// Increases every time a session starts or ends. An API response that
// arrives after the session it was requested for has ended compares its
// starting value with the current one and is discarded.
let sessionGeneration = 0;

export function getSessionGeneration() {
  return sessionGeneration;
}

/**
 * @returns {{
 *   startSession: (session: { username: string, accessToken: string, expiresAt: number }) => void,
 *   endSession: (reason: 'LOGOUT' | 'SESSION_ENDED') => void,
 * }}
 *
 * `startSession` is used after a login or a restore on reload. The guest
 * marks in the store are dropped so they never mix with the account's
 * records, which load when a map or My Page needs them (see visitedPlaces.js).
 *
 * `endSession` ends the current session, if any, and shows the guest marks
 * saved in this browser again. The reason is LOGOUT for the Log out link and
 * SESSION_ENDED when the API no longer accepts the session.
 */
export function useSessionActions() {
  const [session, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setVisitedPlacesLoadStatus] = useVisitedPlacesLoadStatus();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setLocalSaveNotice] = useLocalSaveNotice();
  const [, setToastError] = useToastError();
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  const [, setSignOutReason] = useSignOutReason();
  const sessionRef = React.useRef(session);
  sessionRef.current = session;

  return React.useMemo(() => {
    function resetPlaceState(visitedPlaceIdsByCategory) {
      sessionGeneration += 1;
      setVisitedPlaceIdsByCategory(visitedPlaceIdsByCategory);
      setVisitedPlacesLoadStatus({});
      setPendingPlaceIds(emptyPlaceIdsByCategory());
      setLocalSaveNotice(null);
      setToastError(null);
    }

    return {
      startSession(newSession) {
        resetPlaceState(emptyPlaceIdsByCategory());
        storeSessionHint();
        setSignOutReason(null);
        setSession(newSession);
      },
      endSession(reason) {
        if (!sessionRef.current) {
          return;
        }
        // Cognito is not part of the startup chunk. Logout completes locally
        // even if its asynchronously loaded SDK cannot clear browser storage.
        import('../services/authenticationService')
          .then(({ signOutCurrentUser }) => signOutCurrentUser())
          .catch(() => {});
        clearSessionHint();
        resetPlaceState(loadGuestVisitedPlaceIds());
        setGuestTransferNotice(null);
        setSignOutReason(reason);
        setSession(null);
      },
    };
  }, [
    setGuestTransferNotice,
    setLocalSaveNotice,
    setPendingPlaceIds,
    setSession,
    setSignOutReason,
    setToastError,
    setVisitedPlaceIdsByCategory,
    setVisitedPlacesLoadStatus,
  ]);
}

const SessionActionsContext = React.createContext(null);

/**
 * Owns the shared-store subscriptions required to perform session transitions.
 * Consumers receive stable commands without subscribing to every store reset.
 */
export function SessionActionsProvider({ children }) {
  const actions = useSessionActions();
  return React.createElement(SessionActionsContext.Provider, { value: actions }, children);
}

export function useSessionActionCommand() {
  const actions = React.useContext(SessionActionsContext);
  if (!actions) {
    throw new Error('useSessionActionCommand must be used within SessionActionsProvider');
  }
  return actions;
}
