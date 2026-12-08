// A signed-out visitor's map clicks are kept in this browser and are back on
// the map after a page reload.
//
// Each "page load" requires the app modules in a fresh module registry, so
// the shared store is created again from local storage, as it is in the
// browser. React is part of that registry, so these tests render with the
// fresh copy's createRoot and act instead of Testing Library.

import { GUEST_VISITED_PLACES_STORAGE_KEY } from '../state/guestVisitedPlacesStorage';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';

jest.mock('../services/visitRecordApiClient', () => ({
  listVisitedPlaces: jest.fn(),
  saveVisitedPlace: jest.fn(),
}));

const FEATURE_COLLECTION = {
  type: 'FeatureCollection',
  features: ['CA', 'NV'].map((placeId) => ({
    type: 'Feature',
    geometry: null,
    properties: { placeId, name: placeId },
  })),
};

// A map with just enough of the Google Maps Data layer for
// PlaceBoundaryOverlay: features, the style function and the click listener.
function makeFakeMap() {
  const listeners = {};
  let features = [];
  let style = {};
  const data = {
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
      listeners[eventName] = handler;
      return { remove: () => delete listeners[eventName] };
    },
  };
  const featureFor = (placeId) =>
    features.find((feature) => feature.getProperty('placeId') === placeId);
  return {
    data,
    click: (placeId) => listeners.click({ feature: featureFor(placeId) }),
    fillColorOf: (placeId) => style(featureFor(placeId)).fillColor,
  };
}

// Loads the app modules as a page load does and shows the US state map.
function loadPageWithGuestMap(map) {
  let modules;
  jest.isolateModules(() => {
    modules = {
      React: require('react'),
      createRoot: require('react-dom/client').createRoot,
      PlaceBoundaryOverlay: require('./PlaceBoundaryOverlay').PlaceBoundaryOverlay,
      SessionActionsProvider: require('../state/session').SessionActionsProvider,
      usePlaceVisitToggle: require('../state/visitedPlaces').usePlaceVisitToggle,
      useVisitedPlaceIdsByCategory: require('../state/sharedState').useVisitedPlaceIdsByCategory,
    };
  });
  const {
    React,
    createRoot,
    PlaceBoundaryOverlay,
    SessionActionsProvider,
    usePlaceVisitToggle,
    useVisitedPlaceIdsByCategory,
  } = modules;

  function GuestStateMap() {
    const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const handlePlaceClick = usePlaceVisitToggle('us-state');
    return React.createElement(PlaceBoundaryOverlay, {
      map,
      featureCollection: FEATURE_COLLECTION,
      visitedPlaceIds: visitedPlaceIdsByCategory['us-state'],
      onPlaceClick: handlePlaceClick,
    });
  }

  const root = createRoot(document.createElement('div'));
  React.act(() =>
    root.render(
      React.createElement(
        SessionActionsProvider,
        null,
        React.createElement(GuestStateMap)
      )
    )
  );
  return {
    click: (placeId) => React.act(() => map.click(placeId)),
    unload: () => React.act(() => root.unmount()),
  };
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('guest marks across a page reload (integration)', () => {
  it('shows the places a guest marked before the reload as visited on the new map', () => {
    const firstMap = makeFakeMap();
    const firstPage = loadPageWithGuestMap(firstMap);
    firstPage.click('CA');
    expect(firstMap.fillColorOf('CA')).toBe(VISITED_FILL_COLOR);
    firstPage.unload();

    const secondMap = makeFakeMap();
    const secondPage = loadPageWithGuestMap(secondMap);

    expect(secondMap.fillColorOf('CA')).toBe(VISITED_FILL_COLOR);
    expect(secondMap.fillColorOf('NV')).toBe(NOT_VISITED_FILL_COLOR);

    // A click after the reload adds to the stored marks instead of replacing them.
    secondPage.click('NV');
    expect(
      JSON.parse(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY))['us-state']
    ).toEqual({ CA: true, NV: true });
    secondPage.unload();
  });
});
