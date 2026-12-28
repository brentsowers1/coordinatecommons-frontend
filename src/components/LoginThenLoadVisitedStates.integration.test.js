// Logging in from the map, through the real AuthGate, LoginPage and MapView,
// with Cognito (`login`, `restoreSession`) and `fetch` mocked. The marks a
// guest made before logging in are discarded, the user's own records are
// loaded and drawn on the map's Data layer, and a save made afterwards is
// still shown after switching to another category and back.

import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';

import { AuthGate } from './AuthGate';
import { GOOGLE_MAPS_SCRIPT_ID } from './useGoogleMapsLoader';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';
import { clearPlaceBoundariesCache } from '../state/useViewportPlaceBoundaries';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { GUEST_VISITED_PLACES_STORAGE_KEY } from '../state/guestVisitedPlacesStorage';
import {
  usePendingPlaceIds,
  useSelectedPlaceCategory,
  useSession,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from '../state/sharedState';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  login: jest.fn(),
  restoreSession: jest.fn(),
}));

import { login, restoreSession } from '../services/authenticationService';

function boundaryResponse(placeIds) {
  return {
    type: 'FeatureCollection',
    features: placeIds.map((placeId) => ({
      type: 'Feature',
      properties: { placeId },
      geometry: { type: 'MultiPolygon', coordinates: [] },
    })),
    borders: { type: 'FeatureCollection', features: [] },
    metadata: {
      minimumZoom: 0,
      maximumZoom: 18,
      coverage: { south: -85, north: 85, longitudeSegments: [{ west: -180, east: 180 }] },
    },
  };
}

// GET /place-boundaries/<placeCategory> responses.
const BOUNDARY_RESPONSES = {
  'us-state': boundaryResponse(['06', '32', '36']),
  country: boundaryResponse(['FRA']),
};

// The user's stored records, returned by GET /visit for each category.
const STORED_RECORDS = { 'us-state': ['06', '36'], country: [] };

function jsonResponse(body) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
}

function fakeFetch(url, init = {}) {
  const boundaryMatch = /\/place-boundaries\/([^?]+)\?/.exec(url);
  if (boundaryMatch) {
    return jsonResponse(BOUNDARY_RESPONSES[boundaryMatch[1]]);
  }
  const listMatch = /\/visit\?placeType=([^&]+)$/.exec(url);
  if (listMatch && init.method === 'GET') {
    const placeIds = STORED_RECORDS[decodeURIComponent(listMatch[1])] || [];
    return jsonResponse({ placesVisited: placeIds.map((Id) => ({ Id })) });
  }
  // Saving a visit and recording the login.
  return jsonResponse({});
}

// A map with just enough of the Google Maps Data layer for
// PlaceBoundaryOverlay.
function makeFakeMap() {
  const listeners = { mouseover: [], mouseout: [], click: [] };
  let features = [];
  let style = {};
  const featureFor = (placeId) =>
    features.find((feature) => feature.getProperty('placeId') === placeId);
  return {
    setOptions: () => {},
    getZoom: () => 3,
    getBounds: () => ({
      getSouthWest: () => ({ lat: () => 20, lng: () => -130 }),
      getNorthEast: () => ({ lat: () => 50, lng: () => -60 }),
    }),
    addListener: () => ({ remove: () => {} }),
    data: {
      addGeoJson: (featureCollection) => {
        const added = featureCollection.features.map((feature) => ({
          getProperty: (name) => feature.properties[name],
        }));
        features = features.concat(added);
        return added;
      },
      remove: (feature) => {
        features = features.filter((candidate) => candidate !== feature);
      },
      setStyle: (nextStyle) => {
        style = nextStyle;
      },
      overrideStyle: () => {},
      revertStyle: () => {},
      addListener: (eventName, handler) => {
        listeners[eventName].push(handler);
        return {
          remove: () => {
            listeners[eventName] = listeners[eventName].filter((other) => other !== handler);
          },
        };
      },
    },
    click: (placeId) => listeners.click.forEach((handler) => handler({ feature: featureFor(placeId) })),
    fillColorOf: (placeId) => {
      const feature = featureFor(placeId);
      return feature && typeof style === 'function' ? style(feature).fillColor : undefined;
    },
  };
}

function setUpFakeGoogleMaps() {
  const map = makeFakeMap();
  window.google = {
    maps: {
      Map: jest.fn(() => map),
      // The border line layer, which these tests do not inspect.
      Data: jest.fn(() => ({ setMap: () => {}, addGeoJson: () => [], remove: () => {} })),
      importLibrary: jest.fn().mockResolvedValue({}),
    },
  };
  return map;
}

function VisitedStateIdsProbe() {
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  return (
    <div data-testid="visited-state-ids-probe">
      {JSON.stringify(visitedPlaceIdsByCategory['us-state'])}
    </div>
  );
}

function resetSharedState() {
  function Reset() {
    const [, setSession] = useSession();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setVisitedPlacesLoadStatus] = useVisitedPlacesLoadStatus();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setToastError] = useToastError();
    React.useEffect(() => {
      setSession(null);
      setVisitedPlaceIdsByCategory(emptyPlaceIdsByCategory());
      setVisitedPlacesLoadStatus({});
      setPendingPlaceIds(emptyPlaceIdsByCategory());
      setSelectedPlaceCategory('us-state');
      setToastError(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  const { unmount } = render(<Reset />);
  unmount();
}

// Lets pending requests and the state updates they cause finish.
async function settle(callback = () => {}) {
  await act(async () => {
    callback();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function visitListCalls(placeCategory) {
  return global.fetch.mock.calls.filter(
    ([url, init]) => url.endsWith(`/visit?placeType=${placeCategory}`) && init?.method === 'GET'
  );
}

const originalFetch = global.fetch;

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  clearPlaceBoundariesCache();
  login.mockReset();
  restoreSession.mockReset();
  restoreSession.mockResolvedValue(null);
  global.fetch = jest.fn(fakeFetch);
  resetSharedState();
});

afterEach(() => {
  delete window.google;
  global.fetch = originalFetch;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((scriptTag) => scriptTag.remove());
});

describe('logging in from the map (integration)', () => {
  it('replaces the guest marks with the user\'s records, and keeps a later save across a category switch', async () => {
    const map = setUpFakeGoogleMaps();
    render(
      <>
        <AuthGate />
        <VisitedStateIdsProbe />
      </>
    );
    await waitFor(() => expect(document.getElementById(GOOGLE_MAPS_SCRIPT_ID)).not.toBeNull());
    await settle(() => document.getElementById(GOOGLE_MAPS_SCRIPT_ID).onload());
    await waitFor(() => expect(map.fillColorOf('32')).toBe(NOT_VISITED_FILL_COLOR));

    // A guest marks Nevada.
    act(() => map.click('32'));
    expect(map.fillColorOf('32')).toBe(VISITED_FILL_COLOR);
    expect(visitListCalls('us-state')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    login.mockResolvedValue({
      username: 'alice',
      accessToken: 'test-access-token',
      expiresAt: Date.now() + 3600000,
    });
    const usernameInput = await screen.findByLabelText(/username/i);
    fireEvent.change(usernameInput, { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'correct-password' } });
    const loginForm = usernameInput.closest('form');
    fireEvent.click(within(loginForm).getByRole('button', { name: /log in/i }));

    await waitFor(() =>
      expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe(
        JSON.stringify({ '06': true, '36': true })
      )
    );
    expect(screen.getByTestId('nav-logout-link')).toBeInTheDocument();
    expect(map.fillColorOf('06')).toBe(VISITED_FILL_COLOR);
    expect(map.fillColorOf('32')).toBe(NOT_VISITED_FILL_COLOR);
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    const [[, listInit]] = visitListCalls('us-state');
    expect(listInit.headers.Authorization).toBe('test-access-token');

    // The signed-in user marks Nevada, then switches to countries and back.
    await settle(() => map.click('32'));
    const saveCall = global.fetch.mock.calls.find(
      ([url, init]) => url.endsWith('/visit') && init?.method === 'POST'
    );
    expect(JSON.parse(saveCall[1].body)).toEqual({
      placeId: '32',
      placeType: 'us-state',
      visited: true,
    });

    await settle(() => fireEvent.click(screen.getByTestId('nav-country-link')));
    await waitFor(() => expect(map.fillColorOf('FRA')).toBe(NOT_VISITED_FILL_COLOR));
    await settle(() => fireEvent.click(screen.getByTestId('nav-us-state-link')));

    await waitFor(() => expect(map.fillColorOf('32')).toBe(VISITED_FILL_COLOR));
    expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe(
      JSON.stringify({ '06': true, '36': true, '32': true })
    );
    expect(visitListCalls('us-state')).toHaveLength(1);
  });
});
