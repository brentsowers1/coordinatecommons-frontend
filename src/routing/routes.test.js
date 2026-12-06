import { parsePath, pathForRoute } from './routes';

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
    expect(parsePath('/')).toEqual({ page: 'map', pathname: '/' });
    expect(pathForRoute({ page: 'map' })).toBe('/');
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

  it('keeps /places/my routes reserved for the authenticated editor', () => {
    expect(parsePath('/places/my/us-state')).toEqual({
      page: 'editor',
      placeCategory: 'us-state',
      pathname: '/places/my/us-state',
    });
  });

  it('treats malformed, missing, and unsupported public routes as the map route', () => {
    expect(parsePath('/places/%E0%A4%A/us-state')).toEqual({ page: 'map', pathname: '/' });
    expect(parsePath('/places/username').page).toBe('map');
    expect(parsePath('/places/username/city').page).toBe('map');
  });
});
