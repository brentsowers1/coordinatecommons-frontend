// Integration test: rapid category switching with out-of-order boundary
// responses, driven through the real AuthGate tree and the real viewport
// boundary loader. The user opens Counties and then Countries from the top
// navigation before the county response arrives. The late county response
// must never be drawn, and the country response must still be drawn. The
// loader's own handling is covered by useViewportPlaceBoundaries.test.js; this
// test checks the fully wired app.

import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

import { AuthGate } from './AuthGate';
import { GOOGLE_MAPS_SCRIPT_ID } from './useGoogleMapsLoader';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useSelectedPlaceCategory,
  useToastError,
} from '../state/sharedState';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { clearPlaceBoundariesCache } from '../state/useViewportPlaceBoundaries';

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

function resetSharedState() {
  function Reset() {
    const [, setSession] = useSession();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setToastError] = useToastError();
    React.useEffect(() => {
      setSession(null);
      setVisitedPlaceIdsByCategory(emptyPlaceIdsByCategory());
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

// A map with the Data layer methods PlaceBoundaryOverlay uses and a fixed
// view at county zoom.
function makeFakeMap() {
  let features = [];
  return {
    placeIds: () => features.map((feature) => feature.getProperty('placeId')),
    setOptions: () => {},
    setCenter: () => {},
    setZoom: () => {},
    getZoom: () => 6,
    getBounds: () => ({
      getSouthWest: () => ({ lat: () => 35, lng: () => -100 }),
      getNorthEast: () => ({ lat: () => 40, lng: () => -90 }),
    }),
    addListener: () => ({ remove: () => {} }),
    data: {
      addGeoJson: ({ features: added }) => {
        const created = added.map(({ properties }) => ({ getProperty: (name) => properties[name] }));
        features = features.concat(created);
        return created;
      },
      remove: (feature) => {
        features = features.filter((candidate) => candidate !== feature);
      },
      setStyle: () => {},
      overrideStyle: () => {},
      revertStyle: () => {},
      addListener: () => ({ remove: () => {} }),
    },
  };
}

beforeEach(() => {
  clearPlaceBoundariesCache();
  resetSharedState();
});

afterEach(() => {
  delete window.google;
  global.fetch = undefined;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((scriptTag) => scriptTag.remove());
});

describe('Rapid category switching with out-of-order boundary responses (integration)', () => {
  it('never draws a county response that arrives after switching to countries', async () => {
    const map = makeFakeMap();
    window.google = {
      maps: {
        Map: jest.fn(() => map),
        Data: jest.fn(() => ({ setMap: () => {}, addGeoJson: () => [], remove: () => {} })),
        importLibrary: jest.fn().mockResolvedValue({}),
      },
    };
    const resolvers = {};
    global.fetch = jest.fn((url) => {
      const placeCategory = /\/place-boundaries\/([^?]+)\?/.exec(url)?.[1];
      if (placeCategory === 'us-state') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(boundaryResponse(['06'])) });
      }
      // Counties and countries answer only when the test says so.
      return new Promise((resolve) => {
        resolvers[placeCategory] = (body) => resolve({ ok: true, json: () => Promise.resolve(body) });
      });
    });

    render(<AuthGate />);
    await waitFor(() => expect(document.getElementById(GOOGLE_MAPS_SCRIPT_ID)).not.toBeNull());
    await act(async () => {
      document.getElementById(GOOGLE_MAPS_SCRIPT_ID).onload();
    });
    await waitFor(() => expect(map.placeIds()).toEqual(['06']));

    fireEvent.click(screen.getByTestId('nav-us-county-link'));
    await waitFor(() => expect(resolvers['us-county']).toBeDefined());
    expect(map.placeIds()).toEqual([]);

    fireEvent.click(screen.getByTestId('nav-country-link'));
    await waitFor(() => expect(resolvers.country).toBeDefined());

    await act(async () => resolvers['us-county'](boundaryResponse(['20183'])));
    expect(map.placeIds()).toEqual([]);
    expect(screen.getByTestId('boundaries-loading')).toHaveTextContent('Loading country boundaries');

    await act(async () => resolvers.country(boundaryResponse(['FRA'])));
    expect(map.placeIds()).toEqual(['FRA']);
    expect(screen.queryByTestId('boundaries-loading')).not.toBeInTheDocument();
  });
});
