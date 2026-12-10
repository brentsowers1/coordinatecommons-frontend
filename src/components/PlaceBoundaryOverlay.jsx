// Draws place fills on the map's Google Maps Data layer, colored by visited
// status, for every place category. The Data layer reports which feature is
// under the pointer, so no hit-testing is done here.
//
// Fills have no outline: the API cuts them at tile edges, and an outline
// would draw those cuts. Borders are drawn by BoundaryLineOverlay.
import React from 'react';
import { useInfoPanelPlaceId } from '../state/sharedState';
import { resolveFillColor } from './resolveFillColor';

export const DEFAULT_FILL_OPACITY = 0.5;
export const HOVERED_FILL_OPACITY = 0.7;

const FILL_STYLE = {
  fillOpacity: DEFAULT_FILL_OPACITY,
  strokeOpacity: 0,
  strokeWeight: 0,
  clickable: true,
};

// Applied on top of FILL_STYLE to the hovered place.
export const HOVERED_STYLE = { fillOpacity: HOVERED_FILL_OPACITY };

/**
 * Whether the device has a mouse-like pointer that can hover. On such
 * devices hovering a place shows it in the info panel; on touch-only
 * devices tapping does.
 */
export function useIsHoverCapable() {
  const [isHoverCapable] = React.useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });
  return isHoverCapable;
}

function hasDataLayer(map) {
  return Boolean(map && map.data && typeof map.data.addGeoJson === 'function');
}

/**
 * @param {Object} props
 * @param {google.maps.Map | null} props.map
 * @param {{ features: Array } | null} props.featureCollection - features need
 *   `properties.placeId`.
 * @param {{ [placeId: string]: true } | undefined} props.visitedPlaceIds
 * @param {(placeId: string) => void} [props.onPlaceClick]
 * @param {boolean} [props.readOnly] - when true, clicks never call
 *   `onPlaceClick`, though tapping still shows the place in the info panel.
 */
export function PlaceBoundaryOverlay({
  map,
  featureCollection,
  visitedPlaceIds,
  onPlaceClick = () => {},
  readOnly = false,
}) {
  const isHoverCapable = useIsHoverCapable();
  // This component re-renders on every hover change, which is cheap because it
  // renders nothing. MapView does not read the hovered place, so it does not.
  const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
  // The listeners are registered once per map and read the latest props here.
  const latestPropsRef = React.useRef(null);
  latestPropsRef.current = { onPlaceClick, readOnly, isHoverCapable };
  const latestVisitedPlaceIdsRef = React.useRef(visitedPlaceIds);
  const featuresByPlaceIdRef = React.useRef(new Map());

  React.useEffect(() => {
    if (!hasDataLayer(map)) {
      return undefined;
    }
    const listeners = [
      map.data.addListener('mouseover', (event) => {
        if (latestPropsRef.current.isHoverCapable) {
          map.data.overrideStyle(event.feature, HOVERED_STYLE);
          setInfoPanelPlaceId(event.feature.getProperty('placeId'));
        }
      }),
      map.data.addListener('mouseout', (event) => {
        if (latestPropsRef.current.isHoverCapable) {
          if (event && event.feature) {
            map.data.revertStyle(event.feature);
          }
          setInfoPanelPlaceId(null);
        }
      }),
      map.data.addListener('click', (event) => {
        const placeId = event.feature && event.feature.getProperty('placeId');
        if (!placeId) {
          return;
        }
        const { isHoverCapable: hoverCapable, readOnly: isReadOnly } = latestPropsRef.current;
        if (!hoverCapable) {
          setInfoPanelPlaceId(placeId);
        }
        if (!isReadOnly) {
          latestPropsRef.current.onPlaceClick(placeId);
        }
      }),
    ];
    return () => {
      listeners.forEach((listener) => listener.remove());
      map.data.revertStyle();
      map.data.setStyle({});
    };
  }, [map, setInfoPanelPlaceId]);

  React.useEffect(() => {
    if (!hasDataLayer(map) || !featureCollection) {
      return undefined;
    }
    map.data.revertStyle();
    const features = map.data.addGeoJson(featureCollection);
    const featuresByPlaceId = featuresByPlaceIdRef.current;
    features.forEach((feature) => {
      featuresByPlaceId.set(feature.getProperty('placeId'), feature);
    });

    return () => {
      map.data.revertStyle();
      features.forEach((feature) => {
        featuresByPlaceId.delete(feature.getProperty('placeId'));
        map.data.remove(feature);
      });
    };
  }, [map, featureCollection]);

  // Install the base style once. The callback reads the latest visited IDs so
  // adding a new feature does not require rebuilding the whole layer.
  React.useEffect(() => {
    if (hasDataLayer(map)) {
      map.data.setStyle((feature) => ({
        ...FILL_STYLE,
        fillColor: resolveFillColor(
          feature.getProperty('placeId'),
          latestVisitedPlaceIdsRef.current
        ),
      }));
    }
  }, [map]);

  React.useEffect(() => {
    if (!hasDataLayer(map)) {
      latestVisitedPlaceIdsRef.current = visitedPlaceIds;
      return;
    }

    const previousVisitedPlaceIds = latestVisitedPlaceIdsRef.current || {};
    const nextVisitedPlaceIds = visitedPlaceIds || {};
    const changedPlaceIds = new Set([
      ...Object.keys(previousVisitedPlaceIds),
      ...Object.keys(nextVisitedPlaceIds),
    ]);

    changedPlaceIds.forEach((placeId) => {
      const wasVisited = Object.prototype.hasOwnProperty.call(previousVisitedPlaceIds, placeId);
      const isVisited = Object.prototype.hasOwnProperty.call(nextVisitedPlaceIds, placeId);
      if (wasVisited === isVisited) {
        return;
      }
      const feature = featuresByPlaceIdRef.current.get(placeId);
      if (feature) {
        map.data.overrideStyle(feature, {
          fillColor: resolveFillColor(placeId, nextVisitedPlaceIds),
        });
      }
    });

    latestVisitedPlaceIdsRef.current = visitedPlaceIds;
  }, [map, visitedPlaceIds]);

  return null;
}
