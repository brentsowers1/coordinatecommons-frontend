import { render } from '@testing-library/react';

import {
  BORDER_STROKE_WEIGHT,
  BoundaryLineOverlay,
  PARENT_BORDER_STROKE_WEIGHT,
} from './BoundaryLineOverlay';

function bordersOf(...lines) {
  return {
    type: 'FeatureCollection',
    features: lines.map(([placeIds, parentBorder]) => ({
      type: 'Feature',
      properties: { placeIds, parentBorder },
      geometry: { type: 'MultiLineString', coordinates: [] },
    })),
  };
}

const BORDERS = bordersOf([['06001', '06013'], false], [['06001', '32510'], true]);

describe('BoundaryLineOverlay', () => {
  let layers;

  beforeEach(() => {
    layers = [];
    window.google = {
      maps: {
        Data: jest.fn(function Data(options) {
          this.options = options;
          this.features = [];
          this.setMap = jest.fn();
          this.addGeoJson = jest.fn(({ features }) => {
            const added = features.map(({ properties }) => ({
              getProperty: (name) => properties[name],
            }));
            this.features.push(...added);
            return added;
          });
          this.remove = jest.fn((feature) => {
            this.features = this.features.filter((candidate) => candidate !== feature);
          });
          layers.push(this);
        }),
      },
    };
  });

  afterEach(() => {
    delete window.google;
  });

  it('draws the borders on their own non-clickable Data layer, thicker for parent borders', () => {
    const map = {};
    render(<BoundaryLineOverlay map={map} borders={BORDERS} />);

    expect(layers).toHaveLength(1);
    const [layer] = layers;
    expect(layer.setMap).toHaveBeenCalledWith(map);
    expect(layer.features).toHaveLength(2);
    const [countyLine, stateLine] = layer.features.map(layer.options.style);
    expect(countyLine).toMatchObject({ strokeWeight: BORDER_STROKE_WEIGHT, clickable: false });
    expect(stateLine).toMatchObject({ strokeWeight: PARENT_BORDER_STROKE_WEIGHT, clickable: false });
    expect([BORDER_STROKE_WEIGHT, PARENT_BORDER_STROKE_WEIGHT]).toEqual([1, 3]);
  });

  it('replaces the lines when new borders arrive, and removes its layer on unmount', () => {
    const map = {};
    const { rerender, unmount } = render(<BoundaryLineOverlay map={map} borders={BORDERS} />);
    const [layer] = layers;

    rerender(<BoundaryLineOverlay map={map} borders={bordersOf([['06001'], false])} />);
    expect(layer.features.map((feature) => feature.getProperty('placeIds'))).toEqual([['06001']]);

    unmount();
    expect(layer.features).toEqual([]);
    expect(layer.setMap).toHaveBeenLastCalledWith(null);
    expect(layers).toHaveLength(1);
  });

  it('draws nothing without a map', () => {
    render(<BoundaryLineOverlay map={null} borders={BORDERS} />);

    expect(layers).toHaveLength(0);
  });
});
