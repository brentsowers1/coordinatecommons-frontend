import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('../services/countyBoundariesApiClient', () => ({
  fetchCountyBoundaries: jest.fn(),
}));

import { fetchCountyBoundaries } from '../services/countyBoundariesApiClient';
import {
  COUNTY_MINIMUM_ZOOM,
  countyQualityBucketForZoom,
  coverageContainsViewport,
  fetchCountyViewportWithSubdivision,
  mergeCountyBoundaryResponses,
  splitCountyViewport,
  useViewportCountyBoundaries,
  viewportFromMap,
} from './useViewportCountyBoundaries';

function createMap(viewport) {
  const listeners = {};
  return {
    viewport,
    addListener: jest.fn((event, callback) => {
      listeners[event] = callback;
      return { remove: jest.fn() };
    }),
    getBounds() {
      return {
        getSouthWest: () => ({ lat: () => this.viewport.south, lng: () => this.viewport.west }),
        getNorthEast: () => ({ lat: () => this.viewport.north, lng: () => this.viewport.east }),
      };
    },
    getZoom() {
      return this.viewport.zoom;
    },
    idle() {
      listeners.idle();
    },
  };
}

function Harness({ map, enabled = true }) {
  const result = useViewportCountyBoundaries(map, enabled);
  return (
    <output data-testid="result">
      {JSON.stringify({
        status: result.status,
        error: result.error,
        featureCount: result.featureCollection?.features.length ?? null,
      })}
      <button onClick={result.retry}>retry</button>
    </output>
  );
}

const VIEWPORT = { west: -123, south: 37, east: -122, north: 38, zoom: 5 };
const RESPONSE = {
  type: 'FeatureCollection',
  features: [],
  metadata: {
    qualityBucket: 'quality-5',
    // Same shape as the real Lambda's coverage (GetCountyBoundaries/index.js).
    coverage: {
      south: 36,
      north: 39,
      longitudeSegments: [{ west: -124, east: -121 }],
    },
  },
};

async function advance(milliseconds) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(milliseconds);
  });
}

describe('useViewportCountyBoundaries', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    fetchCountyBoundaries.mockResolvedValue(RESPONSE);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.resetAllMocks();
  });

  it('does not request county geometry below zoom 5', async () => {
    const map = createMap({ ...VIEWPORT, zoom: COUNTY_MINIMUM_ZOOM - 1 });
    render(<Harness map={map} />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });

    expect(fetchCountyBoundaries).not.toHaveBeenCalled();
    expect(screen.getByTestId('result')).toHaveTextContent('below-zoom');
  });

  it('debounces a burst of idle events into one request sent 200 ms after the last one', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);

    act(() => {
      map.idle();
      map.idle();
      map.idle();
    });
    await advance(199);
    expect(fetchCountyBoundaries).not.toHaveBeenCalled();

    await advance(1);
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1));
    expect(fetchCountyBoundaries).toHaveBeenCalledWith(VIEWPORT, expect.any(AbortSignal));
  });

  it('reuses buffered county coverage when the view stays inside it at the same quality', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);

    map.viewport = { ...VIEWPORT, west: -123.5, east: -122.5 };
    act(() => map.idle());
    await advance(200);

    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"');
  });

  it('requests again when the quality bucket changes with zoom', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1));

    map.viewport = { ...VIEWPORT, zoom: 7 };
    act(() => map.idle());
    await advance(200);

    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2));
    expect(fetchCountyBoundaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: 7 }),
      expect.any(AbortSignal)
    );
  });

  it('requests again when the view pans outside the buffered coverage', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1));

    map.viewport = { ...VIEWPORT, west: -130, east: -129 };
    act(() => map.idle());
    await advance(200);

    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2));
  });

  it('clears loaded counties and requests again after zooming out below the minimum and back in', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":0');

    map.viewport = { ...VIEWPORT, zoom: COUNTY_MINIMUM_ZOOM - 1 };
    act(() => map.idle());
    await advance(200);
    expect(screen.getByTestId('result')).toHaveTextContent('"status":"below-zoom"');
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":null');

    // The cached response was dropped, so returning to the same view fetches again.
    map.viewport = VIEWPORT;
    act(() => map.idle());
    await advance(200);
    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
  });

  it('shows an error status with the failure message when a request fails', async () => {
    fetchCountyBoundaries.mockRejectedValue(new Error('Service unavailable'));
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"error"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"error":"Service unavailable"');
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":null');
  });

  it('falls back to a generic message when the failure is not an Error', async () => {
    fetchCountyBoundaries.mockRejectedValue('boom');
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"error"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"error":"County boundaries could not be loaded."');
  });

  it('retry() clears the error and requests the current view again', async () => {
    fetchCountyBoundaries.mockRejectedValueOnce(new Error('Service unavailable'));
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"error"'));

    fireEvent.click(screen.getByText('retry'));
    expect(screen.getByTestId('result')).toHaveTextContent('"error":null');
    await advance(200);

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"error":null');
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2);
  });

  it('retry() bypasses the cached response even when the view is still inside its coverage', async () => {
    const map = createMap(VIEWPORT);
    render(<Harness map={map} />);
    await advance(200);
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('retry'));
    await advance(200);

    await waitFor(() => expect(fetchCountyBoundaries).toHaveBeenCalledTimes(2));
  });

  describe('when a newer request supersedes one that is still in flight', () => {
    const feature = (placeId) => ({ type: 'Feature', properties: { placeId } });

    it('discards the late response of the superseded request', async () => {
      let resolveFirst;
      fetchCountyBoundaries
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveFirst = resolve;
            })
        )
        .mockResolvedValueOnce({
          ...RESPONSE,
          features: [feature('06075'), feature('06081')],
          metadata: { ...RESPONSE.metadata, qualityBucket: 'quality-7' },
        });
      const map = createMap(VIEWPORT);
      render(<Harness map={map} />);
      await advance(200);
      expect(screen.getByTestId('result')).toHaveTextContent('"status":"loading"');

      map.viewport = { ...VIEWPORT, zoom: 7 };
      act(() => map.idle());
      await advance(200);
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":2'));
      expect(fetchCountyBoundaries.mock.calls[0][1].aborted).toBe(true);

      await act(async () => {
        resolveFirst({ ...RESPONSE, features: [feature('01001')] });
      });

      expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"');
      expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":2');
    });

    it('does not show an error for the late failure of the superseded request', async () => {
      let rejectFirst;
      fetchCountyBoundaries
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              rejectFirst = reject;
            })
        )
        .mockResolvedValueOnce({
          ...RESPONSE,
          features: [feature('06075')],
          metadata: { ...RESPONSE.metadata, qualityBucket: 'quality-7' },
        });
      const map = createMap(VIEWPORT);
      render(<Harness map={map} />);
      await advance(200);

      map.viewport = { ...VIEWPORT, zoom: 7 };
      act(() => map.idle());
      await advance(200);
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":1'));

      await act(async () => {
        rejectFirst(new Error('Request aborted'));
      });

      expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"');
      expect(screen.getByTestId('result')).toHaveTextContent('"error":null');
    });
  });

  it('does not request anything when the map has no usable bounds', async () => {
    const map = createMap(VIEWPORT);
    map.getBounds = () => null;
    render(<Harness map={map} />);
    await advance(200);

    expect(fetchCountyBoundaries).not.toHaveBeenCalled();
    expect(screen.getByTestId('result')).toHaveTextContent('"status":"idle"');
  });

  it('restores cached geometry after counties are disabled and then selected again', async () => {
    const map = createMap(VIEWPORT);
    const { rerender } = render(<Harness map={map} enabled />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":0');
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);

    rerender(<Harness map={map} enabled={false} />);
    expect(screen.getByTestId('result')).toHaveTextContent('"status":"idle"');
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":null');

    rerender(<Harness map={map} enabled />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('"status":"ready"'));
    expect(screen.getByTestId('result')).toHaveTextContent('"featureCount":0');
    expect(fetchCountyBoundaries).toHaveBeenCalledTimes(1);
  });

  it('splits an oversized response until each request fits, then de-duplicates its county features', async () => {
    const tooLarge = new Error('The requested map area returns too much data. Zoom in and try again.');
    tooLarge.status = 422;
    const fetcher = jest.fn((viewport) => {
      if (viewport.east - viewport.west > 15) {
        return Promise.reject(tooLarge);
      }
      return Promise.resolve({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { placeId: '06075', name: 'San Francisco County' } },
          {
            type: 'Feature',
            properties: { placeId: `county-${viewport.west}`, name: `County ${viewport.west}` },
          },
        ],
        metadata: { qualityBucket: 'quality-5', vintage: '2026-01-01' },
      });
    });
    const viewport = { west: -125, south: 31, east: -73, north: 47, zoom: 5 };

    const result = await fetchCountyViewportWithSubdivision(viewport, new AbortController().signal, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(7);
    expect(result.features.filter((feature) => feature.properties.placeId === '06075')).toHaveLength(1);
    expect(result.metadata.coverage).toEqual({
      south: 31,
      north: 47,
      longitudeSegments: [{ west: -125, east: -73 }],
    });
  });

  it('splits viewports across the anti-meridian without creating a world-spanning request', () => {
    const [westernHalf, easternHalf] = splitCountyViewport({
      west: 170,
      south: 10,
      east: -170,
      north: 20,
      zoom: 5,
    });

    expect(westernHalf).toMatchObject({ west: 170, east: -180 });
    expect(easternHalf).toMatchObject({ west: -180, east: -170 });
  });

  it('splits a viewport that is taller than it is wide into a southern and a northern half', () => {
    const [southernHalf, northernHalf] = splitCountyViewport({
      west: -100,
      south: 10,
      east: -90,
      north: 50,
      zoom: 5,
    });

    expect(southernHalf).toEqual({ west: -100, south: 10, east: -90, north: 30, zoom: 5 });
    expect(northernHalf).toEqual({ west: -100, south: 30, east: -90, north: 50, zoom: 5 });
  });

  it('splits a square viewport by longitude', () => {
    const [westernHalf, easternHalf] = splitCountyViewport({
      west: -100,
      south: 10,
      east: -90,
      north: 20,
      zoom: 5,
    });

    expect(westernHalf).toEqual({ west: -100, south: 10, east: -95, north: 20, zoom: 5 });
    expect(easternHalf).toEqual({ west: -95, south: 10, east: -90, north: 20, zoom: 5 });
  });

  it('surfaces a failure other than a response-size rejection without splitting', async () => {
    const failure = Object.assign(new Error('Server error'), { status: 500 });
    const fetcher = jest.fn().mockRejectedValue(failure);

    await expect(
      fetchCountyViewportWithSubdivision(VIEWPORT, new AbortController().signal, fetcher)
    ).rejects.toBe(failure);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not split a rejected request once its signal has been aborted', async () => {
    const tooLarge = Object.assign(new Error('too large'), { status: 422 });
    const fetcher = jest.fn().mockRejectedValue(tooLarge);
    const controller = new AbortController();
    controller.abort();

    await expect(fetchCountyViewportWithSubdivision(VIEWPORT, controller.signal, fetcher)).rejects.toBe(tooLarge);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('gives up after splitting seven times when every request is still too large', async () => {
    const tooLarge = Object.assign(new Error('too large'), { status: 422 });
    const fetcher = jest.fn().mockRejectedValue(tooLarge);

    await expect(
      fetchCountyViewportWithSubdivision(VIEWPORT, new AbortController().signal, fetcher)
    ).rejects.toBe(tooLarge);
    // The first branch is split down to depth 7 and its failure ends the search.
    expect(fetcher).toHaveBeenCalledTimes(8);
  });

  describe('countyQualityBucketForZoom', () => {
    it.each([
      [4, null],
      [5, 'quality-5'],
      [6, 'quality-5'],
      [7, 'quality-7'],
      [8, 'quality-7'],
      [9, 'quality-9'],
      [10, 'quality-9'],
      [11, 'quality-11'],
      [12, 'quality-11'],
      [13, 'quality-13'],
      [14, 'quality-13'],
      [15, 'quality-15'],
      [18, 'quality-15'],
    ])('maps zoom %s to %s', (zoom, bucket) => {
      expect(countyQualityBucketForZoom(zoom)).toBe(bucket);
    });
  });

  describe('viewportFromMap', () => {
    const mapWith = ({ bounds, zoom }) => ({ getBounds: () => bounds, getZoom: () => zoom });
    const boundsOf = (southWest, northEast) => ({
      getSouthWest: () => southWest,
      getNorthEast: () => northEast,
    });

    it('reads Google Maps style bounds whose lat and lng are functions', () => {
      const map = mapWith({
        bounds: boundsOf(
          { lat: () => 37, lng: () => -123 },
          { lat: () => 38, lng: () => -122 }
        ),
        zoom: 5,
      });

      expect(viewportFromMap(map)).toEqual({ west: -123, south: 37, east: -122, north: 38, zoom: 5 });
    });

    it('reads bounds given as plain numbers and rounds a fractional zoom down', () => {
      const map = mapWith({
        bounds: boundsOf({ lat: 37, lng: -123 }, { lat: 38, lng: -122 }),
        zoom: 7.9,
      });

      expect(viewportFromMap(map)).toEqual({ west: -123, south: 37, east: -122, north: 38, zoom: 7 });
    });

    it.each([
      ['there are no bounds yet', mapWith({ bounds: undefined, zoom: 5 })],
      ['the north-east corner is missing', mapWith({ bounds: boundsOf({ lat: 1, lng: 1 }, null), zoom: 5 })],
      ['the south-west corner is missing', mapWith({ bounds: boundsOf(undefined, { lat: 1, lng: 1 }), zoom: 5 })],
      [
        'a coordinate is NaN',
        mapWith({ bounds: boundsOf({ lat: NaN, lng: 1 }, { lat: 2, lng: 2 }), zoom: 5 }),
      ],
      [
        'a coordinate is not a number',
        mapWith({ bounds: boundsOf({ lat: 1, lng: 1 }, { lat: 2, lng: undefined }), zoom: 5 }),
      ],
      [
        'the zoom is NaN',
        mapWith({ bounds: boundsOf({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }), zoom: NaN }),
      ],
      [
        'the zoom is undefined',
        mapWith({ bounds: boundsOf({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }), zoom: undefined }),
      ],
    ])('returns null when %s', (_description, map) => {
      expect(viewportFromMap(map)).toBeNull();
    });
  });

  it('merges tile-overlap duplicates by county GEOID', () => {
    const result = mergeCountyBoundaryResponses(
      [
        {
          features: [{ properties: { placeId: '06075', name: 'San Francisco County' } }],
          metadata: { qualityBucket: 'quality-5' },
        },
        {
          features: [
            { properties: { placeId: '06075', name: 'San Francisco County' } },
            { properties: { placeId: '06081', name: 'San Mateo County' } },
          ],
        },
      ],
      { west: -123, south: 37, east: -122, north: 38, zoom: 5 }
    );

    expect(result.features.map((feature) => feature.properties.placeId)).toEqual(['06075', '06081']);
  });

  it('merges state border pieces by id and tolerates responses without them', () => {
    const border = (id) => ({ properties: { id }, geometry: { type: 'LineString', coordinates: [] } });
    const result = mergeCountyBoundaryResponses(
      [
        {
          features: [],
          stateBoundaries: { type: 'FeatureCollection', features: [border('06-41/0/1'), border('06-41/0/0')] },
        },
        { features: [], stateBoundaries: { type: 'FeatureCollection', features: [border('06-41/0/1')] } },
        { features: [] },
      ],
      { west: -123, south: 37, east: -122, north: 38, zoom: 5 }
    );

    expect(result.stateBoundaries.type).toBe('FeatureCollection');
    expect(result.stateBoundaries.features.map((feature) => feature.properties.id)).toEqual([
      '06-41/0/0',
      '06-41/0/1',
    ]);
  });

  it('recognizes wrapped and ordinary buffered longitude coverage', () => {
    expect(
      coverageContainsViewport(
        { south: 0, north: 10, longitudeSegments: [{ west: 170, east: 180 }, { west: -180, east: -170 }] },
        { west: 175, east: -175, south: 2, north: 8 }
      )
    ).toBe(true);
    expect(
      coverageContainsViewport(
        { south: 0, north: 10, longitudeSegments: [{ west: -10, east: 10 }] },
        { west: -11, east: 5, south: 2, north: 8 }
      )
    ).toBe(false);
  });
});
