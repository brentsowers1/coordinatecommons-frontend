// Loads a category's static boundary GeoJSON from public/data/. The files are
// fetched at runtime instead of being bundled, so they stay out of the initial
// page load. Counties are not loaded here; see useViewportCountyBoundaries.
//
// Each file is a FeatureCollection whose features have Polygon or MultiPolygon
// geometry and `properties: { stateId, name }`, where `stateId` is the place ID
// (e.g. "CA", "ON", "FRA").
import React from 'react';
import { getPlaceCategory } from './placeCategories';

/**
 * @typedef {Object} PlaceBoundaryData
 * @property {{ type: 'FeatureCollection', features: Array }} featureCollection -
 *   the boundaries, with `properties: { placeId, name }` on every feature.
 * @property {Array<{ placeId: string, name: string }>} places
 */

/**
 * Converts a boundary file into the shape the map and lists use.
 *
 * @returns {PlaceBoundaryData}
 */
export function toPlaceBoundaryData(geojson) {
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new Error('Invalid GeoJSON: missing features array');
  }
  const features = geojson.features.map((feature) => ({
    type: 'Feature',
    geometry: feature.geometry,
    properties: { placeId: feature.properties.stateId, name: feature.properties.name },
  }));
  return {
    featureCollection: { type: 'FeatureCollection', features },
    places: features.map(({ properties }) => properties),
  };
}

// Load promises by asset path, kept for the whole page session so each file is
// fetched once. A failed load is removed so it can be retried.
const loadsByAssetPath = new Map();
// Results of finished loads, so a remount can render them without waiting.
const loadedByAssetPath = new Map();

function loadPlaceBoundaries(assetPath) {
  if (!loadsByAssetPath.has(assetPath)) {
    const load = fetch(assetPath)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to fetch place boundaries: ${response.status}`);
        }
        return response.json();
      })
      .then((geojson) => {
        const data = toPlaceBoundaryData(geojson);
        loadedByAssetPath.set(assetPath, data);
        return data;
      });
    load.catch(() => loadsByAssetPath.delete(assetPath));
    loadsByAssetPath.set(assetPath, load);
  }
  return loadsByAssetPath.get(assetPath);
}

/** Forgets every loaded file. Tests use this to start from an empty cache. */
export function clearPlaceBoundariesCache() {
  loadsByAssetPath.clear();
  loadedByAssetPath.clear();
}

const NO_BOUNDARIES = { featureCollection: null, places: [] };

/**
 * Loads the static boundaries for `placeCategory`. Categories without a
 * static file (counties) report 'ready' with no boundaries.
 *
 * @param {string} placeCategory
 * @returns {PlaceBoundaryData & { status: 'loading' | 'ready' | 'error', retry: () => void }}
 */
export function usePlaceBoundariesLoader(placeCategory) {
  const assetPath = getPlaceCategory(placeCategory)?.boundaryAssetPath ?? null;
  const [attempt, setAttempt] = React.useState(0);
  // The asset path and attempt the latest finished load belongs to, so a
  // result is never shown for a different category.
  const [settled, setSettled] = React.useState(null);

  React.useEffect(() => {
    if (!assetPath || loadedByAssetPath.has(assetPath)) {
      return undefined;
    }
    let cancelled = false;
    loadPlaceBoundaries(assetPath).then(
      () => !cancelled && setSettled({ assetPath, attempt, failed: false }),
      () => !cancelled && setSettled({ assetPath, attempt, failed: true })
    );
    return () => {
      cancelled = true;
    };
  }, [assetPath, attempt]);

  const retry = React.useCallback(() => setAttempt((previous) => previous + 1), []);

  if (!assetPath) {
    return { status: 'ready', ...NO_BOUNDARIES, retry };
  }
  const loaded = loadedByAssetPath.get(assetPath);
  if (loaded) {
    return { status: 'ready', ...loaded, retry };
  }
  const failed =
    settled !== null &&
    settled.failed &&
    settled.assetPath === assetPath &&
    settled.attempt === attempt;
  return { status: failed ? 'error' : 'loading', ...NO_BOUNDARIES, retry };
}
