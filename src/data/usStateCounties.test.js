import {
  US_COUNTY_TOTAL,
  US_STATE_COUNTY_TOTALS,
  formatCountyNameWithState,
  stateForCountyPlaceId,
} from './usStateCounties';
import stateBoundaries from './stateBoundaries.geojson.json';

describe('state and county association data', () => {
  it('covers the 50 states and DC and matches the published 3,144 counties', () => {
    expect(US_STATE_COUNTY_TOTALS).toHaveLength(51);
    expect(US_STATE_COUNTY_TOTALS.reduce((sum, state) => sum + state.countyCount, 0)).toBe(3144);
    expect(US_COUNTY_TOTAL).toBe(3144);
  });

  it('counts Connecticut as its nine planning regions', () => {
    expect(US_STATE_COUNTY_TOTALS.find((state) => state.stateId === 'CT').countyCount).toBe(9);
  });

  it('uses a unique, two-digit FIPS code and a positive county count for every state', () => {
    const fipsCodes = US_STATE_COUNTY_TOTALS.map((state) => state.fips);

    expect(new Set(fipsCodes).size).toBe(fipsCodes.length);
    fipsCodes.forEach((fips) => expect(fips).toMatch(/^\d{2}$/));
    US_STATE_COUNTY_TOTALS.forEach((state) => {
      expect(Number.isInteger(state.countyCount)).toBe(true);
      expect(state.countyCount).toBeGreaterThan(0);
    });
  });

  it('lines up one-to-one with the us-state boundary dataset, by id and by name', () => {
    const boundaryNameById = new Map(
      stateBoundaries.features.map((feature) => [feature.properties.stateId, feature.properties.name])
    );
    const tableIds = US_STATE_COUNTY_TOTALS.map((state) => state.stateId);

    expect(new Set(tableIds).size).toBe(tableIds.length);
    expect(new Set(tableIds)).toEqual(new Set(boundaryNameById.keys()));
    US_STATE_COUNTY_TOTALS.forEach((state) => {
      expect(boundaryNameById.get(state.stateId)).toBe(state.name);
    });
  });

  it('maps a county GEOID to its state', () => {
    expect(stateForCountyPlaceId('06075')).toMatchObject({ stateId: 'CA', name: 'California' });
    expect(stateForCountyPlaceId('11001')).toMatchObject({ stateId: 'DC' });
  });

  it.each(['72001', '6075', 'abcde', '', undefined, null])(
    'returns no state for %p',
    (countyPlaceId) => {
      expect(stateForCountyPlaceId(countyPlaceId)).toBeUndefined();
    }
  );
});

describe('formatCountyNameWithState', () => {
  it('appends the state abbreviation derived from the county place ID', () => {
    expect(formatCountyNameWithState('51059', 'Fairfax County')).toBe('Fairfax County, VA');
    expect(formatCountyNameWithState('06075', 'San Francisco County')).toBe(
      'San Francisco County, CA'
    );
    expect(formatCountyNameWithState('11001', 'District of Columbia')).toBe(
      'District of Columbia, DC'
    );
  });

  it('returns the name unchanged when the state cannot be determined', () => {
    expect(formatCountyNameWithState('99999', 'Nowhere County')).toBe('Nowhere County');
    expect(formatCountyNameWithState('abc', 'Nowhere County')).toBe('Nowhere County');
  });
});
