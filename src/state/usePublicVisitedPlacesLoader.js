import React from 'react';
import { listPublicVisitedPlaces } from '../services/visitRecordApiClient';
import { toPlaceIdSet } from './visitedPlaces';

/**
 * Loads another user's shared visited places. They are kept in this hook's
 * own state, apart from the viewer's store, so viewing a shared link can never
 * change the viewer's own places.
 *
 * @param {string|null} username - the owner of the shared places; null loads
 *   nothing.
 * @param {string} placeCategory
 * @returns {{
 *   status: 'loading'|'ready'|'error',
 *   visitedPlaceIds: { [placeId: string]: true },
 *   retry: () => void,
 * }}
 */
export function usePublicVisitedPlacesLoader(username, placeCategory) {
  const [state, setState] = React.useState(() => ({
    status: username ? 'loading' : 'ready',
    visitedPlaceIds: {},
  }));
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!username) {
      setState({ status: 'ready', visitedPlaceIds: {} });
      return undefined;
    }

    let cancelled = false;
    setState({ status: 'loading', visitedPlaceIds: {} });

    listPublicVisitedPlaces(username, placeCategory)
      .then((placeIds) => {
        if (!cancelled) {
          setState({ status: 'ready', visitedPlaceIds: toPlaceIdSet(placeIds) });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: 'error', visitedPlaceIds: {} });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [username, placeCategory, attempt]);

  const retry = React.useCallback(() => {
    setAttempt((previous) => previous + 1);
  }, []);

  return { ...state, retry };
}
