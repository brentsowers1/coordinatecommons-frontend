import React from 'react';

const loaders = {
  'us-state': () => import('./catalogs/generated/us-state-places.json'),
  'us-county': () => import('./catalogs/generated/us-county-places.json'),
  country: () => import('./catalogs/generated/country-places.json'),
};

const catalogsByCategory = new Map();
const requestsByCategory = new Map();

/** Loads one category's display places without loading other category catalogs. */
export function loadPlaceCatalog(placeCategory) {
  if (catalogsByCategory.has(placeCategory)) {
    return Promise.resolve(catalogsByCategory.get(placeCategory));
  }
  if (!requestsByCategory.has(placeCategory)) {
    const loader = loaders[placeCategory];
    if (!loader) {
      return Promise.reject(new Error(`Unknown place category: ${placeCategory}`));
    }
    const request = loader().then(({ default: places }) => {
      catalogsByCategory.set(placeCategory, places);
      return places;
    });
    requestsByCategory.set(placeCategory, request);
  }
  return requestsByCategory.get(placeCategory);
}

/**
 * Reads one category's display places. A category switch discards an older
 * request's result, so a county response cannot replace a newly selected map.
 */
export function usePlaceCatalog(placeCategory) {
  const cachedCatalog = catalogsByCategory.get(placeCategory);
  const [state, setState] = React.useState(() => ({
    placeCategory,
    status: cachedCatalog ? 'ready' : 'loading',
    places: cachedCatalog || [],
  }));

  React.useEffect(() => {
    let active = true;
    const cached = catalogsByCategory.get(placeCategory);
    if (cached) {
      setState({ placeCategory, status: 'ready', places: cached });
      return () => {
        active = false;
      };
    }

    setState({ placeCategory, status: 'loading', places: [] });
    loadPlaceCatalog(placeCategory).then(
      (places) => {
        if (active) {
          setState({ placeCategory, status: 'ready', places });
        }
      },
      () => {
        if (active) {
          setState({ placeCategory, status: 'error', places: [] });
        }
      }
    );
    return () => {
      active = false;
    };
  }, [placeCategory]);

  return state.placeCategory === placeCategory ? state : { placeCategory, status: 'loading', places: [] };
}
