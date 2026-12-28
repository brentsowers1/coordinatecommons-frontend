// Category metadata is eager and small. Place lists live in category-specific
// chunks loaded by placeCatalogs.js only when a page needs them.
import generatedCategories from './catalogs/generated/place-category-manifest.json';

const PRESENTATION_BY_CATEGORY = {
  'us-state': {
    label: 'US States',
    navigationLabel: 'States',
    mapPath: '/states',
    placeNoun: 'state',
  },
  'us-county': {
    label: 'US Counties',
    navigationLabel: 'Counties',
    mapPath: '/counties',
    placeNoun: 'county',
    parentCategory: 'us-state',
  },
  country: {
    label: 'Countries',
    navigationLabel: 'Countries',
    mapPath: '/countries',
    placeNoun: 'country',
  },
};

const DISPLAY_ORDER = ['us-state', 'us-county', 'country'];

/** @type {PlaceCategoryDefinition[]} In My Page display order. */
export const PLACE_CATEGORY_DEFINITIONS = DISPLAY_ORDER.map((placeCategory) => {
  const generated = generatedCategories.find(
    (candidate) => candidate.placeCategory === placeCategory
  );
  return { ...generated, ...PRESENTATION_BY_CATEGORY[placeCategory] };
});

export const PLACE_CATEGORIES = PLACE_CATEGORY_DEFINITIONS.map(
  ({ placeCategory }) => placeCategory
);

// Categories in top navigation link order.
export const NAVIGATION_PLACE_CATEGORIES = ['us-county', 'us-state', 'country'];

const DEFINITIONS_BY_CATEGORY = new Map(
  PLACE_CATEGORY_DEFINITIONS.map((definition) => [definition.placeCategory, definition])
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
 * Counts saved IDs. The visit API accepts only a configured category, and
 * current client data is generated from the same catalog release, so this
 * does not need to load a complete catalog merely to validate a summary.
 */
export function countVisitedPlaces(_placeCategory, visitedPlaceIds) {
  return Object.keys(visitedPlaceIds || {}).length;
}
