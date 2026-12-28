// Converts between URLs and the app's routes, which are plain objects such as
// `{ page: 'map', placeCategory: 'us-state' }`.
import {
  PLACE_CATEGORY_DEFINITIONS,
  getPlaceCategory,
  isPlaceCategory,
} from '../data/placeCategories';

const PUBLIC_PLACES_PATH_PREFIX = '/places/';

function editorPathFor(placeCategory) {
  return `/places/my/${placeCategory}`;
}

function normalizePath(pathname) {
  if (!pathname || pathname === '/') {
    return '/';
  }
  const withLeadingSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withLeadingSlash.replace(/\/+$/, '') || '/';
}

export function parsePath(pathname) {
  const normalizedPath = normalizePath(pathname);
  for (const { placeCategory, mapPath } of PLACE_CATEGORY_DEFINITIONS) {
    if (normalizedPath === mapPath) {
      return { page: 'map', placeCategory, pathname: normalizedPath };
    }
    if (normalizedPath === editorPathFor(placeCategory)) {
      return { page: 'editor', placeCategory, pathname: normalizedPath };
    }
  }
  if (normalizedPath === '/mypage') {
    return { page: 'mypage', pathname: normalizedPath };
  }
  if (normalizedPath.startsWith(PUBLIC_PLACES_PATH_PREFIX)) {
    const pathParts = normalizedPath.slice(PUBLIC_PLACES_PATH_PREFIX.length).split('/');
    const [encodedUsername, placeCategory] = pathParts;
    if (pathParts.length === 2 && encodedUsername && isPlaceCategory(placeCategory)) {
      try {
        const username = decodeURIComponent(encodedUsername);
        if (username && username !== 'my') {
          return { page: 'shared', username, placeCategory, pathname: normalizedPath };
        }
      } catch {
        // A malformed encoded username is treated like any other unknown URL.
      }
    }
  }
  if (normalizedPath === '/login') {
    return { page: 'login', pathname: normalizedPath };
  }
  if (normalizedPath === '/signup') {
    return { page: 'signup', pathname: normalizedPath };
  }
  return { page: 'map', pathname: '/' };
}

export function pathForRoute(route) {
  if (route.page === 'map' && isPlaceCategory(route.placeCategory)) {
    return getPlaceCategory(route.placeCategory).mapPath;
  }
  if (route.page === 'mypage') {
    return '/mypage';
  }
  if (route.page === 'editor' && isPlaceCategory(route.placeCategory)) {
    return editorPathFor(route.placeCategory);
  }
  if (
    route.page === 'shared' &&
    typeof route.username === 'string' &&
    route.username.length > 0 &&
    route.username !== 'my' &&
    isPlaceCategory(route.placeCategory)
  ) {
    return `${PUBLIC_PLACES_PATH_PREFIX}${encodeURIComponent(route.username)}/${route.placeCategory}`;
  }
  if (route.page === 'login') {
    return '/login';
  }
  if (route.page === 'signup') {
    return '/signup';
  }
  return '/';
}
