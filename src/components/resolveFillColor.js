import mapPresentation from '../data/mapPresentation.json';

// The Playwright suite reads this JSON contract too.
export const VISITED_FILL_COLOR = mapPresentation.visitedFillColor;

// Also used while visited status is still loading.
export const NOT_VISITED_FILL_COLOR = mapPresentation.notVisitedFillColor;

/**
 * @param {string} placeId
 * @param {Object.<string, boolean>} visitedPlaceIds - the visited IDs for the
 *   current place category only.
 * @returns {string} VISITED_FILL_COLOR if `placeId` is an own key of
 *   `visitedPlaceIds`, otherwise NOT_VISITED_FILL_COLOR.
 */
export function resolveFillColor(placeId, visitedPlaceIds) {
  const isVisited =
    visitedPlaceIds != null &&
    Object.prototype.hasOwnProperty.call(visitedPlaceIds, placeId);

  return isVisited ? VISITED_FILL_COLOR : NOT_VISITED_FILL_COLOR;
}
