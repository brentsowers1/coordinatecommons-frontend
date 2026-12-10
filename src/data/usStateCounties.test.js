import { US_STATE_COUNTY_TOTALS, stateForCountyPlaceId } from './usStateCounties';

describe('state and county association data', () => {
  it('counts each state\'s counties from the county catalog', () => {
    expect(US_STATE_COUNTY_TOTALS).toHaveLength(51);
    expect(US_STATE_COUNTY_TOTALS.reduce((sum, state) => sum + state.countyCount, 0)).toBe(3144);
    expect(US_STATE_COUNTY_TOTALS.find((state) => state.stateId === '09')).toEqual({
      stateId: '09',
      name: 'Connecticut',
      abbreviation: 'CT',
      countyCount: 9,
    });
    expect(US_STATE_COUNTY_TOTALS.every((state) => state.countyCount > 0)).toBe(true);
  });

  it('maps a county to its state', () => {
    expect(stateForCountyPlaceId('06075')).toMatchObject({ stateId: '06', name: 'California' });
    expect(stateForCountyPlaceId('11001')).toMatchObject({ stateId: '11', abbreviation: 'DC' });
  });

  it.each(['72001', '06999', '6075', '', undefined])('returns no state for %p', (countyPlaceId) => {
    expect(stateForCountyPlaceId(countyPlaceId)).toBeUndefined();
  });
});
