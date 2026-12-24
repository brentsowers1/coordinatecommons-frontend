// Which places are on screen. A place counts as on screen when the bounding
// box of any of its polygons overlaps the map's visible bounds. The
// place-boundaries API splits each fill at tile edges, so the polygons are
// small pieces and their boxes fit them closely, also for places that cross
// the antimeridian.
import { longitudeSegments } from '../state/useViewportPlaceBoundaries';

/**
 * The bounding box of every polygon of every fill, by place ID.
 *
 * @param {Array<{ properties: { placeId: string }, geometry: { type: 'MultiPolygon', coordinates: Array } }>} features
 * @returns {Map<string, Array<{ west: number, south: number, east: number, north: number }>>}
 */
export function placeBoxesFromFeatures(features) {
  const boxesByPlaceId = new Map();
  for (const { properties, geometry } of features) {
    const boxes = geometry.coordinates.map(([outerRing]) => {
      const box = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity };
      for (const [longitude, latitude] of outerRing) {
        box.west = Math.min(box.west, longitude);
        box.east = Math.max(box.east, longitude);
        box.south = Math.min(box.south, latitude);
        box.north = Math.max(box.north, latitude);
      }
      return box;
    });
    boxesByPlaceId.set(properties.placeId, boxes);
  }
  return boxesByPlaceId;
}

/**
 * The IDs of the places with a box overlapping the viewport. Boxes that only
 * touch the viewport's edge do not count.
 *
 * @param {Map<string, Array<{ west: number, south: number, east: number, north: number }>>} boxesByPlaceId
 * @param {{ west: number, south: number, east: number, north: number }} viewport
 * @returns {Set<string>}
 */
export function placeIdsInViewport(boxesByPlaceId, viewport) {
  const segments = longitudeSegments(viewport.west, viewport.east);
  const overlaps = (box) =>
    box.south < viewport.north &&
    box.north > viewport.south &&
    segments.some((segment) => box.west < segment.east && box.east > segment.west);
  const placeIds = new Set();
  for (const [placeId, boxes] of boxesByPlaceId) {
    if (boxes.some(overlaps)) {
      placeIds.add(placeId);
    }
  }
  return placeIds;
}
