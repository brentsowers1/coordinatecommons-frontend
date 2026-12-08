// Polygon fill colors for the map. e2e/mapHelpers.js duplicates these values
// and must be kept in sync.

export const VISITED_FILL_COLOR = '#2e7d32';

// Also used while visited status is still loading.
export const NOT_VISITED_FILL_COLOR = '#9e9e9e';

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
