// Content for the place info panel. Hover, click and device handling live in
// PlaceInfoPanel; this only looks up the targeted place.

/**
 * @typedef {import('../data/placeBoundaries').PlaceBoundary} Region
 *
 * @typedef {{ placeId: null }} InfoPanelPlaceholderContent
 * @typedef {{ placeId: string, name: string, visited: boolean }} InfoPanelTargetedContent
 */

/**
 * Returns the targeted place's name and visited flag, or the placeholder
 * `{ placeId: null }` when nothing is targeted or the ID is not among the
 * loaded places (for example a stale ID after the places reload).
 *
 * @param {string | null} infoPanelPlaceId - the targeted place, or `null`.
 * @param {Object.<string, Region>} placeBoundariesById
 * @param {Object.<string, boolean>} visitedPlaceIds
 * @returns {InfoPanelPlaceholderContent | InfoPanelTargetedContent}
 */
export function computeInfoPanelContent(infoPanelPlaceId, placeBoundariesById, visitedPlaceIds) {
  if (infoPanelPlaceId == null) {
    return { placeId: null };
  }

  const region =
    placeBoundariesById != null
      ? Object.prototype.hasOwnProperty.call(placeBoundariesById, infoPanelPlaceId)
        ? placeBoundariesById[infoPanelPlaceId]
        : undefined
      : undefined;

  if (region == null) {
    return { placeId: null };
  }

  const visited =
    visitedPlaceIds != null &&
    Object.prototype.hasOwnProperty.call(visitedPlaceIds, infoPanelPlaceId);

  return {
    placeId: infoPanelPlaceId,
    name: region.name,
    visited,
  };
}
