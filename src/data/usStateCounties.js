// Generated client artifacts avoid importing the raw boundary catalogs into
// either the map's initial route or My Page.
import countyStateIndex from './catalogs/generated/us-county-state-index.json';
import stateTotals from './catalogs/generated/us-state-county-totals.json';

export const US_STATE_COUNTY_TOTALS = stateTotals;

const STATE_BY_ID = new Map(US_STATE_COUNTY_TOTALS.map((state) => [state.stateId, state]));
const STATE_ID_BY_COUNTY_ID = new Map(Object.entries(countyStateIndex));

/**
 * The state a county belongs to, or `undefined` when the ID is not a county
 * in the generated catalog.
 */
export function stateForCountyPlaceId(countyPlaceId) {
  return STATE_BY_ID.get(STATE_ID_BY_COUNTY_ID.get(countyPlaceId));
}
