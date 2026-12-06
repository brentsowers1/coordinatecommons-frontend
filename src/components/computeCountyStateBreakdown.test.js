import { computeCountyStateBreakdown, formatPercentVisited } from './computeCountyStateBreakdown';

// Reverse the table so the name ordering below can only come from the function's own sort.
jest.mock('../data/usStateCounties', () => {
  const actual = jest.requireActual('../data/usStateCounties');
  return { ...actual, US_STATE_COUNTY_TOTALS: [...actual.US_STATE_COUNTY_TOTALS].reverse() };
});

describe('computeCountyStateBreakdown', () => {
  it('lists every state ordered by name, with zero for unvisited states', () => {
    const rows = computeCountyStateBreakdown({});

    expect(rows).toHaveLength(51);
    expect(rows.map((row) => row.name)).toEqual(rows.map((row) => row.name).slice().sort());
    expect(rows.every((row) => row.visitedCount === 0)).toBe(true);
  });

  it('counts visited counties in the state their GEOID belongs to', () => {
    const rows = computeCountyStateBreakdown({
      '06075': true,
      '06037': true,
      '48453': true,
    });

    expect(rows.find((row) => row.stateId === 'CA')).toEqual({
      stateId: 'CA',
      name: 'California',
      visitedCount: 2,
      totalCount: 58,
    });
    expect(rows.find((row) => row.stateId === 'TX')).toMatchObject({
      visitedCount: 1,
      totalCount: 254,
    });
  });

  it('ignores IDs that are not counties in a known state', () => {
    const rows = computeCountyStateBreakdown({ '72001': true, bogus: true, '06075': true });

    expect(rows.reduce((sum, row) => sum + row.visitedCount, 0)).toBe(1);
  });
});
describe('formatPercentVisited', () => {
  it.each([
    [0, 58, '0.0%'],
    [1, 8, '12.5%'],
    [1, 3, '33.3%'],
    [58, 58, '100.0%'],
  ])('formats %p of %p as %s', (visited, total, expected) => {
    expect(formatPercentVisited(visited, total)).toBe(expected);
  });

  it('does not round a nonzero share down to 0.0%', () => {
    expect(formatPercentVisited(1, 3144)).toBe('<0.1%');
  });

  it('shows a dash when there is no total to compare against', () => {
    expect(formatPercentVisited(0, 0)).toBe('—');
  });
});
