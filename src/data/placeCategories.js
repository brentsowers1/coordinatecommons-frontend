// The place categories the app tracks. Everything that varies by category
// (URLs, labels, places, totals, minimum zoom) comes from this list. Places
// and minimum zooms come from the boundary catalogs in ./catalogs/, which are
// copied unchanged from the backend's boundary build.
import countryCatalog from './catalogs/country.json';
import usStateCatalog from './catalogs/us-state.json';
import usCountyCatalog from './catalogs/us-county.json';
import { US_COUNTY_PLACES } from './usStateCounties';

/**
 * @typedef {Object} PlaceCategoryDefinition
 * @property {string} placeCategory - ID used in URLs, shared state, the visit
 *   API's `placeType` and the boundary API's path.
 * @property {string} label - Plural display name, e.g. "US States".
 * @property {string} navigationLabel - Shorter plural name for the top
 *   navigation and lists, e.g. "States".
 * @property {string} mapPath - URL of the category's map.
 * @property {string} placeNoun - What one place is called, e.g. "state".
 * @property {number} minimumZoom - Lowest map zoom the boundaries are
 *   served for.
 * @property {Array<{ placeId: string, name: string, parentId?: string }>} places -
 *   Every place, with its display name and, in a category with a
 *   `parentCategory`, the place ID of its parent.
 * @property {number} totalCount - Number of places in the category.
 * @property {string} [parentCategory] - The category the places' `parentId`
 *   refers to. Below the map, too many places in view to list are counted
 *   per parent instead.
 */

function definition({ catalog, places = catalog.places, ...properties }) {
  return {
    ...properties,
    minimumZoom: catalog.minimumZoom,
    places,
    totalCount: places.length,
  };
}

/** @type {PlaceCategoryDefinition[]} In My Page display order. */
export const PLACE_CATEGORY_DEFINITIONS = [
  definition({
    placeCategory: 'us-state',
    label: 'US States',
    navigationLabel: 'States',
    mapPath: '/states',
    placeNoun: 'state',
    catalog: usStateCatalog,
  }),
  definition({
    placeCategory: 'us-county',
    label: 'US Counties',
    navigationLabel: 'Counties',
    mapPath: '/counties',
    placeNoun: 'county',
    catalog: usCountyCatalog,
    places: US_COUNTY_PLACES,
    parentCategory: 'us-state',
  }),
  definition({
    placeCategory: 'country',
    label: 'Countries',
    navigationLabel: 'Countries',
    mapPath: '/countries',
    placeNoun: 'country',
    catalog: countryCatalog,
  }),
];

export const PLACE_CATEGORIES = PLACE_CATEGORY_DEFINITIONS.map(
  ({ placeCategory }) => placeCategory
);

// Categories in top navigation link order.
export const NAVIGATION_PLACE_CATEGORIES = ['us-county', 'us-state', 'country'];

const DEFINITIONS_BY_CATEGORY = new Map(
  PLACE_CATEGORY_DEFINITIONS.map((definition) => [definition.placeCategory, definition])
);

const PLACE_ID_SETS_BY_CATEGORY = new Map(
  PLACE_CATEGORY_DEFINITIONS.map(({ placeCategory, places }) => [
    placeCategory,
    new Set(places.map(({ placeId }) => placeId)),
  ])
);

/** @returns {PlaceCategoryDefinition | undefined} */
export function getPlaceCategory(placeCategory) {
  return DEFINITIONS_BY_CATEGORY.get(placeCategory);
}

export function isPlaceCategory(value) {
  return DEFINITIONS_BY_CATEGORY.has(value);
}

/** @returns {{ [placeCategory: string]: {} }} an empty place-ID map per category. */
export function emptyPlaceIdsByCategory() {
  return Object.fromEntries(PLACE_CATEGORIES.map((placeCategory) => [placeCategory, {}]));
}

/**
 * Counts the visited places in a category. IDs that are not in the
 * category's catalog (for example records saved with an older ID scheme) are
 * not counted, since the map cannot show them.
 *
 * @param {string} placeCategory
 * @param {{ [placeId: string]: true } | undefined} visitedPlaceIds
 * @returns {number}
 */
export function countVisitedPlaces(placeCategory, visitedPlaceIds) {
  const knownPlaceIds = PLACE_ID_SETS_BY_CATEGORY.get(placeCategory);
  return Object.keys(visitedPlaceIds || {}).filter((placeId) => knownPlaceIds.has(placeId)).length;
}
