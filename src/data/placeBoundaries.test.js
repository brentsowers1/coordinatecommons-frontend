import React from 'react';
import fc from 'fast-check';
import { act, renderHook, waitFor } from '@testing-library/react';

import stateGeojson from './stateBoundaries.geojson.json';
import canadaGeojson from './canadaProvinceBoundaries.geojson.json';
import countryGeojson from './countryBoundaries.geojson.json';
import {
  CANADA_PROVINCE_BOUNDARIES_GEOJSON_ASSET_PATH,
  COUNTRY_BOUNDARIES_GEOJSON_ASSET_PATH,
  EXPECTED_REGION_COUNT,
  REGIONS_GEOJSON_ASSET_PATH,
  resolvePlaceBoundaryAtLatLng,
} from './placeBoundaries';

const USPS_STATE_CODES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];

const EXPECTED_STATE_IDS = new Set([...USPS_STATE_CODES, 'DC']);

const EXPECTED_CANADA_PROVINCE_IDS = new Set([
  'AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT',
]);

// Shared checks for every boundary asset: each feature has a non-blank
// string id and name, and a Polygon/MultiPolygon geometry made of rings of
// at least four finite [lng, lat] points (a closed ring has at least four).
function describeBoundaryAsset(label, geojson, expectedCount) {
  describe(label, () => {
    const { features } = geojson;

    it(`is a FeatureCollection with exactly ${expectedCount} features, each with a unique id`, () => {
      expect(geojson.type).toBe('FeatureCollection');
      expect(features).toHaveLength(expectedCount);
      expect(new Set(features.map((feature) => feature.properties.stateId)).size).toBe(
        expectedCount
      );
    });

    it('gives every feature a non-blank id and name', () => {
      features.forEach((feature) => {
        expect(typeof feature.properties.stateId).toBe('string');
        expect(feature.properties.stateId.trim()).not.toBe('');
        expect(typeof feature.properties.name).toBe('string');
        expect(feature.properties.name.trim()).not.toBe('');
      });
    });

    it('gives every feature a Polygon or MultiPolygon geometry with usable rings', () => {
      features.forEach((feature) => {
        const { type, coordinates } = feature.geometry;
        expect(['Polygon', 'MultiPolygon']).toContain(type);

        const polygons = type === 'Polygon' ? [coordinates] : coordinates;
        expect(polygons.length).toBeGreaterThan(0);
        polygons.forEach((rings) => {
          expect(rings.length).toBeGreaterThan(0);
          rings.forEach((ring) => {
            expect(ring.length).toBeGreaterThanOrEqual(4);
            ring.forEach(([lng, lat]) => {
              expect(Number.isFinite(lng)).toBe(true);
              expect(Number.isFinite(lat)).toBe(true);
            });
          });
        });
      });
    });
  });
}

describeBoundaryAsset('stateBoundaries.geojson.json', stateGeojson, EXPECTED_REGION_COUNT);
describeBoundaryAsset('canadaProvinceBoundaries.geojson.json', canadaGeojson, 13);
describeBoundaryAsset('countryBoundaries.geojson.json', countryGeojson, 242);

describe('boundary asset ids', () => {
  it('covers exactly the 50 USPS state codes plus DC for us-state, with none missing or extra', () => {
    expect(EXPECTED_REGION_COUNT).toBe(51);
    const stateIds = new Set(stateGeojson.features.map((feature) => feature.properties.stateId));
    expect(stateIds).toEqual(EXPECTED_STATE_IDS);
  });

  it('covers exactly the 13 Canadian provinces and territories for canada-state', () => {
    const provinceIds = new Set(
      canadaGeojson.features.map((feature) => feature.properties.stateId)
    );
    expect(provinceIds).toEqual(EXPECTED_CANADA_PROVINCE_IDS);
  });

  it('identifies each country by a three-letter uppercase code for country', () => {
    countryGeojson.features.forEach((feature) => {
      expect(feature.properties.stateId).toMatch(/^[A-Z]{3}$/);
    });
  });
});

describe('usePlaceBoundariesLoader', () => {
  // The loader keeps a module-level cache of successfully loaded categories.
  // To keep every test (and every property run) independent of the others,
  // each one loads its own copy of the module. React itself is shared with
  // the test renderer: a second copy of React would not see the renderer's
  // hook dispatcher.
  function loadFreshLoaderModule() {
    let loaded;
    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      loaded = require('./placeBoundaries');
    });
    jest.dontMock('react');
    return loaded;
  }

  let usePlaceBoundariesLoader;

  beforeEach(() => {
    ({ usePlaceBoundariesLoader } = loadFreshLoaderModule());
  });

  afterEach(() => {
    global.fetch = undefined;
  });

  // Property tests control every mocked request themselves. Let React flush
  // the request's promise chain inside act instead of polling hook state.
  async function waitForLoaderStatus(result, expectedStatus) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.status).toBe(expectedStatus);
  }

  function featureCollection(...features) {
    return { type: 'FeatureCollection', features };
  }

  function polygonFeature(stateId, name, ring = [[0, 0], [1, 0], [1, 1], [0, 0]]) {
    return {
      type: 'Feature',
      properties: { stateId, name },
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
  }

  function okResponse(body) {
    return { ok: true, json: () => Promise.resolve(body) };
  }

  function mockFetchResolving(body) {
    return jest.fn().mockResolvedValue(okResponse(body));
  }

  it('starts in loading status', () => {
    global.fetch = jest.fn(() => new Promise(() => {}));

    const { result } = renderHook(() => usePlaceBoundariesLoader('canada-state'));

    expect(result.current.status).toBe('loading');
    expect(result.current.placeBoundaries).toEqual([]);
  });

  it('fetches the GeoJSON asset and reports ready with parsed placeBoundaries on success', async () => {
    const ring = [[-124.4, 32.5], [-114.1, 32.5], [-114.1, 42.0]];
    global.fetch = mockFetchResolving(featureCollection(polygonFeature('CA', 'California', ring)));

    const { result } = renderHook(() => usePlaceBoundariesLoader('us-state'));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(REGIONS_GEOJSON_ASSET_PATH);
    expect(result.current.placeBoundaries).toEqual([
      { placeId: 'CA', name: 'California', polygons: [ring] },
    ]);
  });

  it('flattens a MultiPolygon feature into one list of rings', async () => {
    const mainland = [[0, 0], [4, 0], [4, 4], [0, 0]];
    const island = [[10, 10], [12, 10], [12, 12], [10, 10]];
    global.fetch = mockFetchResolving(
      featureCollection({
        type: 'Feature',
        properties: { stateId: 'HI', name: 'Hawaii' },
        geometry: { type: 'MultiPolygon', coordinates: [[mainland], [island]] },
      })
    );

    const { result } = renderHook(() => usePlaceBoundariesLoader('us-state'));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.placeBoundaries).toEqual([
      { placeId: 'HI', name: 'Hawaii', polygons: [mainland, island] },
    ]);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['an unsupported type', { type: 'Point', coordinates: [0, 0] }],
  ])('gives a feature with %s geometry no polygons', async (_label, geometry) => {
    global.fetch = mockFetchResolving(
      featureCollection({
        type: 'Feature',
        properties: { stateId: 'ZZ', name: 'Nowhere' },
        geometry,
      })
    );

    const { result } = renderHook(() => usePlaceBoundariesLoader('us-state'));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.placeBoundaries).toEqual([
      { placeId: 'ZZ', name: 'Nowhere', polygons: [] },
    ]);
  });

  it('reports error status on a non-2xx response and retry() re-fetches', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce(okResponse(featureCollection(polygonFeature('CA', 'California'))));

    const { result } = renderHook(() => usePlaceBoundariesLoader('us-state'));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.placeBoundaries).toEqual([]);

    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result.current.placeBoundaries.map((placeBoundary) => placeBoundary.placeId)).toEqual([
      'CA',
    ]);
  });

  it('reports error status when fetch rejects', async () => {
    global.fetch = jest.fn(() => Promise.reject(new Error('network down')));

    const { result } = renderHook(() => usePlaceBoundariesLoader('country'));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.placeBoundaries).toEqual([]);
  });

  it.each([
    ['an empty object', {}],
    ['null', null],
    ['a non-array features value', { features: 'nope' }],
  ])('reports error status when the response body is %s, and does not cache it', async (_label, body) => {
    global.fetch = mockFetchResolving(body);

    const first = renderHook(() => usePlaceBoundariesLoader('canada-state'));

    await waitFor(() => expect(first.result.current.status).toBe('error'));
    expect(first.result.current.placeBoundaries).toEqual([]);
    first.unmount();

    // The failed load was not cached, so a fresh mount fetches again.
    global.fetch = mockFetchResolving(featureCollection(polygonFeature('ON', 'Ontario')));

    const second = renderHook(() => usePlaceBoundariesLoader('canada-state'));

    expect(second.result.current.status).toBe('loading');
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reuses the cached result for an already-successfully-loaded category instead of re-fetching (Requirement 14.5)', async () => {
    const ring = [[-79.8, 40.5], [-71.9, 40.5], [-71.9, 45.0]];
    global.fetch = mockFetchResolving(featureCollection(polygonFeature('NY', 'New York', ring)));

    const first = renderHook(() => usePlaceBoundariesLoader('us-state'));
    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Unmount and mount again for the same category: should reuse the
    // cached result rather than issuing a second fetch.
    first.unmount();

    const second = renderHook(() => usePlaceBoundariesLoader('us-state'));
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.placeBoundaries).toEqual([
      { placeId: 'NY', name: 'New York', polygons: [ring] },
    ]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  describe('when disabled', () => {
    it('reports ready with no placeBoundaries and never fetches', async () => {
      global.fetch = jest.fn(() => new Promise(() => {}));

      const { result } = renderHook(() => usePlaceBoundariesLoader('us-state', false));

      expect(result.current.status).toBe('ready');
      expect(result.current.placeBoundaries).toEqual([]);

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.status).toBe('ready');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('starts loading once it is enabled', async () => {
      global.fetch = mockFetchResolving(featureCollection(polygonFeature('CA', 'California')));

      const { result, rerender } = renderHook(
        ({ enabled }) => usePlaceBoundariesLoader('us-state', enabled),
        { initialProps: { enabled: false } }
      );
      expect(global.fetch).not.toHaveBeenCalled();

      rerender({ enabled: true });

      expect(result.current.status).toBe('loading');
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(result.current.placeBoundaries.map((placeBoundary) => placeBoundary.placeId)).toEqual([
        'CA',
      ]);
    });

    it('clears already-loaded placeBoundaries when it becomes disabled', async () => {
      global.fetch = mockFetchResolving(featureCollection(polygonFeature('CA', 'California')));

      const { result, rerender } = renderHook(
        ({ enabled }) => usePlaceBoundariesLoader('us-state', enabled),
        { initialProps: { enabled: true } }
      );
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.placeBoundaries).toHaveLength(1);

      rerender({ enabled: false });

      await waitFor(() => expect(result.current.placeBoundaries).toEqual([]));
      expect(result.current.status).toBe('ready');
    });
  });

  describe('per-category asset routing (Requirement 14.5)', () => {
    it.each([
      ['us-state', REGIONS_GEOJSON_ASSET_PATH],
      ['canada-state', CANADA_PROVINCE_BOUNDARIES_GEOJSON_ASSET_PATH],
      ['country', COUNTRY_BOUNDARIES_GEOJSON_ASSET_PATH],
    ])('routes %s to %s', async (placeCategory, assetPath) => {
      global.fetch = mockFetchResolving(featureCollection());

      const { result } = renderHook(() => usePlaceBoundariesLoader(placeCategory));
      await waitFor(() => expect(result.current.status).toBe('ready'));

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledWith(assetPath);
    });

    it('uses a distinct asset path for each category', () => {
      expect(
        new Set([
          REGIONS_GEOJSON_ASSET_PATH,
          CANADA_PROVINCE_BOUNDARIES_GEOJSON_ASSET_PATH,
          COUNTRY_BOUNDARIES_GEOJSON_ASSET_PATH,
        ]).size
      ).toBe(3);
    });
  });

  describe('Property 28: switching to an already-loaded category never issues a new request', () => {
    // Feature: state-visit-tracker, Property 28: Switching to an already-loaded category never issues a new request for its data
    it('calls fetch exactly once for a category no matter how many additional times it is mounted after its first successful load', async () => {
      const categoryArb = fc.constantFrom('us-state', 'canada-state', 'country');
      const extraMountCyclesArb = fc.integer({ min: 0, max: 5 });

      await fc.assert(
        fc.asyncProperty(categoryArb, extraMountCyclesArb, async (category, extraMountCycles) => {
          // A fresh module (and so an empty cache) for every run.
          const { usePlaceBoundariesLoader: useLoader } = loadFreshLoaderModule();
          global.fetch = mockFetchResolving(featureCollection(polygonFeature('ZZ', 'Placeholder')));

          // First mount: the genuine load for this category.
          const first = renderHook(() => useLoader(category));
          await waitForLoaderStatus(first.result, 'ready');
          first.unmount();

          // Any number of additional mount/unmount cycles for the same
          // category, none of which call retry(), must all reuse the
          // cache instead of re-fetching.
          for (let i = 0; i < extraMountCycles; i += 1) {
            const rendered = renderHook(() => useLoader(category));
            expect(rendered.result.current.status).toBe('ready');
            rendered.unmount();
          }

          expect(global.fetch).toHaveBeenCalledTimes(1);
        }),
        { numRuns: 25 }
      );
    }, 30000);
  });

  describe('Property 30: stale in-flight results are always discarded', () => {
    // Feature: state-visit-tracker, Property 30: A stale in-flight request's result is always discarded without mutating the store
    //
    // For ANY two distinct categories and ANY returned boundary data, a
    // request that goes stale because the same hook instance switches away
    // from its category before the request settles must never be reflected
    // in that instance's later state, and must never populate the
    // module-level cache for the stale category -- regardless of whether
    // the late-arriving stale result is a success or a rejection
    // (Requirement 14.7's "resolves (success or failure)" wording).

    // Arbitrary minimal valid single-feature FeatureCollections: one
    // polygon feature with an arbitrary placeId/name pair.
    const featureCollectionArb = fc
      .record({
        placeId: fc.string({ minLength: 1, maxLength: 10 }),
        name: fc.string({ minLength: 1, maxLength: 20 }),
      })
      .map(({ placeId, name }) => ({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { stateId: placeId, name },
            geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1]]] },
          },
        ],
      }));

    function expectedPlaceBoundariesFor(collection) {
      const { properties, geometry } = collection.features[0];
      return [{ placeId: properties.stateId, name: properties.name, polygons: [geometry.coordinates[0]] }];
    }

    const propertyArb = fc.record({
      categories: fc
        .tuple(
          fc.constantFrom('us-state', 'canada-state', 'country'),
          fc.constantFrom('us-state', 'canada-state', 'country')
        )
        .filter(([stale, next]) => stale !== next),
      newFeatureCollection: featureCollectionArb,
      staleFeatureCollection: featureCollectionArb,
      staleOutcomeIsSuccess: fc.boolean(),
      freshFeatureCollectionAfterDiscard: featureCollectionArb,
    });

    it(
      "a stale category's late-arriving result (success or failure) never mutates a switched-away instance's state, and never populates that category's cache",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            propertyArb,
            async ({
              categories: [staleCategory, newCategory],
              newFeatureCollection,
              staleFeatureCollection,
              staleOutcomeIsSuccess,
              freshFeatureCollectionAfterDiscard,
            }) => {
              // A fresh module (and so an empty cache) for every run.
              const { usePlaceBoundariesLoader: useLoader } = loadFreshLoaderModule();

              let settleStaleFetch;
              global.fetch = jest.fn().mockImplementation(
                () =>
                  new Promise((resolve, reject) => {
                    settleStaleFetch = { resolve, reject };
                  })
              );

              const { result, rerender, unmount } = renderHook(
                ({ placeCategory }) => useLoader(placeCategory),
                { initialProps: { placeCategory: staleCategory } }
              );

              // The request for staleCategory is in flight.
              expect(result.current.status).toBe('loading');

              // Switch the SAME hook instance away from staleCategory
              // before its request settles, and let newCategory's own
              // request succeed.
              global.fetch = mockFetchResolving(newFeatureCollection);

              rerender({ placeCategory: newCategory });

              await waitForLoaderStatus(result, 'ready');
              const expectedNewPlaceBoundaries = expectedPlaceBoundariesFor(newFeatureCollection);
              expect(result.current.placeBoundaries).toEqual(expectedNewPlaceBoundaries);

              // Now let the stale, original staleCategory request settle
              // late -- either as a success or as a rejection, per this
              // run's generated outcome.
              await act(async () => {
                if (staleOutcomeIsSuccess) {
                  settleStaleFetch.resolve(okResponse(staleFeatureCollection));
                } else {
                  settleStaleFetch.reject(new Error('stale request failed late'));
                }
                await Promise.resolve();
                await Promise.resolve();
                await Promise.resolve();
              });

              // (a) The instance's current rendered state still reflects
              // newCategory's data, completely unaffected by the stale
              // resolution, whether it was a late success or a late
              // failure.
              expect(result.current.status).toBe('ready');
              expect(result.current.placeBoundaries).toEqual(expectedNewPlaceBoundaries);

              // (b) A FRESH instance for staleCategory afterward must
              // trigger a genuine new fetch (proving no cache entry was
              // created for the discarded stale result -- true whether the
              // stale result was a success or a failure, since only
              // successful loads are ever cached), and that fresh fetch's
              // own (different, arbitrary) result -- not the discarded one
              // -- is what gets reported.
              global.fetch = mockFetchResolving(freshFeatureCollectionAfterDiscard);

              const freshMount = renderHook(() => useLoader(staleCategory));
              expect(freshMount.result.current.status).toBe('loading');
              expect(global.fetch).toHaveBeenCalledTimes(1);

              await waitForLoaderStatus(freshMount.result, 'ready');
              expect(freshMount.result.current.placeBoundaries).toEqual(
                expectedPlaceBoundariesFor(freshFeatureCollectionAfterDiscard)
              );

              freshMount.unmount();
              unmount();
            }
          ),
          { numRuns: 20 }
        );
      },
      30000
    );
  });

  describe('per-category loading/error/retry independence (Requirement 14.3, task 26.6)', () => {
    // Two independent usePlaceBoundariesLoader instances for two DIFFERENT
    // categories mounted at once, as when the map moves between categories.
    it("does not let one category's failure affect a different category's ready status, and each retry() only re-fetches its own category", async () => {
      const usStateRing = [[0, 0], [2, 0], [2, 2], [0, 0]];
      const canadaRing = [[5, 5], [7, 5], [7, 7], [5, 5]];
      let usStateShouldFail = true;

      // Responses are chosen by asset path, not by call order.
      global.fetch = jest.fn((url) => {
        if (url === REGIONS_GEOJSON_ASSET_PATH) {
          return usStateShouldFail
            ? Promise.reject(new Error('network down for us-state'))
            : Promise.resolve(okResponse(featureCollection(polygonFeature('CA', 'California', usStateRing))));
        }
        return Promise.resolve(okResponse(featureCollection(polygonFeature('ON', 'Ontario', canadaRing))));
      });
      const fetchCallsFor = (assetPath) =>
        global.fetch.mock.calls.filter(([url]) => url === assetPath).length;

      const usState = renderHook(() => usePlaceBoundariesLoader('us-state'));
      const canada = renderHook(() => usePlaceBoundariesLoader('canada-state'));

      await waitFor(() => expect(usState.result.current.status).toBe('error'));
      await waitFor(() => expect(canada.result.current.status).toBe('ready'));

      // canada-state remains ready with its own data: us-state's error never touched it.
      expect(canada.result.current.placeBoundaries).toEqual([
        { placeId: 'ON', name: 'Ontario', polygons: [canadaRing] },
      ]);
      expect(fetchCallsFor(REGIONS_GEOJSON_ASSET_PATH)).toBe(1);
      expect(fetchCallsFor(CANADA_PROVINCE_BOUNDARIES_GEOJSON_ASSET_PATH)).toBe(1);

      usStateShouldFail = false;
      act(() => {
        usState.result.current.retry();
      });

      await waitFor(() => expect(usState.result.current.status).toBe('ready'));

      // Retrying us-state fetched only us-state again; canada-state was
      // neither re-fetched nor altered.
      expect(fetchCallsFor(REGIONS_GEOJSON_ASSET_PATH)).toBe(2);
      expect(fetchCallsFor(CANADA_PROVINCE_BOUNDARIES_GEOJSON_ASSET_PATH)).toBe(1);
      expect(usState.result.current.placeBoundaries).toEqual([
        { placeId: 'CA', name: 'California', polygons: [usStateRing] },
      ]);
      expect(canada.result.current.status).toBe('ready');
      expect(canada.result.current.placeBoundaries).toEqual([
        { placeId: 'ON', name: 'Ontario', polygons: [canadaRing] },
      ]);

      usState.unmount();
      canada.unmount();
    });
  });
});

describe('resolvePlaceBoundaryAtLatLng - input shapes', () => {
  const square = {
    placeId: 'SQ',
    name: 'Square',
    polygons: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    ],
  };

  it('accepts a plain { lat, lng } object', () => {
    expect(resolvePlaceBoundaryAtLatLng({ lat: 5, lng: 5 }, [square])).toBe('SQ');
    expect(resolvePlaceBoundaryAtLatLng({ lat: 5, lng: 50 }, [square])).toBeNull();
  });

  it('accepts a Google Maps LatLng-like object whose lat and lng are methods', () => {
    // Like google.maps.LatLng, the methods read the instance's own state,
    // so they only work when called as methods.
    class FakeLatLng {
      constructor(lat, lng) {
        this.latitude = lat;
        this.longitude = lng;
      }

      lat() {
        return this.latitude;
      }

      lng() {
        return this.longitude;
      }
    }

    expect(resolvePlaceBoundaryAtLatLng(new FakeLatLng(5, 5), [square])).toBe('SQ');
    expect(resolvePlaceBoundaryAtLatLng(new FakeLatLng(5, 50), [square])).toBeNull();
  });

  it('returns null when there are no place boundaries', () => {
    expect(resolvePlaceBoundaryAtLatLng({ lat: 5, lng: 5 }, [])).toBeNull();
  });

  it('finds a point inside any one of a boundary\'s separate polygons', () => {
    const twoParts = {
      placeId: 'TWO',
      name: 'Two Parts',
      polygons: [
        [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]],
        [[20, 20], [22, 20], [22, 22], [20, 22], [20, 20]],
      ],
    };

    expect(resolvePlaceBoundaryAtLatLng({ lat: 1, lng: 1 }, [twoParts])).toBe('TWO');
    expect(resolvePlaceBoundaryAtLatLng({ lat: 21, lng: 21 }, [twoParts])).toBe('TWO');
    expect(resolvePlaceBoundaryAtLatLng({ lat: 10, lng: 10 }, [twoParts])).toBeNull();
  });
});

describe('resolvePlaceBoundaryAtLatLng - Property 7', () => {
  // Builds a single axis-aligned rectangular place boundary (one ring
  // polygon) so containment is exact and easy to reason about both here
  // and in the ray-casting implementation under test.
  function makeRectanglePlaceBoundary(placeId, latMin, latMax, lngMin, lngMax) {
    return {
      placeId,
      name: placeId,
      polygons: [
        [
          [lngMin, latMin],
          [lngMax, latMin],
          [lngMax, latMax],
          [lngMin, latMax],
          [lngMin, latMin],
        ],
      ],
    };
  }

  // Lays out `count` rectangles side-by-side along longitude, each 10
  // degrees wide with a 1-degree gap in between, sharing the same latitude
  // band. This guarantees the place boundaries never overlap or touch, so
  // every point is unambiguously inside exactly one place boundary, inside
  // a gap, or outside the whole covered area.
  const REGION_WIDTH = 10;
  const REGION_GAP = 1;
  const LAT_MIN = 0;
  const LAT_MAX = 10;

  function buildNonOverlappingPlaceBoundaries(count) {
    const placeBoundaries = [];
    for (let i = 0; i < count; i += 1) {
      const lngMin = i * (REGION_WIDTH + REGION_GAP);
      const lngMax = lngMin + REGION_WIDTH;
      placeBoundaries.push({
        placeId: `region-${i}`,
        bounds: { latMin: LAT_MIN, latMax: LAT_MAX, lngMin, lngMax },
        placeBoundary: makeRectanglePlaceBoundary(`region-${i}`, LAT_MIN, LAT_MAX, lngMin, lngMax),
      });
    }
    return placeBoundaries;
  }

  const regionCountArb = fc.integer({ min: 2, max: 6 });

  // A point strictly inside a given rectangle's bounds (never on an edge,
  // to avoid ray-casting boundary ambiguity).
  function pointStrictlyInside(bounds) {
    return fc.record({
      lat: fc.double({ min: bounds.latMin, max: bounds.latMax, minExcluded: true, maxExcluded: true, noNaN: true }),
      lng: fc.double({ min: bounds.lngMin, max: bounds.lngMax, minExcluded: true, maxExcluded: true, noNaN: true }),
    });
  }

  it('returns the containing place boundary\'s placeId for a point strictly inside it, for any number/layout of non-overlapping place boundaries', () => {
    // Feature: state-visit-tracker, Property 7: Region hit-testing resolves clicks to exactly the containing region, or none
    const scenarioArb = regionCountArb
      .chain((count) => {
        const built = buildNonOverlappingPlaceBoundaries(count);
        return fc.tuple(fc.constant(built), fc.constantFrom(...built));
      })
      .chain(([built, target]) =>
        pointStrictlyInside(target.bounds).map((latLng) => ({ built, target, latLng }))
      );

    fc.assert(
      fc.property(scenarioArb, ({ built, target, latLng }) => {
        const placeBoundaries = built.map((entry) => entry.placeBoundary);
        expect(resolvePlaceBoundaryAtLatLng(latLng, placeBoundaries)).toBe(target.placeId);
      }),
      { numRuns: 100 }
    );
  });

  it('returns null for a point strictly inside a deliberate gap between place boundaries or entirely outside the covered area, for any number/layout of non-overlapping place boundaries', () => {
    // Feature: state-visit-tracker, Property 7: Region hit-testing resolves clicks to exactly the containing region, or none
    const farOutsideArb = fc.record({
      lat: fc.double({ min: -1000, max: -100, noNaN: true }),
      lng: fc.double({ min: -1000, max: -100, noNaN: true }),
    });

    const scenarioArb = regionCountArb.chain((count) => {
      const built = buildNonOverlappingPlaceBoundaries(count);
      // A gap point sits strictly between two adjacent place boundaries; a
      // far-outside point sits well beyond the whole grid. Every generated
      // layout has at least a far-outside option, plus a gap option
      // whenever there are at least two place boundaries.
      const gapPointArbs = [];
      for (let i = 0; i < count - 1; i += 1) {
        const gapLngMin = i * (REGION_WIDTH + REGION_GAP) + REGION_WIDTH;
        const gapLngMax = gapLngMin + REGION_GAP;
        gapPointArbs.push(
          fc.record({
            lat: fc.double({ min: LAT_MIN, max: LAT_MAX, minExcluded: true, maxExcluded: true, noNaN: true }),
            lng: fc.double({ min: gapLngMin, max: gapLngMax, minExcluded: true, maxExcluded: true, noNaN: true }),
          })
        );
      }
      const pointArb = fc.oneof(farOutsideArb, ...gapPointArbs);
      return fc.tuple(fc.constant(built), pointArb);
    });

    fc.assert(
      fc.property(scenarioArb, ([built, latLng]) => {
        const placeBoundaries = built.map((entry) => entry.placeBoundary);
        expect(resolvePlaceBoundaryAtLatLng(latLng, placeBoundaries)).toBeNull();
      }),
      { numRuns: 100 }
    );
  });
});
