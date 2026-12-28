import countryCatalog from './catalogs/country.json';
import usCountyCatalog from './catalogs/us-county.json';
import usStateCatalog from './catalogs/us-state.json';
import { loadPlaceCatalog } from './placeCatalogs';
import {
  PLACE_CATEGORIES,
  countVisitedPlaces,
  emptyPlaceIdsByCategory,
  getPlaceCategory,
} from './placeCategories';

describe('place categories from the boundary catalogs', () => {
  it.each([
    ['us-state', usStateCatalog, 51, 0],
    ['us-county', usCountyCatalog, 3144, 5],
    ['country', countryCatalog, 245, 0],
  ])('keeps %s metadata eager and loads its place list separately', async (placeCategory, catalog, total, minimumZoom) => {
    const definition = getPlaceCategory(placeCategory);
    const places = await loadPlaceCatalog(placeCategory);

    expect(catalog.placeCategory).toBe(placeCategory);
    expect(places.map(({ placeId }) => placeId)).toEqual(
      catalog.places.map(({ placeId }) => placeId)
    );
    expect(definition.totalCount).toBe(total);
    expect(definition.minimumZoom).toBe(minimumZoom);
  });

  it('names counties with their state abbreviation', async () => {
    const places = await loadPlaceCatalog('us-county');

    expect(places.find(({ placeId }) => placeId === '51059').name).toBe('Fairfax County, VA');
    expect(places.find(({ placeId }) => placeId === '35013').name).toBe('Doña Ana County, NM');
  });
});

describe('countVisitedPlaces', () => {
  it('counts saved IDs without loading a category catalog', () => {
    expect(countVisitedPlaces('us-state', { '06': true, '36': true, CA: true })).toBe(3);
    expect(countVisitedPlaces('country', { FRA: true, NOT_A_COUNTRY: true })).toBe(2);
    expect(countVisitedPlaces('us-county', { '06075': true, '99999': true })).toBe(2);
  });

  it('treats missing places as none', () => {
    expect(countVisitedPlaces('us-state', undefined)).toBe(0);
  });
});

describe('emptyPlaceIdsByCategory', () => {
  it('has an empty entry for every category', () => {
    expect(emptyPlaceIdsByCategory()).toEqual({ 'us-state': {}, 'us-county': {}, country: {} });
    expect(Object.keys(emptyPlaceIdsByCategory())).toEqual(PLACE_CATEGORIES);
  });
});
