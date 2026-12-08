// Tests for MapView: the Maps script and boundary-data loading states, the
// single persistent map, the boundary overlay on the map's Data layer, map
// clicks, county mode, and the read-only view of another user's places.
//
// The Google Maps API is replaced by a fake `window.google.maps` whose Map has
// a fake Data layer. useGoogleMapsLoader, the boundary cache and the shared
// stores are module-level, so they are reset before every test.
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';

import {
  COUNTY_INITIAL_CENTER,
  MapView,
  countyPlacesFromFeatureCollection,
  focusCountyMapAtMinimumZoom,
} from './MapView';
import { GOOGLE_MAPS_SCRIPT_ID, useGoogleMapsLoader } from './useGoogleMapsLoader';
import { HOVERED_COUNTY_STYLE } from './PlaceBoundaryOverlay';
import { SessionActionsProvider } from '../state/session';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';
import { clearPlaceBoundariesCache } from '../data/placeBoundaries';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { GUEST_VISITED_PLACES_STORAGE_KEY } from '../state/guestVisitedPlacesStorage';
import {
  listPublicVisitedPlaces,
  listVisitedPlaces,
  saveVisitedPlace,
} from '../services/visitRecordApiClient';
import {
  useInfoPanelPlaceId,
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSelectedPlaceCategory,
  useSession,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from '../state/sharedState';

jest.mock('../services/visitRecordApiClient', () => ({
  listVisitedPlaces: jest.fn(),
  listPublicVisitedPlaces: jest.fn(),
  saveVisitedPlace: jest.fn(),
  saveUserAttributes: jest.fn(),
}));

// When set, replaces the viewport county loader's result (it is otherwise
// the real hook).
let mockCountyBoundaries = null;
jest.mock('../state/useViewportCountyBoundaries', () => {
  const actual = jest.requireActual('../state/useViewportCountyBoundaries');
  return {
    ...actual,
    useViewportCountyBoundaries: (...args) =>
      mockCountyBoundaries ?? actual.useViewportCountyBoundaries(...args),
  };
});

const SESSION = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 3600000 };

function geojson(places) {
  return {
    type: 'FeatureCollection',
    features: places.map(([stateId, name]) => ({
      type: 'Feature',
      geometry: null,
      properties: { stateId, name },
    })),
  };
}

const STATE_GEOJSON = geojson([
  ['CA', 'California'],
  ['NV', 'Nevada'],
]);
const PROVINCE_GEOJSON = geojson([['ON', 'Ontario']]);

function okResponse(body) {
  return { ok: true, json: () => Promise.resolve(body) };
}

function neverSettles() {
  return new Promise(() => {});
}

// --- Fake Google Maps -------------------------------------------------------

function createFakeDataLayer() {
  const listeners = {};
  const data = {
    // Features currently on the layer.
    features: [],
    // The latest setStyle argument.
    style: null,
    addGeoJson: jest.fn((collection) => {
      const added = collection.features.map(({ properties }) => ({
        getProperty: (key) => properties[key],
      }));
      data.features.push(...added);
      return added;
    }),
    remove: jest.fn((feature) => {
      data.features = data.features.filter((candidate) => candidate !== feature);
    }),
    setStyle: jest.fn((style) => {
      data.style = style;
    }),
    overrideStyle: jest.fn(),
    revertStyle: jest.fn(),
    addListener: jest.fn((eventName, handler) => {
      listeners[eventName] = handler;
      return {
        remove: jest.fn(() => {
          if (listeners[eventName] === handler) {
            delete listeners[eventName];
          }
        }),
      };
    }),
    trigger: (eventName, event) => listeners[eventName]?.(event),
  };
  return data;
}

function createFakeMap({ zoom }) {
  let currentZoom = zoom;
  return {
    data: createFakeDataLayer(),
    getZoom: jest.fn(() => currentZoom),
    setZoom: jest.fn((nextZoom) => {
      currentZoom = nextZoom;
    }),
    setCenter: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    getBounds: jest.fn(() => null),
  };
}

function installGoogleMaps({ importLibrary = jest.fn().mockResolvedValue({}) } = {}) {
  const maps = {
    importLibrary,
    Map: jest.fn(function FakeMap(element, options) {
      return createFakeMap(options);
    }),
    Polyline: jest.fn(function FakePolyline(options) {
      this.options = options;
      this.setMap = jest.fn();
    }),
  };
  window.google = { maps };
  return maps;
}

const featureIds = (map) => map.data.features.map((feature) => feature.getProperty('placeId'));
const featureFor = (map, placeId) =>
  map.data.features.find((feature) => feature.getProperty('placeId') === placeId);
const fillColors = (map) =>
  Object.fromEntries(
    map.data.features.map((feature) => [
      feature.getProperty('placeId'),
      map.data.style(feature).fillColor,
    ])
  );

// --- Rendering helpers ------------------------------------------------------

function mapScriptTag() {
  return document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
}

async function finishMapScriptLoad() {
  await act(async () => {
    mapScriptTag().onload();
  });
}

function renderMapView(element) {
  return render(<SessionActionsProvider>{element}</SessionActionsProvider>);
}

/** Renders MapView with the Maps API ready and the boundary data loaded. */
async function renderReadyMapView(props = {}) {
  const maps = installGoogleMaps();
  renderMapView(<MapView {...props} />);
  await finishMapScriptLoad();
  await waitFor(() => expect(screen.queryByTestId('map-view-loading')).toBeNull());
  return maps.Map.mock.results[0].value;
}

/** Reads and sets one shared store from a test. */
function renderStore(useStore) {
  const { result } = renderHook(() => useStore());
  return {
    get: () => result.current[0],
    set: (value) =>
      act(() => {
        result.current[1](value);
      }),
  };
}

function resetSharedState() {
  const { result, unmount } = renderHook(() => [
    [useSession()[1], null],
    [useSelectedPlaceCategory()[1], 'us-state'],
    [useVisitedPlaceIdsByCategory()[1], emptyPlaceIdsByCategory()],
    [useVisitedPlacesLoadStatus()[1], {}],
    [usePendingPlaceIds()[1], emptyPlaceIdsByCategory()],
    [useInfoPanelPlaceId()[1], null],
    [useLocalSaveNotice()[1], null],
    [useToastError()[1], null],
  ]);
  act(() => result.current.forEach(([setValue, value]) => setValue(value)));
  unmount();
}

// Discards the loader's script tag and status and starts a fresh load.
function restartGoogleMapsLoader() {
  const { result, unmount } = renderHook(() => useGoogleMapsLoader());
  act(() => result.current.retry());
  unmount();
}

const originalFetch = global.fetch;

beforeEach(() => {
  window.localStorage.clear();
  clearPlaceBoundariesCache();
  mockCountyBoundaries = null;
  [listVisitedPlaces, listPublicVisitedPlaces, saveVisitedPlace].forEach((mock) => mock.mockReset());
  global.fetch = jest.fn((path) =>
    Promise.resolve(okResponse(path.includes('canada') ? PROVINCE_GEOJSON : STATE_GEOJSON))
  );
  resetSharedState();
  restartGoogleMapsLoader();
});

afterEach(() => {
  delete window.google;
  global.fetch = originalFetch;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((tag) => tag.remove());
});

describe('MapView - Maps script', () => {
  beforeEach(() => {
    global.fetch = jest.fn(neverSettles);
  });

  it('shows only the loading indicator and the login prompt until the script is ready', () => {
    installGoogleMaps();
    const onRequestLogin = jest.fn();
    renderMapView(<MapView onRequestLogin={onRequestLogin} />);

    expect(screen.getByTestId('map-view-loading')).toHaveTextContent(/Loading map/);
    expect(screen.queryByTestId('google-map-canvas')).toBeNull();
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
  });

  it('shows the map error when the script fails, and retry injects a new script tag', () => {
    renderMapView(<MapView />);
    const firstTag = mapScriptTag();
    act(() => firstTag.onerror());

    const alert = screen.getByTestId('map-view-error');
    expect(alert).toHaveTextContent('The map failed to load.');
    expect(screen.getByTestId('login-prompt-banner')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Retry loading map'));

    expect(mapScriptTag()).not.toBeNull();
    expect(mapScriptTag()).not.toBe(firstTag);
    expect(screen.getByTestId('map-view-loading')).toBeInTheDocument();
  });

  it('retries only the library import, with the same script tag, when importLibrary failed', async () => {
    const importLibrary = jest
      .fn()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce({});
    installGoogleMaps({ importLibrary });
    renderMapView(<MapView />);
    const tag = mapScriptTag();
    await finishMapScriptLoad();
    expect(screen.getByTestId('map-view-error')).toHaveTextContent('The map failed to load.');

    fireEvent.click(screen.getByText('Retry loading map'));

    await screen.findByTestId('google-map-canvas');
    expect(importLibrary).toHaveBeenCalledTimes(2);
    expect(mapScriptTag()).toBe(tag);
  });
});

describe('MapView - boundary data', () => {
  it('shows the boundary loading indicator alongside the mounted map until the data arrives', async () => {
    let resolveFetch;
    global.fetch = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    const maps = installGoogleMaps();
    renderMapView(<MapView />);
    await finishMapScriptLoad();
    const map = maps.Map.mock.results[0].value;

    const mapView = screen.getByTestId('map-view');
    expect(within(mapView).getByTestId('google-map-canvas')).toBeInTheDocument();
    expect(within(mapView).getByTestId('map-view-loading')).toBeInTheDocument();
    expect(featureIds(map)).toEqual([]);

    await act(async () => resolveFetch(okResponse(STATE_GEOJSON)));

    expect(screen.queryByTestId('map-view-loading')).toBeNull();
    expect(featureIds(map)).toEqual(['CA', 'NV']);
  });

  it('shows the region data error alongside the map and loads the data on retry', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(okResponse(STATE_GEOJSON));
    const maps = installGoogleMaps();
    renderMapView(<MapView />);
    await finishMapScriptLoad();
    const map = maps.Map.mock.results[0].value;

    expect(await screen.findByTestId('map-view-error')).toHaveTextContent(
      'The region data failed to load.'
    );
    expect(screen.getByTestId('google-map-canvas')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Retry loading region data'));

    await waitFor(() => expect(featureIds(map)).toEqual(['CA', 'NV']));
    expect(screen.queryByTestId('map-view-error')).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(maps.Map).toHaveBeenCalledTimes(1);
  });
});

describe('MapView - one map for every category', () => {
  it('keeps the same map while switching categories and while the new category loads', async () => {
    let resolveProvinces;
    global.fetch = jest.fn((path) =>
      path.includes('canada')
        ? new Promise((resolve) => {
            resolveProvinces = () => resolve(okResponse(PROVINCE_GEOJSON));
          })
        : Promise.resolve(okResponse(STATE_GEOJSON))
    );
    const category = renderStore(useSelectedPlaceCategory);
    const map = await renderReadyMapView();
    // The same container element throughout means the canvas never remounted.
    const canvas = screen.getByTestId('google-map-canvas');
    const mapElement = canvas.firstChild;
    expect(featureIds(map)).toEqual(['CA', 'NV']);

    category.set('canada-state');
    expect(screen.getByTestId('map-view-loading')).toBeInTheDocument();
    expect(screen.getByTestId('google-map-canvas')).toBe(canvas);
    expect(featureIds(map)).toEqual([]);

    await act(async () => resolveProvinces());
    expect(featureIds(map)).toEqual(['ON']);

    // The state boundaries are cached, so switching back needs no new fetch.
    category.set('us-state');
    expect(featureIds(map)).toEqual(['CA', 'NV']);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    expect(window.google.maps.Map).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('google-map-canvas')).toBe(canvas);
    expect(canvas.firstChild).toBe(mapElement);
  });
});

describe('MapView - overlay and clicks', () => {
  it('colors and lists visited and not visited places', async () => {
    renderStore(useVisitedPlaceIdsByCategory).set({
      ...emptyPlaceIdsByCategory(),
      'us-state': { CA: true },
    });
    const map = await renderReadyMapView();

    expect(fillColors(map)).toEqual({ CA: VISITED_FILL_COLOR, NV: NOT_VISITED_FILL_COLOR });
    expect(screen.getByTestId('visited-state-item-CA')).toHaveTextContent('California');
    expect(screen.getByTestId('not-visited-state-item-NV')).toHaveTextContent('Nevada');
  });

  it("stores a guest's click in the shared store and local storage without calling the API", async () => {
    const visited = renderStore(useVisitedPlaceIdsByCategory);
    const map = await renderReadyMapView();

    act(() => {
      map.data.trigger('click', { feature: featureFor(map, 'NV') });
    });

    expect(visited.get()['us-state']).toEqual({ NV: true });
    expect(
      JSON.parse(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY))['us-state']
    ).toEqual({ NV: true });
    expect(fillColors(map).NV).toBe(VISITED_FILL_COLOR);
    expect(screen.getByTestId('visited-state-item-NV')).toBeInTheDocument();
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(listVisitedPlaces).not.toHaveBeenCalled();
  });

  it('places the login prompt between the info panel and the lists', async () => {
    await renderReadyMapView();

    const children = Array.from(screen.getByTestId('map-view').children);
    const bannerIndex = children.indexOf(screen.getByTestId('login-prompt-banner'));
    expect(bannerIndex).toBeGreaterThan(children.indexOf(screen.getByTestId('state-info-panel')));
    expect(bannerIndex).toBeLessThan(children.indexOf(screen.getByTestId('visited-states-lists')));
  });
});

describe('MapView - signed-in visited places', () => {
  it('shows a load error with a retry that loads the places', async () => {
    renderStore(useSession).set(SESSION);
    listVisitedPlaces.mockRejectedValueOnce({ kind: 'FAILURE' }).mockResolvedValueOnce(['CA']);
    await renderReadyMapView();

    expect(await screen.findByTestId('visited-states-load-error')).toHaveTextContent(
      'Your visited places could not be loaded.'
    );
    expect(screen.queryByTestId('login-prompt-banner')).toBeNull();

    fireEvent.click(screen.getByText('Retry loading visited places'));

    expect(await screen.findByTestId('visited-state-item-CA')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-states-load-error')).toBeNull();
    expect(listVisitedPlaces).toHaveBeenCalledTimes(2);
    expect(listVisitedPlaces).toHaveBeenLastCalledWith(SESSION, 'us-state');
  });
});

describe('MapView - shared places (publicUsername)', () => {
  it.each([
    ['a guest', null],
    ['a signed-in viewer', SESSION],
  ])(
    "shows the shared places to %s, ignores map clicks and leaves the viewer's places alone",
    async (_label, session) => {
      renderStore(useSession).set(session);
      const visited = renderStore(useVisitedPlaceIdsByCategory);
      visited.set({ ...emptyPlaceIdsByCategory(), 'us-state': { NV: true } });
      listPublicVisitedPlaces.mockResolvedValue(['CA']);
      const map = await renderReadyMapView({ publicUsername: 'bob' });

      expect(await screen.findByTestId('visited-state-item-CA')).toBeInTheDocument();
      expect(screen.getByTestId('not-visited-state-item-NV')).toBeInTheDocument();
      expect(fillColors(map)).toEqual({ CA: VISITED_FILL_COLOR, NV: NOT_VISITED_FILL_COLOR });
      expect(listPublicVisitedPlaces).toHaveBeenCalledWith('bob', 'us-state');
      expect(screen.queryByTestId('login-prompt-banner')).toBeNull();

      act(() => {
        map.data.trigger('click', { feature: featureFor(map, 'CA') });
      });

      expect(fillColors(map).CA).toBe(VISITED_FILL_COLOR);
      expect(visited.get()['us-state']).toEqual({ NV: true });
      expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
      expect(saveVisitedPlace).not.toHaveBeenCalled();
      expect(listVisitedPlaces).not.toHaveBeenCalled();
    }
  );
});

describe('MapView - county mode', () => {
  const COUNTY_FEATURE_COLLECTION = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { placeId: '51059', name: 'Fairfax County' } }],
    stateBoundaries: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { id: 'VA-MD' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [-77, 38],
              [-78, 39],
            ],
          },
        },
      ],
    },
  };

  function countyResult(overrides) {
    return { status: 'ready', featureCollection: null, error: null, retry: jest.fn(), ...overrides };
  }

  it('recenters at zoom 5 with minZoom 5 for counties and restores minZoom 0 afterwards', async () => {
    mockCountyBoundaries = countyResult({ status: 'below-zoom' });
    const category = renderStore(useSelectedPlaceCategory);
    const map = await renderReadyMapView();
    expect(map.setOptions).toHaveBeenLastCalledWith({ minZoom: 0 });

    category.set('us-county');
    expect(map.setCenter).toHaveBeenCalledWith(COUNTY_INITIAL_CENTER);
    expect(map.setZoom).toHaveBeenCalledWith(5);
    expect(map.setOptions).toHaveBeenLastCalledWith({ minZoom: 5 });
    // Recentering has to happen before the minimum zoom clamps the view.
    expect(map.setZoom.mock.invocationCallOrder[0]).toBeLessThan(
      map.setOptions.mock.invocationCallOrder.at(-1)
    );

    category.set('us-state');
    expect(map.setOptions).toHaveBeenLastCalledWith({ minZoom: 0 });
    expect(window.google.maps.Map).toHaveBeenCalledTimes(1);
  });

  it('leaves a map that already shows county detail where it is', () => {
    const map = { getZoom: () => 7, setCenter: jest.fn(), setZoom: jest.fn() };

    focusCountyMapAtMinimumZoom(map);

    expect(map.setCenter).not.toHaveBeenCalled();
    expect(map.setZoom).not.toHaveBeenCalled();
  });

  it('names counties "Name, ST" and skips features without an id or a name', () => {
    expect(
      countyPlacesFromFeatureCollection({
        features: [
          { properties: { placeId: '51059', name: 'Fairfax County' } },
          { properties: { placeId: '06075', name: 'San Francisco County' } },
          { properties: { placeId: '06001' } },
          { properties: { name: 'Nameless' } },
        ],
      })
    ).toEqual([
      { placeId: '51059', name: 'Fairfax County, VA' },
      { placeId: '06075', name: 'San Francisco County, CA' },
    ]);
    expect(countyPlacesFromFeatureCollection(null)).toEqual([]);
  });

  it('draws the viewport counties and state outlines and names counties with their state', async () => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    mockCountyBoundaries = countyResult({ featureCollection: COUNTY_FEATURE_COLLECTION });
    const map = await renderReadyMapView();

    expect(featureIds(map)).toEqual(['51059']);
    expect(screen.getByTestId('not-visited-state-item-51059')).toHaveTextContent(
      'Fairfax County, VA'
    );
    expect(window.google.maps.Polyline).toHaveBeenCalledTimes(1);
    expect(window.google.maps.Polyline).toHaveBeenCalledWith(expect.objectContaining({ map }));

    const feature = featureFor(map, '51059');
    act(() => {
      map.data.trigger('mouseover', { feature });
    });
    expect(map.data.overrideStyle).toHaveBeenCalledWith(feature, HOVERED_COUNTY_STYLE);
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent(
      /Fairfax County, VA . Not visited/
    );
  });

  it.each([
    ['below-zoom', 'county-zoom-prompt', 'Zoom in to level 5 to view county boundaries.'],
    ['loading', 'county-boundaries-loading', 'Loading county boundaries'],
  ])('shows the %s county status', async (status, testId, text) => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    mockCountyBoundaries = countyResult({ status });
    await renderReadyMapView();

    expect(screen.getByTestId(testId)).toHaveTextContent(text);
  });

  it('shows the county load error with a retry', async () => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    mockCountyBoundaries = countyResult({ status: 'error', error: 'County service unavailable.' });
    await renderReadyMapView();

    expect(screen.getByTestId('county-boundaries-load-error')).toHaveTextContent(
      'County service unavailable.'
    );
    fireEvent.click(screen.getByText('Retry loading county boundaries'));
    expect(mockCountyBoundaries.retry).toHaveBeenCalledTimes(1);
  });
});
