import { config } from '../config.js';

/**
 * @typedef {Object} PlaceBoundariesResponse
 * @property {'FeatureCollection'} type
 * @property {Array} features - one fill per place, `properties: { placeId }`.
 * @property {{ type: 'FeatureCollection', features: Array }} borders - border
 *   lines, `properties: { placeIds, parentBorder }`.
 * @property {{ minimumZoom: number, maximumZoom: number, coverage: Object }} metadata -
 *   the zoom range and area the response holds geometry for.
 */

/**
 * Requests the boundaries of `placeCategory` for a map viewport. The endpoint
 * is unauthenticated because shared public maps use it too. API Gateway
 * gzip-compresses the body and the browser decodes it.
 *
 * @param {string} placeCategory
 * @param {{west: number, south: number, east: number, north: number, zoom: number}} viewport
 * @param {AbortSignal} [signal]
 * @returns {Promise<PlaceBoundariesResponse>}
 */
export async function fetchPlaceBoundaries(placeCategory, viewport, signal) {
  const query = new URLSearchParams({
    west: String(viewport.west),
    south: String(viewport.south),
    east: String(viewport.east),
    north: String(viewport.north),
    zoom: String(viewport.zoom),
  });
  const response = await fetch(
    `${config.placeBoundariesApiUrl}/${encodeURIComponent(placeCategory)}?${query.toString()}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(`Place boundaries request failed with status ${response.status}.`);
  }

  const body = await response.json();
  if (
    body?.type !== 'FeatureCollection' ||
    !Array.isArray(body.features) ||
    !Array.isArray(body.borders?.features) ||
    !body.metadata?.coverage
  ) {
    throw new Error('Place boundaries response is invalid.');
  }
  return body;
}
