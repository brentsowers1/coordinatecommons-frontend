import fs from 'fs';
import path from 'path';
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  clearPlaceBoundariesCache,
  toPlaceBoundaryData,
  usePlaceBoundariesLoader,
} from './placeBoundaries';

const USPS_STATE_CODES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];

const CALIFORNIA_GEOMETRY = {
  type: 'Polygon',
  coordinates: [[[-124.4, 32.5], [-114.1, 32.5], [-114.1, 42.0], [-124.4, 32.5]]],
};
const STATE_GEOJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { stateId: 'CA', name: 'California' },
      geometry: CALIFORNIA_GEOMETRY,
    },
  ],
};

function okResponse(body) {
  return { ok: true, json: () => Promise.resolve(body) };
}

describe('public/data/stateBoundaries.geojson.json', () => {
  const geojson = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '..', '..', 'public', 'data', 'stateBoundaries.geojson.json'),
      'utf8'
    )
  );

  it('has one polygon feature for each of the 50 states and DC', () => {
    const stateIds = geojson.features.map((feature) => feature.properties.stateId);

    expect(stateIds).toHaveLength(51);
    expect(new Set(stateIds)).toEqual(new Set([...USPS_STATE_CODES, 'DC']));
    geojson.features.forEach((feature) => {
      expect(['Polygon', 'MultiPolygon']).toContain(feature.geometry.type);
      expect(feature.properties.name).toEqual(expect.any(String));
    });
  });
});

describe('toPlaceBoundaryData', () => {
  it('renames stateId to placeId and lists the places', () => {
    expect(toPlaceBoundaryData(STATE_GEOJSON)).toEqual({
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: CALIFORNIA_GEOMETRY,
            properties: { placeId: 'CA', name: 'California' },
          },
        ],
      },
      places: [{ placeId: 'CA', name: 'California' }],
    });
  });

  it('rejects a file without a features array', () => {
    expect(() => toPlaceBoundaryData({ type: 'FeatureCollection' })).toThrow(
      'missing features array'
    );
  });
});

describe('usePlaceBoundariesLoader', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearPlaceBoundariesCache();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('fetches a category file once for every hook that asks for it', async () => {
    global.fetch = jest.fn(() => Promise.resolve(okResponse(STATE_GEOJSON)));

    const first = renderHook(() => usePlaceBoundariesLoader('us-state'));
    const second = renderHook(() => usePlaceBoundariesLoader('us-state'));
    expect(first.result.current.status).toBe('loading');

    await waitFor(() => expect(first.result.current.status).toBe('ready'));
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith('/data/stateBoundaries.geojson.json');
    expect(second.result.current.places).toEqual([{ placeId: 'CA', name: 'California' }]);
    expect(second.result.current.featureCollection.features[0].properties.placeId).toBe('CA');

    // A later mount uses the cached file.
    const third = renderHook(() => usePlaceBoundariesLoader('us-state'));
    expect(third.result.current.status).toBe('ready');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports an error and fetches again on retry', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce(okResponse(STATE_GEOJSON));

    const { result } = renderHook(() => usePlaceBoundariesLoader('country'));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.places).toEqual([]);

    act(() => result.current.retry());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenLastCalledWith('/data/countryBoundaries.geojson.json');
  });

  it('reports counties ready with no boundaries and no fetch', () => {
    global.fetch = jest.fn();

    const { result } = renderHook(() => usePlaceBoundariesLoader('us-county'));

    expect(result.current).toMatchObject({ status: 'ready', featureCollection: null, places: [] });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
