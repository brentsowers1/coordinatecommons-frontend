// US states and their counties, from the boundary catalogs in ./catalogs/
// (copied unchanged from the backend's boundary build). Each county's
// `parentId` is its state's place ID, the state FIPS code.
import countyCatalog from './catalogs/us-county.json';
import stateCatalog from './catalogs/us-state.json';

const countyCountByStateId = new Map();
countyCatalog.places.forEach(({ parentId }) => {
  countyCountByStateId.set(parentId, (countyCountByStateId.get(parentId) ?? 0) + 1);
});

/**
 * One entry per state (the 50 states and DC), in catalog order.
 *
 * @type {Array<{ stateId: string, name: string, abbreviation: string, countyCount: number }>}
 */
export const US_STATE_COUNTY_TOTALS = stateCatalog.places.map(({ placeId, name, abbreviation }) => ({
  stateId: placeId,
  name,
  abbreviation,
  countyCount: countyCountByStateId.get(placeId) ?? 0,
}));

const STATE_BY_ID = new Map(US_STATE_COUNTY_TOTALS.map((state) => [state.stateId, state]));
const STATE_ID_BY_COUNTY_ID = new Map(
  countyCatalog.places.map(({ placeId, parentId }) => [placeId, parentId])
);

/**
 * The state a county belongs to, or `undefined` when the ID is not a county
 * in the catalog.
 *
 * @param {string} countyPlaceId - e.g. "06075"
 */
export function stateForCountyPlaceId(countyPlaceId) {
  return STATE_BY_ID.get(STATE_ID_BY_COUNTY_ID.get(countyPlaceId));
}

/**
 * Every county, named with its state's abbreviation ("Fairfax County, VA"),
 * with its state's place ID as `parentId`, in catalog order.
 *
 * @type {Array<{ placeId: string, name: string, parentId: string }>}
 */
export const US_COUNTY_PLACES = countyCatalog.places.map(({ placeId, name, parentId }) => ({
  placeId,
  name: `${name}, ${STATE_BY_ID.get(parentId).abbreviation}`,
  parentId,
}));
