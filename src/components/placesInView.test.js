import { placeBoxesFromFeatures, placeIdsInViewport } from './placesInView';

/** A fill whose polygons are the given boxes (outer rings only). */
function fill(placeId, ...boxes) {
  return {
    type: 'Feature',
    properties: { placeId },
    geometry: {
      type: 'MultiPolygon',
      coordinates: boxes.map(([west, south, east, north]) => [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ]),
    },
  };
}

describe('placeBoxesFromFeatures', () => {
  it("boxes each polygon's outer ring separately", () => {
    const feature = fill('A', [0, 0, 2, 1], [10, 5, 11, 7]);
    // A hole outside the outer ring cannot widen the box.
    feature.geometry.coordinates[0].push([
      [50, 50],
      [51, 50],
      [51, 51],
      [50, 50],
    ]);

    expect(placeBoxesFromFeatures([feature])).toEqual(
      new Map([
        [
          'A',
          [
            { west: 0, south: 0, east: 2, north: 1 },
            { west: 10, south: 5, east: 11, north: 7 },
          ],
        ],
      ])
    );
  });
});

describe('placeIdsInViewport', () => {
  const viewport = { west: -10, south: -10, east: 10, north: 10, zoom: 5 };

  it('keeps places with any polygon overlapping the viewport, not ones only touching its edge', () => {
    const boxes = placeBoxesFromFeatures([
      fill('inside', [-1, -1, 1, 1]),
      fill('overlapsCorner', [9, 9, 12, 12]),
      fill('secondPolygonInside', [40, 40, 41, 41], [0, 0, 1, 1]),
      fill('touchesEastEdge', [10, 0, 12, 1]),
      fill('north', [0, 11, 1, 12]),
    ]);

    expect([...placeIdsInViewport(boxes, viewport)]).toEqual(['inside', 'overlapsCorner', 'secondPolygonInside']);
  });

  it('handles a viewport across the antimeridian', () => {
    const boxes = placeBoxesFromFeatures([
      fill('fijiEast', [177, -18, 180, -16]),
      fill('samoa', [-173, -14, -171, -13]),
      fill('europe', [0, -15, 10, -12]),
    ]);

    expect([...placeIdsInViewport(boxes, { west: 170, south: -20, east: -170, north: -10 })]).toEqual([
      'fijiEast',
      'samoa',
    ]);
  });
});
