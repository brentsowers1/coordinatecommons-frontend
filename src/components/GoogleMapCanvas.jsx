// Shows the app's Google map. One map is created for the whole page session
// and moved into each GoogleMapCanvas that mounts, so changing category or
// page does not create a new map (each creation is a billed map load and
// downloads its tiles again). A page that mounts the canvas starts at the
// initial view; changing category on the same page keeps the view. Overlays
// remove their own drawings when they unmount.
//
// While no canvas is mounted, the map waits in a hidden off-screen holder at
// its last size. Removing it from the page would shrink it to 0x0, and the
// map would then misplace its view when it grows back.
//
// MapView renders this only once the Maps API is ready. Without the API (for
// example in tests that do not stub it) only the empty container renders.
import React from 'react';
import { getGoogleMaps } from './useGoogleMapsLoader';
import mapPresentation from '../data/mapPresentation.json';

// Initial view: the continental US at a zoom that also shows Alaska and
// Hawaii. The same JSON contract is used by the Playwright suite.
export const INITIAL_MAP_CENTER = mapPresentation.initialCenter;
export const INITIAL_MAP_ZOOM = mapPresentation.initialZoom;

export const MAP_HOLDER_ID = 'coordinate-commons-map-holder';

// { googleMaps, element, map } once created. A different `google.maps`
// object (a test installing a fresh stub) gets a new map.
let sharedMap = null;

function getMapHolder() {
  let holder = document.getElementById(MAP_HOLDER_ID);
  if (!holder) {
    holder = document.createElement('div');
    holder.id = MAP_HOLDER_ID;
    holder.setAttribute('aria-hidden', 'true');
    Object.assign(holder.style, {
      position: 'fixed',
      top: '0',
      left: '-10000px',
      visibility: 'hidden',
    });
    document.body.appendChild(holder);
  }
  return holder;
}

function parkSharedMap(container) {
  const { width, height } = container.getBoundingClientRect();
  const holder = getMapHolder();
  holder.style.width = `${width}px`;
  holder.style.height = `${height}px`;
  holder.appendChild(sharedMap.element);
}

// Each page starts from the initial view, as a new map would. The previous
// page's minimum zoom is cleared first, in its own call, or the map would
// clamp the new zoom to it; MapView sets the category's minimum zoom again
// afterwards. `moveCamera` jumps without the zoom animation, which could
// still be running when MapView moves the county map.
function resetView(map) {
  map.setOptions({ minZoom: null });
  const initialCamera = { center: INITIAL_MAP_CENTER, zoom: INITIAL_MAP_ZOOM };
  if (typeof map.moveCamera === 'function') {
    map.moveCamera(initialCamera);
  } else {
    map.setOptions(initialCamera);
  }
}

function attachSharedMap(container, googleMaps) {
  if (!sharedMap || sharedMap.googleMaps !== googleMaps) {
    const element = document.createElement('div');
    // Fills the container, whose size comes from `.google-map-canvas`.
    element.style.position = 'absolute';
    element.style.inset = '0';
    container.appendChild(element);
    const map = new googleMaps.Map(element, {
      center: INITIAL_MAP_CENTER,
      zoom: INITIAL_MAP_ZOOM,
      zoomControl: true,
    });
    sharedMap = { googleMaps, element, map };
  } else {
    container.appendChild(sharedMap.element);
    resetView(sharedMap.map);
  }
  return sharedMap;
}

/**
 * @param {Object} props
 * @param {(map: google.maps.Map) => void} [props.onMapReady] - called with
 *   the map once it is shown in this canvas.
 */
export function GoogleMapCanvas({ onMapReady }) {
  const containerRef = React.useRef(null);
  const onMapReadyRef = React.useRef(onMapReady);
  onMapReadyRef.current = onMapReady;

  // A layout effect, so on unmount the container is still on the page and
  // its size can be measured for the holder.
  React.useLayoutEffect(() => {
    const googleMaps = getGoogleMaps();
    const container = containerRef.current;
    if (!googleMaps || !container) {
      return undefined;
    }
    const { element, map } = attachSharedMap(container, googleMaps);
    if (onMapReadyRef.current) {
      onMapReadyRef.current(map);
    }
    return () => {
      if (element.parentNode === container && sharedMap && sharedMap.element === element) {
        parkSharedMap(container);
      }
    };
  }, []);

  return <div ref={containerRef} data-testid="google-map-canvas" className="google-map-canvas" />;
}
