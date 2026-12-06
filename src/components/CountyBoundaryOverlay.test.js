import React from 'react';
import { act, render, screen } from '@testing-library/react';

import { CountyBoundaryOverlay } from './CountyBoundaryOverlay';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';
import {
  DEFAULT_COUNTY_FILL_OPACITY,
  HOVERED_COUNTY_FILL_OPACITY,
} from './CountyBoundaryOverlay';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';
import {
  useInfoPanelPlaceId,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
} from '../state/sharedState';

const COUNTY_FEATURE_COLLECTION = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { placeId: '06075', name: 'San Francisco County' },
      geometry: { type: 'Polygon', coordinates: [[[-123, 37], [-122, 37], [-122, 38], [-123, 37]]] },
    },
  ],
};

const OTHER_COUNTY_FEATURE_COLLECTION = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { placeId: '06001', name: 'Alameda County' },
      geometry: { type: 'Polygon', coordinates: [[[-122, 37], [-121, 37], [-121, 38], [-122, 37]]] },
    },
  ],
};

function createFeature(properties) {
  return { getProperty: (name) => properties[name] };
}

function createMap() {
  const listeners = {};
  const listenerHandles = [];
  const feature = createFeature({ placeId: '06075' });
  const data = {
    addGeoJson: jest.fn((featureCollection) =>
      featureCollection.features.map((geoJsonFeature) => createFeature(geoJsonFeature.properties))
    ),
    addListener: jest.fn((event, callback) => {
      listeners[event] = callback;
      const handle = { event, remove: jest.fn() };
      listenerHandles.push(handle);
      return handle;
    }),
    remove: jest.fn(),
    setStyle: jest.fn(),
    overrideStyle: jest.fn(),
    revertStyle: jest.fn(),
  };
  return {
    data,
    listenerHandles,
    trigger(event, eventFeature = feature) {
      listeners[event]({ feature: eventFeature });
    },
    feature,
  };
}

function InfoPanelProbe() {
  const [infoPanelPlaceId] = useInfoPanelPlaceId();
  return <div data-testid="info-panel-place-id">{infoPanelPlaceId ?? 'none'}</div>;
}

function renderOverlay(props) {
  return render(
    <>
      <CountyBoundaryOverlay {...props} />
      <InfoPanelProbe />
    </>
  );
}

function latestStyleFunction(map) {
  return map.data.setStyle.mock.calls.at(-1)[0];
}

// The shared-state hooks are module-scoped, so seed them before rendering (a
// harness that is mounted and unmounted first, so the overlay under test
// starts from these values) and put them back to their defaults around
// every test.
function seedSharedState({
  selectedPlaceCategory = 'us-state',
  visitedPlaceIdsByCategory = emptyVisitedPlaceIds(),
} = {}) {
  function Harness() {
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
    React.useEffect(() => {
      setSelectedPlaceCategory(selectedPlaceCategory);
      setVisitedPlaceIdsByCategory(visitedPlaceIdsByCategory);
      setInfoPanelPlaceId(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  const { unmount } = render(<Harness />);
  unmount();
}

beforeEach(() => {
  seedSharedState();
});

afterEach(() => {
  delete window.matchMedia;
  seedSharedState();
});

describe('CountyBoundaryOverlay', () => {
  it('uses Data-layer GeoJSON, styles visited counties, and prevents mutations on a public map', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    const { rerender } = render(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        onCountyBoundaryClick={onCountyBoundaryClick}
        visitedPlaceIdsOverride={{ '06075': true }}
      />
    );

    expect(map.data.addGeoJson).toHaveBeenCalledWith(COUNTY_FEATURE_COLLECTION);
    expect(map.data.addListener.mock.calls.map(([name]) => name)).toEqual(
      expect.arrayContaining(['click', 'mouseover', 'mouseout'])
    );
    const style = latestStyleFunction(map);
    expect(style(map.feature).fillColor).toBe(VISITED_FILL_COLOR);

    act(() => map.trigger('click'));
    expect(onCountyBoundaryClick).toHaveBeenCalledWith('06075');

    rerender(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        onCountyBoundaryClick={onCountyBoundaryClick}
        readOnly
        visitedPlaceIdsOverride={{}}
      />
    );
    const publicStyle = latestStyleFunction(map);
    expect(publicStyle(map.feature).fillColor).toBe(NOT_VISITED_FILL_COLOR);

    act(() => map.trigger('click'));
    expect(onCountyBoundaryClick).toHaveBeenCalledTimes(1);
  });

  it('ignores a click on a feature without a placeId', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    renderOverlay({
      map,
      featureCollection: COUNTY_FEATURE_COLLECTION,
      onCountyBoundaryClick,
    });

    act(() => map.trigger('click', createFeature({ name: 'No id' })));

    expect(onCountyBoundaryClick).not.toHaveBeenCalled();
    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('none');
  });

  it('does nothing, and does not throw, when the map has no Data layer', () => {
    expect(() => renderOverlay({ map: null, featureCollection: COUNTY_FEATURE_COLLECTION })).not.toThrow();
    expect(() => renderOverlay({ map: {}, featureCollection: COUNTY_FEATURE_COLLECTION })).not.toThrow();
    expect(() =>
      renderOverlay({ map: { data: {} }, featureCollection: COUNTY_FEATURE_COLLECTION })
    ).not.toThrow();
  });
});

describe('CountyBoundaryOverlay data lifecycle', () => {
  it('recolors counties when the visited places change without re-adding the GeoJSON', () => {
    const map = createMap();
    const { rerender } = render(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        visitedPlaceIdsOverride={{}}
      />
    );
    expect(latestStyleFunction(map)(map.feature).fillColor).toBe(NOT_VISITED_FILL_COLOR);

    rerender(
      <CountyBoundaryOverlay
        map={map}
        featureCollection={COUNTY_FEATURE_COLLECTION}
        visitedPlaceIdsOverride={{ '06075': true }}
      />
    );

    expect(latestStyleFunction(map)(map.feature).fillColor).toBe(VISITED_FILL_COLOR);
    expect(map.data.addGeoJson).toHaveBeenCalledTimes(1);
    expect(map.data.remove).not.toHaveBeenCalled();
  });

  it('colors counties from the selected category slice of the shared visited store', () => {
    seedSharedState({
      selectedPlaceCategory: 'us-county',
      visitedPlaceIdsByCategory: {
        ...emptyVisitedPlaceIds(),
        'us-county': { '06075': true },
        'us-state': { '06001': true },
      },
    });
    const map = createMap();

    render(<CountyBoundaryOverlay map={map} featureCollection={COUNTY_FEATURE_COLLECTION} />);
    expect(latestStyleFunction(map)(map.feature).fillColor).toBe(VISITED_FILL_COLOR);
    expect(latestStyleFunction(map)(createFeature({ placeId: '06001' })).fillColor).toBe(
      NOT_VISITED_FILL_COLOR
    );
  });

  it('removes the old features and adds the new GeoJSON when the feature collection changes, keeping the same listeners', () => {
    const map = createMap();
    const { rerender } = render(
      <CountyBoundaryOverlay map={map} featureCollection={COUNTY_FEATURE_COLLECTION} />
    );
    const [firstFeature] = map.data.addGeoJson.mock.results[0].value;
    expect(map.data.addListener).toHaveBeenCalledTimes(3);

    rerender(
      <CountyBoundaryOverlay map={map} featureCollection={OTHER_COUNTY_FEATURE_COLLECTION} />
    );

    expect(map.data.remove).toHaveBeenCalledTimes(1);
    expect(map.data.remove).toHaveBeenCalledWith(firstFeature);
    expect(map.data.addGeoJson).toHaveBeenCalledTimes(2);
    expect(map.data.addGeoJson).toHaveBeenLastCalledWith(OTHER_COUNTY_FEATURE_COLLECTION);
    expect(map.data.addListener).toHaveBeenCalledTimes(3);
    map.listenerHandles.forEach((handle) => expect(handle.remove).not.toHaveBeenCalled());
  });

  it('adds no GeoJSON while there is no feature collection', () => {
    const map = createMap();

    render(<CountyBoundaryOverlay map={map} featureCollection={null} />);

    expect(map.data.addGeoJson).not.toHaveBeenCalled();
  });

  it('removes its features, listeners and style when unmounted', () => {
    const map = createMap();
    const { unmount } = render(
      <CountyBoundaryOverlay map={map} featureCollection={COUNTY_FEATURE_COLLECTION} />
    );
    const addedFeatures = map.data.addGeoJson.mock.results[0].value;
    expect(map.listenerHandles.map((handle) => handle.event).sort()).toEqual([
      'click',
      'mouseout',
      'mouseover',
    ]);

    unmount();

    map.listenerHandles.forEach((handle) => expect(handle.remove).toHaveBeenCalledTimes(1));
    addedFeatures.forEach((feature) => expect(map.data.remove).toHaveBeenCalledWith(feature));
    expect(map.data.revertStyle).toHaveBeenCalled();
    expect(map.data.setStyle).toHaveBeenLastCalledWith(null);
  });
});

describe('CountyBoundaryOverlay hover', () => {
  it('makes the hovered county less transparent and restores it on mouseout', () => {
    const map = createMap();
    renderOverlay({ map, featureCollection: COUNTY_FEATURE_COLLECTION });

    const baseStyle = latestStyleFunction(map)(map.feature);
    expect(baseStyle.fillOpacity).toBe(DEFAULT_COUNTY_FILL_OPACITY);
    expect(HOVERED_COUNTY_FILL_OPACITY).toBeGreaterThan(baseStyle.fillOpacity);

    act(() => map.trigger('mouseover'));
    expect(map.data.overrideStyle).toHaveBeenCalledWith(map.feature, {
      fillOpacity: HOVERED_COUNTY_FILL_OPACITY,
    });

    act(() => map.trigger('mouseout'));
    expect(map.data.revertStyle).toHaveBeenCalledWith(map.feature);
  });

  it('sets the info panel place on mouseover and clears it on mouseout', () => {
    const map = createMap();
    renderOverlay({ map, featureCollection: COUNTY_FEATURE_COLLECTION });

    act(() => map.trigger('mouseover'));
    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('06075');

    act(() => map.trigger('mouseout'));
    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('none');
  });

  it('does not set the info panel or the hover style on a click for a hover-capable device', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    renderOverlay({ map, featureCollection: COUNTY_FEATURE_COLLECTION, onCountyBoundaryClick });

    act(() => map.trigger('click'));

    expect(onCountyBoundaryClick).toHaveBeenCalledWith('06075');
    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('none');
    expect(map.data.overrideStyle).not.toHaveBeenCalled();
  });
});

describe('CountyBoundaryOverlay on a touch-only device', () => {
  beforeEach(() => {
    window.matchMedia = jest.fn(() => ({ matches: false }));
  });

  it('sets the info panel place from a click and still reports the click', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    renderOverlay({ map, featureCollection: COUNTY_FEATURE_COLLECTION, onCountyBoundaryClick });

    act(() => map.trigger('click'));

    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('06075');
    expect(onCountyBoundaryClick).toHaveBeenCalledWith('06075');
  });

  it('sets the info panel place from a click but does not report it on a read-only map', () => {
    const map = createMap();
    const onCountyBoundaryClick = jest.fn();
    renderOverlay({
      map,
      featureCollection: COUNTY_FEATURE_COLLECTION,
      onCountyBoundaryClick,
      readOnly: true,
    });

    act(() => map.trigger('click'));

    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('06075');
    expect(onCountyBoundaryClick).not.toHaveBeenCalled();
  });

  it('ignores hover events', () => {
    const map = createMap();
    renderOverlay({ map, featureCollection: COUNTY_FEATURE_COLLECTION });

    act(() => map.trigger('mouseover'));

    expect(map.data.overrideStyle).not.toHaveBeenCalled();
    expect(screen.getByTestId('info-panel-place-id')).toHaveTextContent('none');

    act(() => map.trigger('mouseout'));

    expect(map.data.revertStyle).not.toHaveBeenCalledWith(map.feature);
  });
});
