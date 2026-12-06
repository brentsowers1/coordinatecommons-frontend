import fc from 'fast-check';

import { PLACE_CATEGORIES, isPlaceCategory, parsePath, pathForRoute } from './routes';

const DEFAULT_MAP_ROUTE = { page: 'map', pathname: '/' };

describe('isPlaceCategory', () => {
  it.each(['us-state', 'us-county', 'canada-state', 'country'])('accepts %s', (value) => {
    expect(isPlaceCategory(value)).toBe(true);
  });

  it.each(['my', 'state', 'US-STATE', '', undefined, null, 42])('rejects %p', (value) => {
    expect(isPlaceCategory(value)).toBe(false);
  });
});

describe('map category routes', () => {
  it.each([
    ['/states', 'us-state'],
    ['/counties', 'us-county'],
    ['/countries', 'country'],
    ['/canadian-provinces', 'canada-state'],
  ])('parses %s as the %s map category', (pathname, placeCategory) => {
    expect(parsePath(pathname)).toEqual({ page: 'map', placeCategory, pathname });
  });

  it.each([
    ['us-state', '/states'],
    ['us-county', '/counties'],
    ['country', '/countries'],
    ['canada-state', '/canadian-provinces'],
  ])('creates the canonical %s URL', (placeCategory, pathname) => {
    expect(pathForRoute({ page: 'map', placeCategory })).toBe(pathname);
  });

  it('keeps the root URL as the default map route', () => {
    expect(parsePath('/')).toEqual(DEFAULT_MAP_ROUTE);
    expect(pathForRoute({ page: 'map' })).toBe('/');
  });

  it('falls back to the root URL for a map route with an unknown category', () => {
    expect(pathForRoute({ page: 'map', placeCategory: 'city' })).toBe('/');
  });
});

describe('path normalization', () => {
  it.each([
    ['/states/', '/states'],
    ['/states///', '/states'],
    ['states', '/states'],
    ['states/', '/states'],
    ['/mypage/', '/mypage'],
    ['mypage', '/mypage'],
  ])('parses %p as the route for %s', (input, normalized) => {
    const parsed = parsePath(input);

    expect(parsed.pathname).toBe(normalized);
    expect(parsed).toEqual(parsePath(normalized));
    expect(parsed).not.toEqual(DEFAULT_MAP_ROUTE);
  });

  it.each(['', undefined, null, '/', '//', '///'])(
    'parses the empty or root-only path %p as the default map route',
    (input) => {
      expect(parsePath(input)).toEqual(DEFAULT_MAP_ROUTE);
    }
  );

  it('treats an unknown path as the default map route', () => {
    expect(parsePath('/nowhere')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/states/extra')).toEqual(DEFAULT_MAP_ROUTE);
  });
});

describe('account and page routes', () => {
  it.each([
    ['/mypage', 'mypage'],
    ['/login', 'login'],
    ['/signup', 'signup'],
  ])('parses %s as the %s page', (pathname, page) => {
    expect(parsePath(pathname)).toEqual({ page, pathname });
  });

  it.each([
    [{ page: 'mypage' }, '/mypage'],
    [{ page: 'login' }, '/login'],
    [{ page: 'signup' }, '/signup'],
  ])('creates the URL for %p', (route, pathname) => {
    expect(pathForRoute(route)).toBe(pathname);
  });

  it('falls back to the root URL for an unknown page or no page', () => {
    expect(pathForRoute({ page: 'unknown' })).toBe('/');
    expect(pathForRoute({})).toBe('/');
  });
});

describe('editor routes', () => {
  it.each(PLACE_CATEGORIES)('round-trips the editor route for %s', (placeCategory) => {
    const pathname = `/places/my/${placeCategory}`;

    expect(parsePath(pathname)).toEqual({ page: 'editor', placeCategory, pathname });
    expect(pathForRoute({ page: 'editor', placeCategory })).toBe(pathname);
  });

  it('falls back to the root URL for an editor route with an unknown category', () => {
    expect(pathForRoute({ page: 'editor', placeCategory: 'city' })).toBe('/');
    expect(pathForRoute({ page: 'editor' })).toBe('/');
  });

  it('treats an editor path with an unknown category as the default map route', () => {
    expect(parsePath('/places/my/city')).toEqual(DEFAULT_MAP_ROUTE);
  });
});

describe('shared places routes', () => {
  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'round-trips a public username and %s category',
    (placeCategory) => {
      const route = {
        page: 'shared',
        username: 'user/name with spaces',
        placeCategory,
      };

      const path = pathForRoute(route);

      expect(path).toBe(`/places/${encodeURIComponent(route.username)}/${placeCategory}`);
      expect(parsePath(path)).toEqual({ ...route, pathname: path });
    }
  );

  it('round-trips any non-reserved username through pathForRoute and parsePath', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((username) => username !== 'my'),
        fc.constantFrom(...PLACE_CATEGORIES),
        (username, placeCategory) => {
          const path = pathForRoute({ page: 'shared', username, placeCategory });

          expect(parsePath(path)).toEqual({ page: 'shared', username, placeCategory, pathname: path });
        }
      ),
      { numRuns: 100 }
    );
  });

  it('keeps /places/my routes reserved for the authenticated editor', () => {
    expect(parsePath('/places/my/us-state')).toEqual({
      page: 'editor',
      placeCategory: 'us-state',
      pathname: '/places/my/us-state',
    });
  });

  it('never parses the reserved username "my" as a shared route, even when percent-encoded', () => {
    // "%6D" decodes to "m", so this is "my" after decoding and must not
    // reach the shared page.
    expect(parsePath('/places/%6Dy/us-state')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/places/my/city')).toEqual(DEFAULT_MAP_ROUTE);
  });

  it('does not create a shared URL for the reserved username "my"', () => {
    expect(pathForRoute({ page: 'shared', username: 'my', placeCategory: 'us-state' })).toBe('/');
  });

  it.each([
    [{ page: 'shared', username: '', placeCategory: 'us-state' }],
    [{ page: 'shared', username: 42, placeCategory: 'us-state' }],
    [{ page: 'shared', placeCategory: 'us-state' }],
    [{ page: 'shared', username: 'alice', placeCategory: 'city' }],
    [{ page: 'shared', username: 'alice' }],
  ])('does not create a shared URL for the invalid route %p', (route) => {
    expect(pathForRoute(route)).toBe('/');
  });

  it('accepts a trailing slash on a shared route', () => {
    expect(parsePath('/places/alice/country/')).toEqual({
      page: 'shared',
      username: 'alice',
      placeCategory: 'country',
      pathname: '/places/alice/country',
    });
  });

  it('treats malformed, missing, and unsupported public routes as the map route', () => {
    expect(parsePath('/places/%E0%A4%A/us-state')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/places/username')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/places/username/city')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/places//us-state')).toEqual(DEFAULT_MAP_ROUTE);
    expect(parsePath('/places/username/us-state/extra')).toEqual(DEFAULT_MAP_ROUTE);
  });
});
