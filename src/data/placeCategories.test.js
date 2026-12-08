import fs from 'fs';
import path from 'path';

import {
  PLACE_CATEGORIES,
  PLACE_CATEGORY_DEFINITIONS,
  countVisitedPlaces,
  emptyPlaceIdsByCategory,
  getPlaceCategory,
} from './placeCategories';

const PUBLIC_DIRECTORY = path.join(__dirname, '..', '..', 'public');

function stateIdsInFile(boundaryAssetPath) {
  const geojson = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIRECTORY, boundaryAssetPath), 'utf8')
  );
  return geojson.features.map((feature) => feature.properties.stateId);
}

const STATIC_DEFINITIONS = PLACE_CATEGORY_DEFINITIONS.filter(
  ({ boundaryAssetPath }) => boundaryAssetPath
);

describe('static place ID lists', () => {
  it.each(STATIC_DEFINITIONS.map((definition) => [definition.placeCategory, definition]))(
    'match the place IDs in the %s boundary file exactly',
    (_placeCategory, { boundaryAssetPath, placeIds }) => {
      const sortedFileIds = stateIdsInFile(boundaryAssetPath).sort();

      expect([...placeIds].sort()).toEqual(sortedFileIds);
      expect(new Set(placeIds).size).toBe(placeIds.length);
    }
  );

  it.each([
    ['us-state', 51],
    ['us-county', 3144],
    ['canada-state', 13],
    ['country', 242],
  ])('gives %s a total of %i places', (placeCategory, total) => {
    expect(getPlaceCategory(placeCategory).totalCount).toBe(total);
  });
});

describe('countVisitedPlaces', () => {
  it('ignores IDs that are not in a static category list', () => {
    expect(countVisitedPlaces('us-state', { CA: true, NY: true, ZZ: true })).toBe(2);
    expect(countVisitedPlaces('country', { FRA: true, NOT_A_COUNTRY: true })).toBe(1);
  });

  it('counts every county ID and treats missing places as none', () => {
    expect(countVisitedPlaces('us-county', { '06075': true, '99999': true })).toBe(2);
    expect(countVisitedPlaces('us-state', undefined)).toBe(0);
  });
});

describe('emptyPlaceIdsByCategory', () => {
  it('has an empty entry for every category', () => {
    expect(emptyPlaceIdsByCategory()).toEqual({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    expect(Object.keys(emptyPlaceIdsByCategory())).toEqual(PLACE_CATEGORIES);
  });
});
