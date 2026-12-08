// Draws the borders between US states over the county map so they stand out
// from the thinner county borders. The border lines come from the county API
// and are cut from the same geometry as the county polygons, so they lie
// exactly on the county borders at every zoom. The lines are non-interactive:
// the county Data layer underneath keeps handling hover and click.

import React from 'react';
import { getGoogleMaps } from './useGoogleMapsLoader';

// County borders are drawn at weight 1 (see PlaceBoundaryOverlay).
export const STATE_OUTLINE_STROKE_WEIGHT = 3;

// Keeps the borders above county fills and borders.
const STATE_OUTLINE_Z_INDEX = 1000;

/**
 * @param {Object} props
 * @param {google.maps.Map | null} props.map
 * @param {{ features?: Array<{ geometry: { type: 'LineString', coordinates: number[][] } }> } | null} [props.stateBoundaries] -
 *   the `stateBoundaries` FeatureCollection of the county API response.
 *   Nothing is drawn while it is missing or empty.
 */
export function StateOutlineOverlay({ map, stateBoundaries }) {
  React.useEffect(() => {
    const features = stateBoundaries?.features;
    const googleMaps = getGoogleMaps();
    if (!map || !Array.isArray(features) || features.length === 0 || !googleMaps) {
      return undefined;
    }

    const { Polyline } = googleMaps;
    const lines = features
      .filter((feature) => feature?.geometry?.type === 'LineString')
      .map(
        (feature) =>
          new Polyline({
            path: feature.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
            map,
            strokeColor: '#000000',
            strokeOpacity: 1,
            strokeWeight: STATE_OUTLINE_STROKE_WEIGHT,
            zIndex: STATE_OUTLINE_Z_INDEX,
            clickable: false,
          })
      );

    return () => {
      lines.forEach((line) => line.setMap(null));
    };
  }, [map, stateBoundaries]);

  return null;
}
