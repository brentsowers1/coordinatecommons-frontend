// The map's visible bounds, updated each time the map settles after moving.
import React from 'react';
import { viewportFromMap } from './useViewportPlaceBoundaries';

const sameViewport = (left, right) =>
  left === right ||
  (left != null &&
    right != null &&
    ['west', 'south', 'east', 'north', 'zoom'].every((key) => left[key] === right[key]));

/**
 * @param {google.maps.Map | null} map
 * @returns {{ west: number, south: number, east: number, north: number, zoom: number } | null}
 *   the bounds as `viewportFromMap` reads them, or `null` without a map or
 *   while it has no bounds. The same object is returned until they change.
 */
export function useMapViewport(map) {
  const [viewport, setViewport] = React.useState(null);

  React.useEffect(() => {
    if (!map) {
      return undefined;
    }
    const update = () => {
      const next = viewportFromMap(map);
      setViewport((previous) => (sameViewport(previous, next) ? previous : next));
    };
    update();
    const idleListener = map.addListener('idle', update);
    return () => idleListener.remove();
  }, [map]);

  return map ? viewport : null;
}
