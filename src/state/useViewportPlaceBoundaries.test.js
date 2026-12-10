import { act, render, screen } from '@testing-library/react';

jest.mock('../services/placeBoundariesApiClient', () => ({
  fetchPlaceBoundaries: jest.fn(),
}));

import { fetchPlaceBoundaries } from '../services/placeBoundariesApiClient';
import {
  clearPlaceBoundariesCache,
  coverageContainsViewport,
  useViewportPlaceBoundaries,
  viewportFromMap,
} from './useViewportPlaceBoundaries';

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

function Harness({ map, placeCategory }) {
  const result = useViewportPlaceBoundaries(map, placeCategory);
  return (
    <>
      <output data-testid="status">{result.status}</output>
      <output data-testid="release">{result.featureCollection?.metadata.release ?? 'none'}</output>
      <button type="button" onClick={result.retry}>
        retry
      </button>
    </>
  );
}

const VIEWPORT = { west: -123, south: 37, east: -122, north: 38, zoom: 7 };

function response(release, { minimumZoom = 7, maximumZoom = 8 } = {}) {
  return {
    type: 'FeatureCollection',
    features: [],
    borders: { type: 'FeatureCollection', features: [] },
    metadata: {
      release,
      minimumZoom,
      maximumZoom,
      coverage: { south: 36, north: 39, longitudeSegments: [{ west: -124, east: -121 }] },
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

// Lets the debounce timer fire and any resolved request settle.
async function settle() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(200);
  });
}

const shown = () => ({
  status: screen.getByTestId('status').textContent,
  release: screen.getByTestId('release').textContent,
});

describe('useViewportPlaceBoundaries', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearPlaceBoundariesCache();
    fetchPlaceBoundaries.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not request boundaries below the category minimum zoom', async () => {
    const map = createMap({ ...VIEWPORT, zoom: 4 });
    render(<Harness map={map} placeCategory="us-county" />);
    await settle();

    expect(fetchPlaceBoundaries).not.toHaveBeenCalled();
    expect(shown().status).toBe('below-zoom');
  });

  it('debounces idle bursts into one request and reuses the response while it covers the view', async () => {
    fetchPlaceBoundaries.mockResolvedValue(response('first'));
    const map = createMap(VIEWPORT);
    render(<Harness map={map} placeCategory="us-county" />);

    act(() => {
      map.idle();
      map.idle();
    });
    await settle();
    expect(fetchPlaceBoundaries).toHaveBeenCalledTimes(1);
    expect(fetchPlaceBoundaries).toHaveBeenCalledWith('us-county', VIEWPORT, expect.any(AbortSignal));
    expect(shown()).toEqual({ status: 'ready', release: 'first' });

    // Still inside the coverage and the zoom range.
    map.viewport = { ...VIEWPORT, west: -123.5, east: -121.5, zoom: 8 };
    act(() => map.idle());
    await settle();
    expect(fetchPlaceBoundaries).toHaveBeenCalledTimes(1);

    // Outside the zoom range, then outside the coverage.
    map.viewport = { ...VIEWPORT, zoom: 9 };
    act(() => map.idle());
    await settle();
    map.viewport = { ...VIEWPORT, west: -125, zoom: 7 };
    act(() => map.idle());
    await settle();
    expect(fetchPlaceBoundaries).toHaveBeenCalledTimes(3);
  });

  it('keeps a cache per category, so switching back needs no request', async () => {
    const country = deferred();
    fetchPlaceBoundaries
      .mockResolvedValueOnce(response('us-state', { minimumZoom: 0, maximumZoom: 18 }))
      .mockReturnValueOnce(country.promise);
    const map = createMap(VIEWPORT);
    const { rerender } = render(<Harness map={map} placeCategory="us-state" />);
    await settle();
    expect(shown()).toEqual({ status: 'ready', release: 'us-state' });

    // The state boundaries are never shown for countries, even while the
    // country boundaries load.
    rerender(<Harness map={map} placeCategory="country" />);
    expect(shown()).toEqual({ status: 'idle', release: 'none' });
    await settle();
    expect(shown()).toEqual({ status: 'loading', release: 'none' });
    await act(async () => country.resolve(response('country', { minimumZoom: 0, maximumZoom: 18 })));
    expect(shown()).toEqual({ status: 'ready', release: 'country' });

    // A cached area is shown at once, without waiting for the debounce.
    rerender(<Harness map={map} placeCategory="us-state" />);
    expect(shown()).toEqual({ status: 'ready', release: 'us-state' });
    await settle();
    expect(fetchPlaceBoundaries).toHaveBeenCalledTimes(2);
  });

  it('aborts a superseded request and ignores its late response', async () => {
    const first = deferred();
    const second = deferred();
    fetchPlaceBoundaries.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const map = createMap(VIEWPORT);
    render(<Harness map={map} placeCategory="us-county" />);
    await settle();
    const firstSignal = fetchPlaceBoundaries.mock.calls[0][2];
    expect(shown().status).toBe('loading');

    map.viewport = { ...VIEWPORT, west: -130, east: -129 };
    act(() => map.idle());
    expect(firstSignal.aborted).toBe(true);
    await settle();

    await act(async () => second.resolve(response('second')));
    await act(async () => first.resolve(response('first')));
    expect(shown()).toEqual({ status: 'ready', release: 'second' });
  });

  it('ignores a response for a category the map has switched away from', async () => {
    const county = deferred();
    fetchPlaceBoundaries
      .mockReturnValueOnce(county.promise)
      .mockResolvedValueOnce(response('country', { minimumZoom: 0, maximumZoom: 18 }));
    const map = createMap(VIEWPORT);
    const { rerender } = render(<Harness map={map} placeCategory="us-county" />);
    await settle();

    rerender(<Harness map={map} placeCategory="country" />);
    await settle();
    await act(async () => county.resolve(response('us-county')));
    expect(shown()).toEqual({ status: 'ready', release: 'country' });

    // The late county response was not cached either.
    rerender(<Harness map={map} placeCategory="us-county" />);
    await settle();
    expect(fetchPlaceBoundaries).toHaveBeenCalledTimes(3);
  });

  it('keeps the shown boundaries after a failed request and loads them again on retry', async () => {
    fetchPlaceBoundaries
      .mockResolvedValueOnce(response('first'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response('retried'));
    const map = createMap(VIEWPORT);
    render(<Harness map={map} placeCategory="us-county" />);
    await settle();

    map.viewport = { ...VIEWPORT, zoom: 9 };
    act(() => map.idle());
    await settle();
    expect(shown()).toEqual({ status: 'error', release: 'first' });

    act(() => screen.getByText('retry').click());
    await settle();
    expect(shown()).toEqual({ status: 'ready', release: 'retried' });
  });
});

describe('viewportFromMap', () => {
  it('limits the zoom to 18 and the latitudes to the Web Mercator range', () => {
    const map = createMap({ west: -180, south: -89, east: 180, north: 89, zoom: 21.6 });

    expect(viewportFromMap(map)).toEqual({
      west: -180,
      south: -85.0511287798066,
      east: 180,
      north: 85.0511287798066,
      zoom: 18,
    });
  });

  it('returns null while the map has no bounds', () => {
    expect(viewportFromMap({ getBounds: () => undefined, getZoom: () => 3 })).toBeNull();
  });
});

describe('coverageContainsViewport', () => {
  it('recognizes wrapped and ordinary longitude coverage', () => {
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
    expect(
      coverageContainsViewport(
        { south: 0, north: 10, longitudeSegments: [{ west: -10, east: 10 }] },
        { west: -5, east: 5, south: 2, north: 11 }
      )
    ).toBe(false);
  });
});
