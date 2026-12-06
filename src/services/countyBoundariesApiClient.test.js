import fc from 'fast-check';
import { config } from '../config';
import { fetchCountyBoundaries } from './countyBoundariesApiClient';

const VIEWPORT = { west: -122.5, south: 37.2, east: -121.8, north: 37.9, zoom: 9 };
const GENERIC_ERROR_MESSAGE = 'County boundaries could not be loaded.';
const INVALID_DATA_MESSAGE = 'County boundary data is invalid. Please try again.';

// The tests assign `global.fetch` directly; put back whatever was there.
const originalFetch = global.fetch;

afterEach(() => {
  if (originalFetch === undefined) {
    delete global.fetch;
  } else {
    global.fetch = originalFetch;
  }
});

function okResponse(body) {
  return { ok: true, status: 200, json: () => Promise.resolve(body) };
}

function errorResponse(status, json) {
  return { ok: false, status, json };
}

describe('fetchCountyBoundaries request', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({ type: 'FeatureCollection', features: [] }));
  });

  it('requests the configured URL with the viewport bounds and zoom as query parameters', async () => {
    await fetchCountyBoundaries(VIEWPORT);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url] = global.fetch.mock.calls[0];
    expect(url.startsWith(`${config.countyBoundariesApiUrl}?`)).toBe(true);
    const params = new URL(url).searchParams;
    expect(Object.fromEntries(params)).toEqual({
      west: '-122.5',
      south: '37.2',
      east: '-121.8',
      north: '37.9',
      zoom: '9',
    });
    expect([...params.keys()]).toEqual(['west', 'south', 'east', 'north', 'zoom']);
  });

  it('property: every viewport value reaches the query string unchanged', async () => {
    const coordinate = fc
      .double({ min: -1000, max: 1000, noNaN: true })
      .filter((value) => !Object.is(value, -0));

    await fc.assert(
      fc.asyncProperty(coordinate, coordinate, coordinate, coordinate, fc.integer({ min: 0, max: 22 }), async (west, south, east, north, zoom) => {
        global.fetch.mockClear();

        await fetchCountyBoundaries({ west, south, east, north, zoom });

        const params = new URL(global.fetch.mock.calls[0][0]).searchParams;
        expect({
          west: Number(params.get('west')),
          south: Number(params.get('south')),
          east: Number(params.get('east')),
          north: Number(params.get('north')),
          zoom: Number(params.get('zoom')),
        }).toEqual({ west, south, east, north, zoom });
      }),
      { numRuns: 100 }
    );
  });

  it('sends a plain unauthenticated request: the only fetch option is the abort signal', async () => {
    const controller = new AbortController();

    await fetchCountyBoundaries(VIEWPORT, controller.signal);

    const [, init] = global.fetch.mock.calls[0];
    expect(init).toEqual({ signal: controller.signal });
    expect(init.signal).toBe(controller.signal);
    expect(init).not.toHaveProperty('headers');
  });

  it('passes an undefined signal through when none is given', async () => {
    await fetchCountyBoundaries(VIEWPORT);

    expect(global.fetch.mock.calls[0][1]).toEqual({ signal: undefined });
  });
});

describe('fetchCountyBoundaries success', () => {
  it('resolves with the parsed FeatureCollection, including its metadata', async () => {
    const geojson = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', id: '06075', properties: { name: 'San Francisco' }, geometry: null }],
      metadata: { count: 1 },
    };
    global.fetch = jest.fn().mockResolvedValue(okResponse(geojson));

    await expect(fetchCountyBoundaries(VIEWPORT)).resolves.toEqual(geojson);
  });

  it('accepts a FeatureCollection with no features', async () => {
    global.fetch = jest.fn().mockResolvedValue(okResponse({ type: 'FeatureCollection', features: [] }));

    await expect(fetchCountyBoundaries(VIEWPORT)).resolves.toEqual({
      type: 'FeatureCollection',
      features: [],
    });
  });
});

describe('fetchCountyBoundaries HTTP errors', () => {
  // useViewportCountyBoundaries relies on `error.status === 422` to detect a
  // viewport that is too wide.
  it('rejects with an Error carrying the HTTP status and the backend Error message', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(errorResponse(422, () => Promise.resolve({ Error: 'Viewport is too large' })));

    const error = await fetchCountyBoundaries(VIEWPORT).catch((caught) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(422);
    expect(error.message).toBe('Viewport is too large');
  });

  it.each([400, 404, 422, 500, 503])('exposes status %i on the rejected error', async (status) => {
    global.fetch = jest.fn().mockResolvedValue(errorResponse(status, () => Promise.resolve({})));

    await expect(fetchCountyBoundaries(VIEWPORT)).rejects.toMatchObject({
      status,
      message: GENERIC_ERROR_MESSAGE,
    });
  });

  it.each([
    ['a missing Error field', {}],
    ['a non-string Error field', { Error: 42 }],
    ['a null body', null],
    ['an array body', ['Viewport is too large']],
  ])('uses the generic message for %s', async (_description, body) => {
    global.fetch = jest.fn().mockResolvedValue(errorResponse(422, () => Promise.resolve(body)));

    await expect(fetchCountyBoundaries(VIEWPORT)).rejects.toMatchObject({
      status: 422,
      message: GENERIC_ERROR_MESSAGE,
    });
  });

  it('keeps the status and uses the generic message when the error body is not JSON', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(
        errorResponse(502, () => Promise.reject(new SyntaxError('Unexpected token < in JSON')))
      );

    await expect(fetchCountyBoundaries(VIEWPORT)).rejects.toMatchObject({
      status: 502,
      message: GENERIC_ERROR_MESSAGE,
    });
  });
});

describe('fetchCountyBoundaries invalid data', () => {
  it.each([
    ['a different GeoJSON type', { type: 'Feature', features: [] }],
    ['a missing type', { features: [] }],
    ['a missing features array', { type: 'FeatureCollection' }],
    ['a non-array features value', { type: 'FeatureCollection', features: {} }],
    ['a null body', null],
    ['a non-object body', 'FeatureCollection'],
  ])('rejects a 200 response with %s, without an HTTP status', async (_description, body) => {
    global.fetch = jest.fn().mockResolvedValue(okResponse(body));

    const error = await fetchCountyBoundaries(VIEWPORT).catch((caught) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(INVALID_DATA_MESSAGE);
    expect(error.status).toBeUndefined();
  });

  it('rejects when a 200 response body cannot be parsed as JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
    });

    await expect(fetchCountyBoundaries(VIEWPORT)).rejects.toThrow('Unexpected end of JSON input');
  });
});

describe('fetchCountyBoundaries network failures', () => {
  it('propagates an abort so callers can ignore cancelled requests', async () => {
    const controller = new AbortController();
    global.fetch = jest.fn((_url, init) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    const pending = fetchCountyBoundaries(VIEWPORT, controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('propagates a network error from fetch unchanged', async () => {
    const networkError = new TypeError('Failed to fetch');
    global.fetch = jest.fn().mockRejectedValue(networkError);

    await expect(fetchCountyBoundaries(VIEWPORT)).rejects.toBe(networkError);
  });
});
