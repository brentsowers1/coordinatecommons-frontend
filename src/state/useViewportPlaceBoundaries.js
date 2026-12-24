// Loads the boundaries of the selected place category for the map's current
// viewport from the place-boundaries API. Every category loads this way.
import React from 'react';
import { getPlaceCategory } from '../data/placeCategories';
import { fetchPlaceBoundaries } from '../services/placeBoundariesApiClient';

const REQUEST_DEBOUNCE_MS = 200;

// The backend's boundary tiers end at zoom 18 for every category. Closer map
// zooms show the zoom 18 geometry.
export const MAXIMUM_BOUNDARY_ZOOM = 18;

// Web Mercator's latitude limit, which the API enforces.
const MAXIMUM_LATITUDE = 85.0511287798066;

// The latest response per category, kept for the whole page session so
// switching category or page back does not refetch an area already loaded.
const responsesByCategory = new Map();

/** Forgets every cached response. Tests use this to start from an empty cache. */
export function clearPlaceBoundariesCache() {
  responsesByCategory.clear();
}

/**
 * A longitude range as one or two segments within -180..180. A range whose
 * east is west of its west crosses the antimeridian.
 */
export function longitudeSegments(west, east) {
  return east >= west ? [{ west, east }] : [{ west, east: 180 }, { west: -180, east }];
}

/**
 * Whether the viewport's bounds lie inside a response's `coverage`. A
 * viewport whose east is west of its west crosses the antimeridian.
 */
export function coverageContainsViewport(coverage, viewport) {
  if (!coverage || viewport.south < coverage.south || viewport.north > coverage.north) {
    return false;
  }
  const coveredSegments = coverage.longitudeSegments || [];
  return longitudeSegments(viewport.west, viewport.east).every((visibleSegment) =>
    coveredSegments.some(
      (coveredSegment) =>
        visibleSegment.west >= coveredSegment.west && visibleSegment.east <= coveredSegment.east
    )
  );
}

/**
 * Whether a response can be shown for the viewport: the zoom is in the
 * response's zoom range and the bounds are inside its coverage.
 */
export function responseCoversViewport(response, viewport) {
  const { minimumZoom, maximumZoom, coverage } = response.metadata;
  return (
    viewport.zoom >= minimumZoom &&
    viewport.zoom <= maximumZoom &&
    coverageContainsViewport(coverage, viewport)
  );
}

/**
 * The map's visible bounds and zoom, in the ranges the API accepts, or `null`
 * while the map has no bounds yet.
 */
export function viewportFromMap(map) {
  const bounds = map.getBounds();
  const zoom = Math.min(Math.floor(map.getZoom()), MAXIMUM_BOUNDARY_ZOOM);
  const northEast = bounds?.getNorthEast();
  const southWest = bounds?.getSouthWest();
  if (!northEast || !southWest || !Number.isInteger(zoom)) {
    return null;
  }
  const clampLatitude = (latitude) =>
    Math.max(-MAXIMUM_LATITUDE, Math.min(MAXIMUM_LATITUDE, latitude));
  const viewport = {
    west: southWest.lng(),
    south: clampLatitude(southWest.lat()),
    east: northEast.lng(),
    north: clampLatitude(northEast.lat()),
    zoom,
  };
  return Object.values(viewport).every(Number.isFinite) ? viewport : null;
}

const IDLE = { status: 'idle', featureCollection: null };

/**
 * Loads `placeCategory`'s boundaries for the map's viewport. Map idle events
 * are debounced, a new request aborts the one it supersedes, and responses
 * that arrive after the viewport or category moved on are ignored. A cached
 * response is reused while it covers the viewport (see
 * `responseCoversViewport`).
 *
 * While a new area loads, or after it fails, the category's previous
 * boundaries stay on the map.
 *
 * @param {google.maps.Map | null} map
 * @param {string} placeCategory
 * @returns {{
 *   status: 'idle' | 'below-zoom' | 'loading' | 'ready' | 'error',
 *   featureCollection: import('../services/placeBoundariesApiClient').PlaceBoundariesResponse | null,
 *   retry: () => void,
 * }}
 */
export function useViewportPlaceBoundaries(map, placeCategory) {
  const { minimumZoom } = getPlaceCategory(placeCategory);
  // Tagged with its category, so a result is never shown for another one.
  const [result, setResult] = React.useState({ placeCategory, ...IDLE });
  const [attempt, setAttempt] = React.useState(0);
  const retry = React.useCallback(() => setAttempt((previous) => previous + 1), []);

  React.useEffect(() => {
    if (!map) {
      return undefined;
    }
    let timeoutId = null;
    // The request whose response is still wanted, if any.
    let activeRequest = null;

    const show = (status, featureCollection) =>
      setResult((previous) => {
        const next = {
          placeCategory,
          status,
          featureCollection:
            featureCollection !== undefined
              ? featureCollection
              : previous.placeCategory === placeCategory
                ? previous.featureCollection
                : null,
        };
        const unchanged =
          previous.placeCategory === next.placeCategory &&
          previous.status === next.status &&
          previous.featureCollection === next.featureCollection;
        return unchanged ? previous : next;
      });

    const showCached = (viewport) => {
      const cached = responsesByCategory.get(placeCategory);
      if (cached && responseCoversViewport(cached, viewport)) {
        show('ready', cached);
        return true;
      }
      return false;
    };

    const load = async () => {
      timeoutId = null;
      const viewport = viewportFromMap(map);
      if (!viewport) {
        return;
      }
      if (viewport.zoom < minimumZoom) {
        show('below-zoom', null);
        return;
      }
      if (showCached(viewport)) {
        return;
      }

      const request = new AbortController();
      activeRequest = request;
      show('loading');
      try {
        const response = await fetchPlaceBoundaries(placeCategory, viewport, request.signal);
        if (activeRequest === request) {
          activeRequest = null;
          responsesByCategory.set(placeCategory, response);
          show('ready', response);
        }
      } catch {
        if (activeRequest === request) {
          activeRequest = null;
          show('error');
        }
      }
    };

    const cancelPending = () => {
      clearTimeout(timeoutId);
      activeRequest?.abort();
      activeRequest = null;
    };

    const scheduleLoad = () => {
      cancelPending();
      timeoutId = setTimeout(load, REQUEST_DEBOUNCE_MS);
    };

    // A cached area shows at once when the category or page changes; only
    // requests wait for the map to settle.
    const initialViewport = viewportFromMap(map);
    if (initialViewport && initialViewport.zoom >= minimumZoom) {
      showCached(initialViewport);
    }
    const idleListener = map.addListener('idle', scheduleLoad);
    scheduleLoad();
    return () => {
      idleListener.remove();
      cancelPending();
    };
  }, [map, placeCategory, minimumZoom, attempt]);

  const { status, featureCollection } = result.placeCategory === placeCategory ? result : IDLE;
  return { status, featureCollection, retry };
}
