import {
  US_COUNTY_TOTAL,
  US_STATE_COUNTY_TOTALS,
  formatCountyNameWithState,
  stateForCountyPlaceId,
} from './usStateCounties';

describe('state and county association data', () => {
  it('covers the 50 states and DC and matches the published 3,144 counties', () => {
    expect(US_STATE_COUNTY_TOTALS).toHaveLength(51);
    expect(US_COUNTY_TOTAL).toBe(3144);
    expect(stateForCountyPlaceId('09001')).toMatchObject({ stateId: 'CT', countyCount: 9 });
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
