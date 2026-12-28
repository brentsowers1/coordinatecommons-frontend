// Loads the Google Maps JavaScript API once for the whole app. Every caller
// of useGoogleMapsLoader() shares the same script tag and status.
//
// The status is set from script callbacks outside React, so it lives in a
// small module-level store read with useSyncExternalStore.
import React from 'react';
import { config } from '../config';

/** DOM id of the injected Google Maps script tag. */
export const GOOGLE_MAPS_SCRIPT_ID = 'coordinate-commons-google-maps-script';

let moduleState = { status: 'loading' };
let scriptElement = null;
const listeners = new Set();

// With `loading=async`, `importLibrary` can appear a few milliseconds after
// the script's `onload`. It is polled for briefly before reporting an error.
const BOOTSTRAP_POLL_INTERVAL_MS = 50;
const BOOTSTRAP_POLL_MAX_ATTEMPTS = 20;

function getState() {
  return moduleState;
}

function setState(nextState) {
  moduleState = nextState;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Returns `google.maps` once the Maps API has loaded, otherwise null. */
export function getGoogleMaps() {
  return typeof window !== 'undefined' && window.google != null && window.google.maps != null
    ? window.google.maps
    : null;
}

function isBootstrapLoaded() {
  return typeof getGoogleMaps()?.importLibrary === 'function';
}

// The bootstrap script alone does not define `google.maps.Map`; the 'maps'
// library has to be imported first (https://goo.gle/js-api-loading).
function importMapsLibrary() {
  window.google.maps
    .importLibrary('maps')
    .then(() => {
      setState({ status: 'ready' });
    })
    .catch(() => {
      setState({ status: 'error' });
    });
}

function pollForBootstrapThenImport(attempt) {
  if (isBootstrapLoaded()) {
    importMapsLibrary();
    return;
  }
  if (attempt >= BOOTSTRAP_POLL_MAX_ATTEMPTS) {
    setState({ status: 'error' });
    return;
  }
  setTimeout(() => pollForBootstrapThenImport(attempt + 1), BOOTSTRAP_POLL_INTERVAL_MS);
}

function loadScript() {
  if (scriptElement) {
    return;
  }
  const script = document.createElement('script');
  script.id = GOOGLE_MAPS_SCRIPT_ID;
  // `loading=async` is Google's recommended loading mode; without it the API
  // logs a performance warning.
  script.src = `https://maps.googleapis.com/maps/api/js?key=${config.googleMaps.apiKey}&loading=async`;
  script.async = true;
  script.onload = () => {
    pollForBootstrapThenImport(0);
  };
  script.onerror = () => {
    setState({ status: 'error' });
  };
  scriptElement = script;
  document.head.appendChild(script);
}

// The Maps API cannot be bootstrapped twice on one page. If the bootstrap
// loaded and only the library import failed, the import is retried with the
// existing script. Otherwise the script tag is replaced.
function retryLoad() {
  if (isBootstrapLoaded()) {
    setState({ status: 'loading' });
    importMapsLibrary();
    return;
  }
  if (scriptElement) {
    scriptElement.remove();
    scriptElement = null;
  }
  setState({ status: 'loading' });
  loadScript();
}

/**
 * @returns {{status: 'loading' | 'ready' | 'error', retry: () => void}}
 */
export function useGoogleMapsLoader() {
  const state = React.useSyncExternalStore(subscribe, getState);

  React.useEffect(() => {
    loadScript();
  }, []);

  const retry = React.useCallback(() => {
    retryLoad();
  }, []);

  return { status: state.status, retry };
}
