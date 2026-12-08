// The place categories the app tracks. Everything that varies by category
// (URLs, labels, boundary files, totals) comes from this list.
import { US_COUNTY_TOTAL } from './usStateCounties';
import {
  CANADA_PROVINCE_PLACE_IDS,
  COUNTRY_PLACE_IDS,
  US_STATE_PLACE_IDS,
} from './staticPlaceIds';

/**
 * @typedef {Object} PlaceCategoryDefinition
 * @property {string} placeCategory - ID used in URLs, shared state and the
 *   API's `placeType`.
 * @property {string} label - Plural display name, e.g. "US States".
 * @property {string} navigationLabel - Shorter name for the top navigation.
 * @property {string} mapPath - URL of the category's map.
 * @property {string} placeNoun - What one place is called, e.g. "state".
 * @property {string | null} boundaryAssetPath - Static GeoJSON file with the
 *   category's boundaries. `null` for counties, which load per map viewport.
 * @property {string[] | null} placeIds - Every place ID in the static file,
 *   or `null` when the category has no static file.
 * @property {number} totalCount - Number of places in the category.
 */

/** @type {PlaceCategoryDefinition[]} In My Page display order. */
export const PLACE_CATEGORY_DEFINITIONS = [
  {
    placeCategory: 'us-state',
    label: 'US States',
    navigationLabel: 'States',
    mapPath: '/states',
    placeNoun: 'state',
    boundaryAssetPath: '/data/stateBoundaries.geojson.json',
    placeIds: US_STATE_PLACE_IDS,
    totalCount: US_STATE_PLACE_IDS.length,
  },
  {
    placeCategory: 'us-county',
    label: 'US Counties',
    navigationLabel: 'Counties',
    mapPath: '/counties',
    placeNoun: 'county',
    boundaryAssetPath: null,
    placeIds: null,
    totalCount: US_COUNTY_TOTAL,
  },
  {
    placeCategory: 'canada-state',
    label: 'Canadian Provinces',
    navigationLabel: 'Canadian Provinces',
    mapPath: '/canadian-provinces',
    placeNoun: 'province',
    boundaryAssetPath: '/data/canadaProvinceBoundaries.geojson.json',
    placeIds: CANADA_PROVINCE_PLACE_IDS,
    totalCount: CANADA_PROVINCE_PLACE_IDS.length,
  },
  {
    placeCategory: 'country',
    label: 'Countries',
    navigationLabel: 'Countries',
    mapPath: '/countries',
    placeNoun: 'country',
    boundaryAssetPath: '/data/countryBoundaries.geojson.json',
    placeIds: COUNTRY_PLACE_IDS,
    totalCount: COUNTRY_PLACE_IDS.length,
  },
];

export const PLACE_CATEGORIES = PLACE_CATEGORY_DEFINITIONS.map(
  ({ placeCategory }) => placeCategory
);

// Categories linked from the top navigation, in link order. Canadian
// provinces are reachable only by URL.
export const NAVIGATION_PLACE_CATEGORIES = ['us-county', 'us-state', 'country'];

const DEFINITIONS_BY_CATEGORY = new Map(
  PLACE_CATEGORY_DEFINITIONS.map((definition) => [definition.placeCategory, definition])
);

const PLACE_ID_SETS_BY_CATEGORY = new Map(
  PLACE_CATEGORY_DEFINITIONS.filter(({ placeIds }) => placeIds).map(
    ({ placeCategory, placeIds }) => [placeCategory, new Set(placeIds)]
  )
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
 * Counts the visited places in a category. For categories with a static
 * place list, IDs that are not in the list are not counted, since the map
 * cannot show them.
 *
 * @param {string} placeCategory
 * @param {{ [placeId: string]: true } | undefined} visitedPlaceIds
 * @returns {number}
 */
export function countVisitedPlaces(placeCategory, visitedPlaceIds) {
  const placeIds = Object.keys(visitedPlaceIds || {});
  const knownPlaceIds = PLACE_ID_SETS_BY_CATEGORY.get(placeCategory);
  return knownPlaceIds ? placeIds.filter((placeId) => knownPlaceIds.has(placeId)).length : placeIds.length;
}
