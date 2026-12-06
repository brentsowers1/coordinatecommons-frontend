// Integration test (task 33, optional): rapid category switching with
// out-of-order mocked resolution of the boundary-data fetch (Requirement
// 14.7).
//
// This is an END-TO-END integration test through the REAL component tree
// (AuthGate -> TopNav and MapPage -> MapView -> StateBoundaryOverlay /
// PlaceInfoPanel / PlaceVisitStatusLists), driven the way a visitor reaches
// each category: Canadian provinces through its direct URL (it has no menu
// link) and Countries through the real top-navigation link. It does NOT call
// useSelectedPlaceCategory's setter directly. That direct-setter approach is
// what MapView.test.js's Property 27 test and the Property 30 tests in
// placeBoundaries.test.js and useVisitedPlacesLoader.test.js use to cover the
// underlying stale-discard mechanism at the hook/component level. This
// test's marginal purpose is proving the SAME guarantee holds through the
// fully-wired real app.
//
// Scenario design:
//   - SIGNED-OUT visitor. The top navigation is rendered for everyone and
//     guests can open the Countries map, so no login is needed to switch
//     categories. Boundary loading does not depend on a session.
//   - Only the 'canada-state' and 'country' boundary fetches are
//     deferred/controllable. 'us-state' (the initial category) resolves
//     immediately: Requirement 14.7 is about a request going stale, and
//     'us-state' is only the starting point.
//
// Sequence exercised:
//   1. Render <AuthGate /> and get the map script to 'ready'.
//   2. us-state's boundary fetch resolves immediately; California is listed.
//   3. Navigate to /canadian-provinces. Its fetch is deferred (unresolved).
//   4. Before it resolves, click the real Countries link. Its fetch is also
//      deferred.
//   5. Resolve canada-state's fetch late (out of order). Its result must be
//      discarded: the map keeps loading and "Ontario" never appears.
//   6. Resolve country's own fetch. The country regions (e.g. "Canada", a
//      name deliberately distinct from canada-state's "Ontario") render, and
//      nothing from the earlier categories remains on the page.
//
// Fixtures/patterns (fake Maps API constructors, script-tag onload
// triggering, shared-state reset harness, fetch mocking by URL substring)
// are adapted from LoginThenLoadVisitedStates.integration.test.js. The
// per-category asset URL substrings ('canadaProvinceBoundaries' /
// 'countryBoundaries') come straight from placeBoundaries.js's real asset
// paths.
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
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';

// One small, distinct fixture per category, so each category's own region
// name(s) are unambiguous on the page.
const US_STATE_FIXTURE = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { stateId: 'CA', name: 'California' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ],
        ],
      },
    },
  ],
};

const CANADA_STATE_FIXTURE = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { stateId: 'ON', name: 'Ontario' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [20, 20],
            [30, 20],
            [30, 30],
            [20, 30],
            [20, 20],
          ],
        ],
      },
    },
  ],
};

const COUNTRY_FIXTURE = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { stateId: 'CA-COUNTRY', name: 'Canada' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [40, 40],
            [50, 40],
            [50, 50],
            [40, 50],
            [40, 40],
          ],
        ],
      },
    },
  ],
};

function resetSharedState() {
  function Reset() {
    const [, setSession] = useSession();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setToastError] = useToastError();
    React.useEffect(() => {
      setSession(null);
      setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
      setPendingPlaceIds(emptyVisitedPlaceIds());
      setSelectedPlaceCategory('us-state');
      setToastError(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  const { unmount } = render(<Reset />);
  unmount();
}

function setUpFakeGoogleMaps() {
  const mapConstructor = jest.fn().mockImplementation(function Map(element, options) {
    this.element = element;
    this.options = options;
    this.addListener = jest.fn(() => ({ remove: jest.fn() }));
  });
  const polygonConstructor = jest.fn().mockImplementation(function Polygon(options) {
    this.options = options;
    this.setMap = jest.fn();
    this.setOptions = jest.fn();
  });
  window.google = {
    maps: {
      Map: mapConstructor,
      Polygon: polygonConstructor,
      importLibrary: jest.fn().mockResolvedValue({}),
    },
  };
  return { mapConstructor, polygonConstructor };
}

function getMapScriptTag() {
  const scriptTag = document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
  expect(scriptTag).not.toBeNull();
  return scriptTag;
}

// Switches category through the available navigation surface. Canadian
// provinces intentionally has no menu link, so it is reached through its
// direct URL; countries is selected through the real top-navigation link.
function switchSelectedPlaceCategory(placeCategory) {
  if (placeCategory === 'canada-state') {
    window.history.pushState({}, '', '/canadian-provinces');
    fireEvent.popState(window);
    return;
  }

  fireEvent.click(screen.getByTestId(`nav-${placeCategory}-link`));
}

beforeEach(() => {
  resetSharedState();
});

afterEach(() => {
  delete window.google;
  global.fetch = undefined;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((scriptTag) => scriptTag.remove());
});

describe('Rapid category switching with out-of-order mocked resolution (integration)', () => {
  it(
    'discards a stale canada-state boundary fetch resolved out of order after switching to country, while country\'s own load still completes and renders',
    async () => {
      setUpFakeGoogleMaps();

      let resolveCanadaFetch;
      let resolveCountryFetch;

      global.fetch = jest.fn((url) => {
        if (typeof url !== 'string') {
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(US_STATE_FIXTURE) });
        }

        if (url.includes('canadaProvinceBoundaries')) {
          // Deferred/controllable: resolved later, out of order (step 5).
          return new Promise((resolve) => {
            resolveCanadaFetch = () =>
              resolve({ ok: true, status: 200, json: () => Promise.resolve(CANADA_STATE_FIXTURE) });
          });
        }

        if (url.includes('countryBoundaries')) {
          // Also deferred/controllable: resolved last (step 6).
          return new Promise((resolve) => {
            resolveCountryFetch = () =>
              resolve({ ok: true, status: 200, json: () => Promise.resolve(COUNTRY_FIXTURE) });
          });
        }

        // 'us-state' (the default/starting category) resolves immediately.
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(US_STATE_FIXTURE) });
      });

      render(<AuthGate />);

      // Step 1: get the map script to 'ready'.
      const scriptTag = getMapScriptTag();
      await act(async () => {
        scriptTag.onload();
        // Flush the importLibrary() microtask chain triggered by onload.
        await Promise.resolve();
        await Promise.resolve();
      });

      // Step 2: us-state's boundary fetch resolves immediately -- MapView
      // reaches its normal rendered state for the default category.
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      expect(screen.getByText('California')).toBeInTheDocument();

      // Step 3: switch to canada-state through its direct URL, BEFORE its
      // boundary fetch resolves (it's deferred).
      switchSelectedPlaceCategory('canada-state');

      // MapView is now loading canada-state's boundary data (deferred).
      await waitFor(() => expect(screen.getByTestId('map-view-loading')).toBeInTheDocument());

      // Step 4: immediately switch again to country through the top menu,
      // BEFORE canada-state's fetch has resolved either. Country's own
      // fetch is also deferred.
      switchSelectedPlaceCategory('country');

      // Still loading (country's own deferred fetch hasn't resolved yet).
      expect(screen.getByTestId('map-view-loading')).toBeInTheDocument();

      // Sanity: both deferred resolvers were actually captured, confirming
      // both fetches were genuinely issued before either settled.
      expect(typeof resolveCanadaFetch).toBe('function');
      expect(typeof resolveCountryFetch).toBe('function');

      // Step 5: resolve canada-state's deferred fetch LATE, out of order
      // (the user has already moved on to 'country'). This must be
      // discarded entirely.
      await act(async () => {
        resolveCanadaFetch();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      // Still showing the loading indicator: country's own fetch has not
      // resolved yet, and canada-state's late result must not have been
      // mistaken for it.
      expect(screen.getByTestId('map-view-loading')).toBeInTheDocument();

      // Ontario (canada-state's fixture region) must never appear on the
      // page as a result of the stale resolution.
      expect(screen.queryByText('Ontario')).not.toBeInTheDocument();

      // Step 6: resolve country's own deferred fetch. The finally-selected
      // category's own load must still complete and render normally.
      await act(async () => {
        resolveCountryFetch();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      // "Canada" is country's own fixture region name (deliberately
      // distinct from canada-state's "Ontario" fixture), confirming the
      // map/lists now show country's data, not a leftover from either
      // earlier category.
      await waitFor(() => expect(screen.getByText('Canada')).toBeInTheDocument());
      expect(screen.queryByText('Ontario')).not.toBeInTheDocument();
      expect(screen.queryByText('California')).not.toBeInTheDocument();

    },
    15000
  );
});
