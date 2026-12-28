// Loading and toggling the viewer's visited places. The shared
// `useVisitedPlaceIdsByCategory` store is the only copy of this data; this
// module loads the signed-in user's records into it and applies clicks to it.
import React from 'react';
import { listVisitedPlaces, saveVisitedPlace } from '../services/visitRecordApiClient';
import {
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSession,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from './sharedState';
import { setGuestPlaceVisited } from './guestVisitedPlacesStorage';
import { getSessionGeneration, useSessionActionCommand } from './session';

/** @returns {{ [placeId: string]: true }} */
export function toPlaceIdSet(placeIds) {
  return Object.fromEntries(placeIds.map((placeId) => [placeId, true]));
}

/**
 * Returns `placeIdsByCategory` with one place added to or removed from one
 * category, leaving everything else unchanged. Returns the same object when
 * nothing changes.
 */
export function withPlace(placeIdsByCategory, placeCategory, placeId, included) {
  const placeIds = placeIdsByCategory[placeCategory] || {};
  if (Boolean(placeIds[placeId]) === included) {
    return placeIdsByCategory;
  }
  const nextPlaceIds = { ...placeIds };
  if (included) {
    nextPlaceIds[placeId] = true;
  } else {
    delete nextPlaceIds[placeId];
  }
  return { ...placeIdsByCategory, [placeCategory]: nextPlaceIds };
}

/**
 * Loads a collection of categories into the shared store once per session.
 * One hook owns the category loop, so category-driven pages do not need one
 * hook call and one status variable for every category they display.
 */
export function useVisitedPlacesLoaders(placeCategories, enabled = true) {
  const [session] = useSession();
  const [loadStatusByCategory, setLoadStatusByCategory] = useVisitedPlacesLoadStatus();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const { endSession } = useSessionActionCommand();
  const categoriesKey = placeCategories.join('|');
  const categories = React.useMemo(() => categoriesKey.split('|'), [categoriesKey]);
  const shouldLoad = Boolean(session) && enabled;

  const load = React.useCallback(
    (placeCategory) => {
      const generation = getSessionGeneration();
      setLoadStatusByCategory((previous) => ({ ...previous, [placeCategory]: 'loading' }));
      listVisitedPlaces(session, placeCategory).then(
        (placeIds) => {
          if (getSessionGeneration() !== generation) {
            return;
          }
          let pendingForCategory = {};
          setPendingPlaceIds((previous) => {
            pendingForCategory = previous[placeCategory] || {};
            return previous;
          });
          setVisitedPlaceIdsByCategory((previous) => {
            const loaded = toPlaceIdSet(placeIds);
            Object.keys(pendingForCategory).forEach((placeId) => {
              if (previous[placeCategory]?.[placeId]) {
                loaded[placeId] = true;
              } else {
                delete loaded[placeId];
              }
            });
            return { ...previous, [placeCategory]: loaded };
          });
          setLoadStatusByCategory((previous) => ({ ...previous, [placeCategory]: 'ready' }));
        },
        (error) => {
          if (getSessionGeneration() !== generation) {
            return;
          }
          if (error && error.kind === 'AUTH_ERROR') {
            endSession('SESSION_ENDED');
            return;
          }
          setLoadStatusByCategory((previous) => ({ ...previous, [placeCategory]: 'error' }));
        }
      );
    },
    [
      endSession,
      session,
      setLoadStatusByCategory,
      setPendingPlaceIds,
      setVisitedPlaceIdsByCategory,
    ]
  );

  React.useEffect(() => {
    if (!shouldLoad) {
      return;
    }
    categories.forEach((placeCategory) => {
      let claimed = false;
      setLoadStatusByCategory((previous) => {
        if (previous[placeCategory] !== undefined) {
          return previous;
        }
        claimed = true;
        return { ...previous, [placeCategory]: 'loading' };
      });
      if (claimed) {
        load(placeCategory);
      }
    });
  }, [categories, load, setLoadStatusByCategory, shouldLoad]);

  const retry = React.useCallback(
    (placeCategory) => {
      if (shouldLoad && categories.includes(placeCategory)) {
        load(placeCategory);
      }
    },
    [categories, load, shouldLoad]
  );

  const statusByCategory = Object.fromEntries(
    categories.map((placeCategory) => [
      placeCategory,
      shouldLoad ? loadStatusByCategory[placeCategory] || 'loading' : 'ready',
    ])
  );
  return { statusByCategory, retry };
}

/** Loads one category; kept as the concise map-facing API. */
export function useVisitedPlacesLoader(placeCategory, enabled = true) {
  const { statusByCategory, retry } = useVisitedPlacesLoaders([placeCategory], enabled);
  return {
    status: statusByCategory[placeCategory],
    retry: () => retry(placeCategory),
  };
}

/**
 * Returns the map click handler that marks a place in `placeCategory` as
 * visited, or unmarks it.
 *
 * The change shows immediately. For a signed-in user it is then saved, and
 * reverted with a toast error if the save fails. Clicks on a place whose save
 * is still in flight are ignored. Each save changes only its own place, so
 * saves that finish in any order leave every other place as it is.
 *
 * A signed-out visitor's change is stored in this browser instead, and the
 * info panel briefly shows "Saved locally".
 *
 * @param {string} placeCategory
 * @returns {(placeId: string) => Promise<void>} settles when the save has
 *   finished.
 */
export function usePlaceVisitToggle(placeCategory) {
  const [session] = useSession();
  const [visitedPlaceIdsByCategory, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [pendingPlaceIds, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setToastError] = useToastError();
  const [, setLocalSaveNotice] = useLocalSaveNotice();
  const { endSession } = useSessionActionCommand();
  const visitedForCategory = visitedPlaceIdsByCategory[placeCategory];
  const pendingForCategory = pendingPlaceIds[placeCategory];

  return React.useCallback(
    (placeId) => {
      if (pendingForCategory?.[placeId]) {
        return Promise.resolve();
      }
      const wasVisited = Boolean(visitedForCategory?.[placeId]);
      const visited = !wasVisited;
      setVisitedPlaceIdsByCategory((previous) =>
        withPlace(previous, placeCategory, placeId, visited)
      );

      if (!session) {
        const stored = setGuestPlaceVisited(placeCategory, placeId, visited);
        setLocalSaveNotice(stored ? { placeCategory, placeId } : null);
        return Promise.resolve();
      }

      const generation = getSessionGeneration();
      setPendingPlaceIds((previous) => withPlace(previous, placeCategory, placeId, true));
      return saveVisitedPlace(session, placeCategory, placeId, visited).then(
        () => {
          if (getSessionGeneration() === generation) {
            setPendingPlaceIds((previous) => withPlace(previous, placeCategory, placeId, false));
          }
        },
        (error) => {
          // After the session ends the store belongs to the guest, so it is
          // left alone.
          if (getSessionGeneration() !== generation) {
            return;
          }
          const kind = (error && error.kind) || 'FAILURE';
          if (kind === 'AUTH_ERROR') {
            endSession('SESSION_ENDED');
          } else {
            setVisitedPlaceIdsByCategory((previous) =>
              withPlace(previous, placeCategory, placeId, wasVisited)
            );
            setPendingPlaceIds((previous) => withPlace(previous, placeCategory, placeId, false));
          }
          setToastError({ kind });
        }
      );
    },
    [
      endSession,
      pendingForCategory,
      placeCategory,
      session,
      setLocalSaveNotice,
      setPendingPlaceIds,
      setToastError,
      setVisitedPlaceIdsByCategory,
      visitedForCategory,
    ]
  );
}
