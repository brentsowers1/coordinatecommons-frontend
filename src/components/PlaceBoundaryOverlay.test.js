import { act, render, renderHook } from '@testing-library/react';

import { HOVERED_STYLE, PlaceBoundaryOverlay } from './PlaceBoundaryOverlay';
import { NOT_VISITED_FILL_COLOR, VISITED_FILL_COLOR } from './resolveFillColor';
import { useInfoPanelPlaceId } from '../state/sharedState';

function featureCollectionOf(...placeIds) {
  return {
    type: 'FeatureCollection',
    features: placeIds.map((placeId) => ({
      type: 'Feature',
      geometry: null,
      properties: { placeId },
    })),
  };
}

// A stand-in for google.maps.Map with just the Data layer methods the overlay
// uses. `features` holds the features currently on the layer.
function createFakeMap() {
  const listeners = {};
  const features = [];
  const overrides = new Map();
  const data = {
    addGeoJson: jest.fn(({ features: added }) => {
      const created = added.map(({ properties }) => ({
        getProperty: (name) => properties[name],
      }));
      features.push(...created);
      return created;
    }),
    remove: jest.fn((feature) => features.splice(features.indexOf(feature), 1)),
    setStyle: jest.fn(),
    overrideStyle: jest.fn((feature, style) => overrides.set(feature, style)),
    revertStyle: jest.fn((feature) => {
      if (feature) {
        overrides.delete(feature);
      } else {
        overrides.clear();
      }
    }),
    addListener: jest.fn((eventName, handler) => {
      listeners[eventName] = handler;
      return { remove: () => delete listeners[eventName] };
    }),
  };
  const fillColorOf = (placeId) => {
    const feature = features.find((candidate) => candidate.getProperty('placeId') === placeId);
    const style = data.setStyle.mock.calls.at(-1)[0];
    return (overrides.get(feature) || style(feature)).fillColor;
  };
  return {
    map: { data },
    features,
    placeIds: () => features.map((feature) => feature.getProperty('placeId')),
    fillColorOf,
    trigger: (eventName, feature) => act(() => listeners[eventName]({ feature })),
  };
}

let infoPanel;

function setHoverCapable(matches) {
  window.matchMedia = jest.fn(() => ({ matches }));
}

beforeEach(() => {
  infoPanel = renderHook(() => useInfoPanelPlaceId()).result;
  act(() => infoPanel.current[1](null));
  setHoverCapable(true);
});

afterEach(() => {
  delete window.matchMedia;
});

describe('PlaceBoundaryOverlay', () => {
  it('adds the features and removes them on change and unmount', () => {
    const fake = createFakeMap();
    const { rerender, unmount } = render(
      <PlaceBoundaryOverlay map={fake.map} featureCollection={featureCollectionOf('06', '32')} />
    );
    expect(fake.placeIds()).toEqual(['06', '32']);

    rerender(<PlaceBoundaryOverlay map={fake.map} featureCollection={featureCollectionOf('48')} />);
    expect(fake.placeIds()).toEqual(['48']);

    unmount();
    expect(fake.placeIds()).toEqual([]);
  });

  it('colors places by visited status and recolors when visitedPlaceIds changes', () => {
    const fake = createFakeMap();
    const featureCollection = featureCollectionOf('06', '32');
    const { rerender } = render(
      <PlaceBoundaryOverlay
        map={fake.map}
        featureCollection={featureCollection}
        visitedPlaceIds={{ '06': true }}
      />
    );
    expect(fake.fillColorOf('06')).toBe(VISITED_FILL_COLOR);
    expect(fake.fillColorOf('32')).toBe(NOT_VISITED_FILL_COLOR);

    rerender(
      <PlaceBoundaryOverlay
        map={fake.map}
        featureCollection={featureCollection}
        visitedPlaceIds={{ '32': true }}
      />
    );
    expect(fake.fillColorOf('06')).toBe(NOT_VISITED_FILL_COLOR);
    expect(fake.fillColorOf('32')).toBe(VISITED_FILL_COLOR);
  });

  it('draws fills without an outline', () => {
    const fake = createFakeMap();
    render(<PlaceBoundaryOverlay map={fake.map} featureCollection={featureCollectionOf('06')} />);
    const style = fake.map.data.setStyle.mock.calls.at(-1)[0](fake.features[0]);

    expect(style).toMatchObject({ fillOpacity: 0.5, strokeWeight: 0, clickable: true });
  });

  it('highlights the hovered place by fill opacity only and shows it in the info panel', () => {
    const fake = createFakeMap();
    render(<PlaceBoundaryOverlay map={fake.map} featureCollection={featureCollectionOf('06075')} />);
    const [feature] = fake.features;

    fake.trigger('mouseover', feature);
    expect(fake.map.data.overrideStyle).toHaveBeenCalledWith(feature, HOVERED_STYLE);
    expect(HOVERED_STYLE).toEqual({ fillOpacity: 0.7 });
    expect(infoPanel.current[0]).toBe('06075');

    fake.trigger('mouseout', feature);
    expect(fake.map.data.revertStyle).toHaveBeenCalledWith(feature);
    expect(infoPanel.current[0]).toBeNull();
  });

  it('calls onPlaceClick for a clicked place unless read-only', () => {
    const fake = createFakeMap();
    const onPlaceClick = jest.fn();
    const featureCollection = featureCollectionOf('06');
    const { rerender } = render(
      <PlaceBoundaryOverlay
        map={fake.map}
        featureCollection={featureCollection}
        onPlaceClick={onPlaceClick}
      />
    );

    fake.trigger('click', fake.features[0]);
    expect(onPlaceClick).toHaveBeenCalledWith('06');

    rerender(
      <PlaceBoundaryOverlay
        map={fake.map}
        featureCollection={featureCollection}
        onPlaceClick={onPlaceClick}
        readOnly
      />
    );
    fake.trigger('click', fake.features[0]);
    expect(onPlaceClick).toHaveBeenCalledTimes(1);
  });

  it('shows a tapped place in the info panel on touch-only devices instead of on hover', () => {
    setHoverCapable(false);
    const fake = createFakeMap();
    render(
      <PlaceBoundaryOverlay map={fake.map} featureCollection={featureCollectionOf('06')} readOnly />
    );
    const [feature] = fake.features;

    fake.trigger('mouseover', feature);
    expect(fake.map.data.overrideStyle).not.toHaveBeenCalled();
    expect(infoPanel.current[0]).toBeNull();

    fake.trigger('click', feature);
    expect(infoPanel.current[0]).toBe('06');
  });
});
