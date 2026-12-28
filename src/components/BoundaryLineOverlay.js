// Draws the border lines of a place-boundaries response on a second Google
// Maps Data layer, above the fills. The lines are not clickable, so hover and
// clicks reach the fills underneath (PlaceBoundaryOverlay). Borders between
// different parents (state lines on the county map) are drawn thicker.

import React from 'react';
import { getGoogleMaps } from './useGoogleMapsLoader';

export const BORDER_STROKE_WEIGHT = 1;
export const PARENT_BORDER_STROKE_WEIGHT = 3;

/** The style of one border line feature. */
export function borderLineStyle(feature) {
  const parentBorder = feature.getProperty('parentBorder') === true;
  return {
    strokeColor: '#000000',
    strokeOpacity: parentBorder ? 1 : 0.8,
    strokeWeight: parentBorder ? PARENT_BORDER_STROKE_WEIGHT : BORDER_STROKE_WEIGHT,
    // Thick lines on top of thin ones, and both above the fills.
    zIndex: parentBorder ? 2 : 1,
    clickable: false,
  };
}

/**
 * @param {Object} props
 * @param {google.maps.Map | null} props.map
 * @param {{ type: 'FeatureCollection', features: Array } | null | undefined} props.borders -
 *   the response's `borders`, with `properties: { placeIds, parentBorder }`.
 */
export function BoundaryLineOverlay({ map, borders }) {
  // Created without a map here and attached in an effect, so rendering has no
  // side effects.
  const layer = React.useMemo(() => {
    const googleMaps = getGoogleMaps();
    return map && googleMaps ? new googleMaps.Data({ style: borderLineStyle }) : null;
  }, [map]);

  React.useEffect(() => {
    if (!layer) {
      return undefined;
    }
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [layer, map]);

  React.useEffect(() => {
    if (!layer || !borders) {
      return undefined;
    }
    const features = layer.addGeoJson(borders);
    return () => features.forEach((feature) => layer.remove(feature));
  }, [layer, borders]);

  return null;
}
