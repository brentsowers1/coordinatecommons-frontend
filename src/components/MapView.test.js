// Tests for MapView: Maps script loading, the boundary loading states, the
// single persistent map, the fill and border overlays, map clicks, the
// category minimum zoom and lists, and the read-only view of another user's
// places.
//
// The Google Maps API is replaced by a fake `window.google.maps` whose Map has
// a fake Data layer. The viewport boundary loader is replaced by fixed results
// per category (its own behavior is tested in useViewportPlaceBoundaries.test.js).
// useGoogleMapsLoader and the shared stores are module-level, so they are
// reset before every test.
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';

import { MINIMUM_ZOOM_CENTER, MapView, applyMinimumZoom } from './MapView';
import { GOOGLE_MAPS_SCRIPT_ID, useGoogleMapsLoader } from './useGoogleMapsLoader';
import { HOVERED_STYLE } from './PlaceBoundaryOverlay';
import { PARENT_BORDER_STROKE_WEIGHT } from './BoundaryLineOverlay';
import { SessionActionsProvider } from '../state/session';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';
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

jest.mock('../data/placeCatalogs', () => {
  const catalogs = {
    'us-state': require('../data/catalogs/generated/us-state-places.json'),
    'us-county': require('../data/catalogs/generated/us-county-places.json'),
    country: require('../data/catalogs/generated/country-places.json'),
  };
  return {
    usePlaceCatalog: (placeCategory) => ({
      placeCategory,
      status: 'ready',
      places: catalogs[placeCategory],
    }),
  };
});

// The loader result per category; replaced by individual tests.
let mockBoundaries;
jest.mock('../state/useViewportPlaceBoundaries', () => ({
  ...jest.requireActual('../state/useViewportPlaceBoundaries'),
  useViewportPlaceBoundaries: (_map, placeCategory) => mockBoundaries[placeCategory],
}));

const SESSION = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 3600000 };

// The fake map's initial bounds.
const MAP_BOUNDS = { west: -10, south: -10, east: 10, north: 10 };

/**
 * A response whose place at index i is a half-degree square with its
 * south-west corner at (i, 0), so the first ten are inside MAP_BOUNDS.
 */
function boundaryResponse(placeIds, borders = []) {
  return {
    type: 'FeatureCollection',
    features: placeIds.map((placeId, index) => ({
      type: 'Feature',
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [index, 0],
              [index + 0.5, 0],
              [index + 0.5, 0.5],
              [index, 0],
            ],
          ],
        ],
      },
      properties: { placeId },
    })),
    borders: {
      type: 'FeatureCollection',
      features: borders.map(([placeIds, parentBorder]) => ({
        type: 'Feature',
        geometry: null,
        properties: { placeIds, parentBorder },
      })),
    },
    metadata: { minimumZoom: 0, maximumZoom: 18, coverage: null },
  };
}

function ready(featureCollection) {
  return { status: 'ready', featureCollection, retry: jest.fn() };
}

function defaultBoundaries() {
  return {
    'us-state': ready(boundaryResponse(['06', '32'], [[['06', '32'], false]])),
    'us-county': ready(
      boundaryResponse(['51059', '24031'], [[['51059', '24031'], true], [['51059'], false]])
    ),
    country: ready(boundaryResponse(['FRA'])),
  };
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
  const listeners = [];
  const map = {
    data: createFakeDataLayer(),
    // Replaced by tests that move the map, followed by trigger('idle').
    bounds: MAP_BOUNDS,
    getBounds: () => ({
      getNorthEast: () => ({ lat: () => map.bounds.north, lng: () => map.bounds.east }),
      getSouthWest: () => ({ lat: () => map.bounds.south, lng: () => map.bounds.west }),
    }),
    getZoom: jest.fn(() => currentZoom),
    setZoom: jest.fn((nextZoom) => {
      currentZoom = nextZoom;
    }),
    setCenter: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn((eventName, handler) => {
      const listener = { eventName, handler };
      listeners.push(listener);
      return { remove: jest.fn(() => listeners.splice(listeners.indexOf(listener), 1)) };
    }),
    trigger: (eventName) =>
      listeners.filter((listener) => listener.eventName === eventName).forEach(({ handler }) => handler()),
  };
  return map;
}

// Border line layers created by BoundaryLineOverlay, newest last.
let lineLayers;

function installGoogleMaps({ importLibrary = jest.fn().mockResolvedValue({}) } = {}) {
  const maps = {
    importLibrary,
    Map: jest.fn(function FakeMap(element, options) {
      return createFakeMap(options);
    }),
    Data: jest.fn(function FakeData({ style }) {
      const layer = createFakeDataLayer();
      layer.style = style;
      layer.setMap = jest.fn((map) => {
        layer.map = map;
      });
      lineLayers.push(layer);
      return layer;
    }),
  };
  window.google = { maps };
  return maps;
}

const featureIds = (layer) => layer.features.map((feature) => feature.getProperty('placeId'));
const featureFor = (map, placeId) =>
  map.data.features.find((feature) => feature.getProperty('placeId') === placeId);
const fillColors = (map) =>
  Object.fromEntries(
    map.data.features.map((feature) => [
      feature.getProperty('placeId'),
      map.data.style(feature).fillColor,
    ])
  );
const drawnLineLayer = () => lineLayers.find((layer) => layer.map);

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

/** Renders MapView with the Maps API ready. */
async function renderReadyMapView(props = {}) {
  const maps = installGoogleMaps();
  renderMapView(<MapView {...props} />);
  await finishMapScriptLoad();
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

beforeEach(() => {
  window.localStorage.clear();
  mockBoundaries = defaultBoundaries();
  lineLayers = [];
  [listVisitedPlaces, listPublicVisitedPlaces, saveVisitedPlace].forEach((mock) => mock.mockReset());
  resetSharedState();
  restartGoogleMapsLoader();
});

afterEach(() => {
  delete window.google;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((tag) => tag.remove());
});

describe('MapView - Maps script', () => {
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

describe('MapView - boundary status', () => {
  it.each([
    ['us-state', 'Loading state boundaries'],
    ['us-county', 'Loading county boundaries'],
    ['country', 'Loading country boundaries'],
  ])('names the %s noun while its boundaries load, alongside the map', async (placeCategory, text) => {
    renderStore(useSelectedPlaceCategory).set(placeCategory);
    mockBoundaries[placeCategory] = { status: 'loading', featureCollection: null, retry: jest.fn() };
    const map = await renderReadyMapView();

    expect(screen.getByTestId('boundaries-loading')).toHaveTextContent(text);
    expect(screen.getByTestId('google-map-canvas')).toBeInTheDocument();
    expect(featureIds(map.data)).toEqual([]);
  });

  it('shows the boundary load error with a retry, keeping the boundaries already shown', async () => {
    renderStore(useSelectedPlaceCategory).set('country');
    mockBoundaries.country = { ...ready(boundaryResponse(['FRA'])), status: 'error' };
    const map = await renderReadyMapView();

    expect(screen.getByTestId('boundaries-load-error')).toHaveTextContent(
      'Country boundaries could not be loaded.'
    );
    expect(featureIds(map.data)).toEqual(['FRA']);
    fireEvent.click(screen.getByText('Retry loading country boundaries'));
    expect(mockBoundaries.country.retry).toHaveBeenCalledTimes(1);
  });

  it('shows the zoom prompt below the category minimum zoom', async () => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    mockBoundaries['us-county'] = { status: 'below-zoom', featureCollection: null, retry: jest.fn() };
    await renderReadyMapView();

    expect(screen.getByTestId('boundaries-zoom-prompt')).toHaveTextContent(
      'Zoom in to level 5 to view county boundaries.'
    );
  });
});

describe('MapView - one map for every category', () => {
  it('keeps the same map while switching categories and draws only the selected category', async () => {
    const category = renderStore(useSelectedPlaceCategory);
    const map = await renderReadyMapView();
    // The same container element throughout means the canvas never remounted.
    const canvas = screen.getByTestId('google-map-canvas');
    const mapElement = canvas.firstChild;
    expect(featureIds(map.data)).toEqual(['06', '32']);

    category.set('country');
    expect(featureIds(map.data)).toEqual(['FRA']);
    expect(drawnLineLayer().features).toHaveLength(0);

    category.set('us-state');
    expect(featureIds(map.data)).toEqual(['06', '32']);
    expect(drawnLineLayer().features).toHaveLength(1);

    expect(window.google.maps.Map).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('google-map-canvas')).toBe(canvas);
    expect(canvas.firstChild).toBe(mapElement);
  });
});

describe('MapView - overlays and clicks', () => {
  it('colors the drawn places and lists the ones on screen by visited status', async () => {
    renderStore(useVisitedPlaceIdsByCategory).set({
      ...emptyPlaceIdsByCategory(),
      'us-state': { '06': true },
    });
    const map = await renderReadyMapView();

    expect(fillColors(map)).toEqual({ '06': VISITED_FILL_COLOR, '32': NOT_VISITED_FILL_COLOR });
    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent('1 of 2 states on screen visited (50.0%)');
    expect(screen.getByTestId('visited-state-item-06')).toHaveTextContent('California');
    expect(screen.getByTestId('not-visited-state-item-32')).toHaveTextContent('Nevada');
    expect(screen.getByTestId('not-visited-states-list').children).toHaveLength(1);
  });

  it('updates the lists when the map moves, leaving out drawn places off screen', async () => {
    const map = await renderReadyMapView();
    expect(screen.getByTestId('not-visited-state-item-06')).toBeInTheDocument();

    // California's square is at longitudes 0 to 0.5, Nevada's at 1 to 1.5.
    map.bounds = { ...MAP_BOUNDS, west: 0.75 };
    act(() => map.trigger('idle'));

    expect(featureIds(map.data)).toEqual(['06', '32']);
    expect(screen.queryByTestId('not-visited-state-item-06')).toBeNull();
    expect(screen.getByTestId('not-visited-state-item-32')).toBeInTheDocument();
    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent('0 of 1 state on screen visited (0.0%)');
  });

  it('shows no lists until boundaries are loaded', async () => {
    mockBoundaries['us-state'] = { status: 'loading', featureCollection: null, retry: jest.fn() };
    await renderReadyMapView();

    expect(screen.queryByTestId('visited-states-lists')).toBeNull();
  });

  it('draws the response borders on a separate line layer, thicker for parent borders', async () => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    const map = await renderReadyMapView();

    const layer = drawnLineLayer();
    expect(layer.map).toBe(map);
    expect(layer.features.map((feature) => layer.style(feature).strokeWeight)).toEqual([
      PARENT_BORDER_STROKE_WEIGHT,
      1,
    ]);
  });

  it("stores a guest's click in the shared store and local storage without calling the API", async () => {
    const visited = renderStore(useVisitedPlaceIdsByCategory);
    const map = await renderReadyMapView();

    act(() => {
      map.data.trigger('click', { feature: featureFor(map, '32') });
    });

    expect(visited.get()['us-state']).toEqual({ '32': true });
    expect(
      JSON.parse(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY))['us-state']
    ).toEqual({ '32': true });
    expect(fillColors(map)['32']).toBe(VISITED_FILL_COLOR);
    expect(screen.getByTestId('visited-state-item-32')).toBeInTheDocument();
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
    listVisitedPlaces.mockRejectedValueOnce({ kind: 'FAILURE' }).mockResolvedValueOnce(['06']);
    await renderReadyMapView();

    expect(await screen.findByTestId('visited-states-load-error')).toHaveTextContent(
      'Your visited places could not be loaded.'
    );
    expect(screen.queryByTestId('login-prompt-banner')).toBeNull();

    fireEvent.click(screen.getByText('Retry loading visited places'));

    expect(await screen.findByTestId('visited-state-item-06')).toBeInTheDocument();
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
      visited.set({ ...emptyPlaceIdsByCategory(), 'us-state': { '32': true } });
      listPublicVisitedPlaces.mockResolvedValue(['06']);
      const map = await renderReadyMapView({ publicUsername: 'bob' });

      expect(await screen.findByTestId('visited-state-item-06')).toBeInTheDocument();
      expect(screen.getByTestId('not-visited-state-item-32')).toBeInTheDocument();
      expect(fillColors(map)).toEqual({ '06': VISITED_FILL_COLOR, '32': NOT_VISITED_FILL_COLOR });
      expect(listPublicVisitedPlaces).toHaveBeenCalledWith('bob', 'us-state');
      expect(screen.queryByTestId('login-prompt-banner')).toBeNull();

      act(() => {
        map.data.trigger('click', { feature: featureFor(map, '06') });
      });

      expect(fillColors(map)['06']).toBe(VISITED_FILL_COLOR);
      expect(visited.get()['us-state']).toEqual({ '32': true });
      expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
      expect(saveVisitedPlace).not.toHaveBeenCalled();
      expect(listVisitedPlaces).not.toHaveBeenCalled();
    }
  );
});

describe('MapView - county map', () => {
  it('recenters at zoom 5 with minZoom 5 for counties and restores minZoom 0 afterwards', async () => {
    const category = renderStore(useSelectedPlaceCategory);
    const map = await renderReadyMapView();
    expect(map.setOptions).toHaveBeenLastCalledWith({ minZoom: 0 });

    category.set('us-county');
    expect(map.setCenter).toHaveBeenCalledWith(MINIMUM_ZOOM_CENTER);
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

  it('leaves a map that is already zoomed in far enough where it is', () => {
    const map = { getZoom: () => 7, setCenter: jest.fn(), setZoom: jest.fn(), setOptions: jest.fn() };

    applyMinimumZoom(map, 5);

    expect(map.setCenter).not.toHaveBeenCalled();
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.setOptions).toHaveBeenCalledWith({ minZoom: 5 });
  });

  it('lists the counties on screen, names them with their state, and highlights on hover', async () => {
    renderStore(useSelectedPlaceCategory).set('us-county');
    const map = await renderReadyMapView();

    expect(featureIds(map.data)).toEqual(['51059', '24031']);
    expect(screen.getByTestId('not-visited-states-list').children).toHaveLength(2);
    expect(screen.getByTestId('not-visited-state-item-51059')).toHaveTextContent(
      'Fairfax County, VA'
    );
    expect(screen.getByTestId('not-visited-state-item-24031')).toHaveTextContent(
      'Montgomery County, MD'
    );

    const feature = featureFor(map, '51059');
    act(() => {
      map.data.trigger('mouseover', { feature });
    });
    expect(map.data.overrideStyle).toHaveBeenCalledWith(feature, HOVERED_STYLE);
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent(
      /Fairfax County, VA . Not visited/
    );
  });
});
