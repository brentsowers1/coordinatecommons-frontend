/**
 * Splits places into visited and not-visited lists for PlaceVisitStatusLists.
 * A place is visited when its `placeId` is an own key of `visitedPlaceIds`.
 * Each list is sorted by name.
 *
 * @param {Array<{ placeId: string, name: string }>} placeBoundaries
 * @param {Object.<string, boolean>} visitedPlaceIds
 * @returns {{ visited: Array<{ placeId: string, name: string }>, notVisited: Array<{ placeId: string, name: string }> }}
 */
function partitionPlaceBoundaries(placeBoundaries, visitedPlaceIds, sortResults) {
  const visited = [];
  const notVisited = [];

  for (const placeBoundary of placeBoundaries) {
    const isVisited =
      visitedPlaceIds != null &&
      Object.prototype.hasOwnProperty.call(visitedPlaceIds, placeBoundary.placeId);

    if (isVisited) {
      visited.push(placeBoundary);
    } else {
      notVisited.push(placeBoundary);
    }
  }

  if (sortResults) {
    visited.sort((a, b) => a.name.localeCompare(b.name));
    notVisited.sort((a, b) => a.name.localeCompare(b.name));
  }

  return { visited, notVisited };
}

export function partitionPlaceBoundariesByVisited(placeBoundaries, visitedPlaceIds) {
  return partitionPlaceBoundaries(placeBoundaries, visitedPlaceIds, true);
}

export function partitionSortedPlaceBoundariesByVisited(placeBoundaries, visitedPlaceIds) {
  return partitionPlaceBoundaries(placeBoundaries, visitedPlaceIds, false);
}
