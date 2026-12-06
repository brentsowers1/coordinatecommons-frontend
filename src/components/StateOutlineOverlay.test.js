import { render } from '@testing-library/react';

import { StateOutlineOverlay, STATE_OUTLINE_STROKE_WEIGHT } from './StateOutlineOverlay';

function borderFeature(id, coordinates) {
  return {
    type: 'Feature',
    properties: { id, stateFips: ['06', '41'] },
    geometry: { type: 'LineString', coordinates },
  };
}

const STATE_BOUNDARIES = {
  type: 'FeatureCollection',
  features: [
    borderFeature('06-41/0/0', [[-124, 42], [-123, 42], [-122, 42]]),
    borderFeature('06-41/0/1', [[-122, 42], [-121, 42]]),
  ],
};

describe('StateOutlineOverlay', () => {
  let polylines;

  beforeEach(() => {
    polylines = [];
    window.google = {
      maps: {
        Polyline: jest.fn(function Polyline(options) {
          this.options = options;
          this.setMap = jest.fn();
          polylines.push(this);
        }),
      },
    };
  });

  afterEach(() => {
    delete window.google;
  });

  it('draws one thick, non-clickable line per state border piece', () => {
    const map = {};
    render(<StateOutlineOverlay map={map} stateBoundaries={STATE_BOUNDARIES} />);

    expect(polylines).toHaveLength(2);
    polylines.forEach(({ options }) => {
      expect(options.map).toBe(map);
      expect(options.clickable).toBe(false);
      expect(options.strokeWeight).toBe(STATE_OUTLINE_STROKE_WEIGHT);
    });
    expect(polylines[0].options.path).toEqual([
      { lat: 42, lng: -124 },
      { lat: 42, lng: -123 },
      { lat: 42, lng: -122 },
    ]);
  });

  it('draws opaque black lines stacked above the default z-index so they sit over the county layer', () => {
    render(<StateOutlineOverlay map={{}} stateBoundaries={STATE_BOUNDARIES} />);

    polylines.forEach(({ options }) => {
      expect(options.strokeColor).toBe('#000000');
      expect(options.strokeOpacity).toBe(1);
      expect(options.zIndex).toBeGreaterThan(0);
    });
  });

  it('draws only the LineString features', () => {
    const map = {};
    render(
      <StateOutlineOverlay
        map={map}
        stateBoundaries={{
          type: 'FeatureCollection',
          features: [
            borderFeature('06-41/0/0', [[-124, 42], [-123, 42]]),
            {
              type: 'Feature',
              properties: { id: 'polygon' },
              geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
            },
            { type: 'Feature', properties: { id: 'no-geometry' }, geometry: null },
          ],
        }}
      />
    );

    expect(polylines).toHaveLength(1);
    expect(polylines[0].options.path).toEqual([
      { lat: 42, lng: -124 },
      { lat: 42, lng: -123 },
    ]);
  });

  it('draws nothing, and does not throw, when the Maps API is not available', () => {
    delete window.google;

    expect(() =>
      render(<StateOutlineOverlay map={{}} stateBoundaries={STATE_BOUNDARIES} />)
    ).not.toThrow();
    expect(polylines).toHaveLength(0);
  });

  it('moves the lines to the new map, removing them from the old one, when the map changes', () => {
    const firstMap = {};
    const secondMap = {};
    const { rerender } = render(
      <StateOutlineOverlay map={firstMap} stateBoundaries={STATE_BOUNDARIES} />
    );
    const firstLines = [...polylines];

    rerender(<StateOutlineOverlay map={secondMap} stateBoundaries={STATE_BOUNDARIES} />);

    firstLines.forEach((polyline) => expect(polyline.setMap).toHaveBeenCalledWith(null));
    expect(polylines).toHaveLength(4);
    polylines.slice(2).forEach(({ options }) => expect(options.map).toBe(secondMap));
  });

  it('removes every line from the map on unmount', () => {
    const { unmount } = render(<StateOutlineOverlay map={{}} stateBoundaries={STATE_BOUNDARIES} />);
    expect(polylines).toHaveLength(2);
    unmount();

    polylines.forEach((polyline) => expect(polyline.setMap).toHaveBeenCalledWith(null));
  });

  it('replaces the lines when new boundaries arrive', () => {
    const map = {};
    const { rerender } = render(<StateOutlineOverlay map={map} stateBoundaries={STATE_BOUNDARIES} />);
    const firstLines = [...polylines];

    rerender(
      <StateOutlineOverlay
        map={map}
        stateBoundaries={{ type: 'FeatureCollection', features: [borderFeature('06-41/1/0', [[0, 0], [1, 1]])] }}
      />
    );

    firstLines.forEach((polyline) => expect(polyline.setMap).toHaveBeenCalledWith(null));
    expect(polylines).toHaveLength(3);
  });

  it.each([
    ['no map', null, STATE_BOUNDARIES],
    ['no boundaries', {}, undefined],
    ['an empty collection', {}, { type: 'FeatureCollection', features: [] }],
  ])('draws nothing with %s', (_label, map, stateBoundaries) => {
    render(<StateOutlineOverlay map={map} stateBoundaries={stateBoundaries} />);

    expect(polylines).toHaveLength(0);
  });
});
