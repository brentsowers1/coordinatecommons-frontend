import { computeCountyStateBreakdown, formatPercentVisited } from './computeCountyStateBreakdown';

const EM_DASH = '\u2014';

describe('computeCountyStateBreakdown', () => {
  it('lists every state with zero for unvisited states', () => {
    const rows = computeCountyStateBreakdown({});

    expect(rows).toHaveLength(51);
    expect(rows.every((row) => row.visitedCount === 0)).toBe(true);
    expect(rows.reduce((sum, row) => sum + row.totalCount, 0)).toBe(3144);
  });

  it('orders rows by state name using locale comparison, not table order', () => {
    // A table that is deliberately out of order (and mixes case, so that a
    // plain code-point sort differs from localeCompare) proves the function
    // sorts rather than relying on the table already being alphabetical.
    let isolatedBreakdown;
    jest.isolateModules(() => {
      jest.doMock('../data/usStateCounties', () => {
        const table = [
          { fips: '01', stateId: 'ZZ', name: 'Zeta', countyCount: 3 },
          { fips: '02', stateId: 'AA', name: 'alpha', countyCount: 2 },
          { fips: '03', stateId: 'BB', name: 'Beta', countyCount: 1 },
        ];
        return {
          US_STATE_COUNTY_TOTALS: table,
          stateForCountyPlaceId: (id) => table.find((state) => state.fips === id.slice(0, 2)),
        };
      });
      isolatedBreakdown = require('./computeCountyStateBreakdown').computeCountyStateBreakdown;
    });
    jest.dontMock('../data/usStateCounties');

    const names = isolatedBreakdown({}).map((row) => row.name);

    expect(names).toEqual(['alpha', 'Beta', 'Zeta']);
    expect(names).toEqual(names.slice().sort((left, right) => left.localeCompare(right)));
  });

  it('orders the real state rows by name', () => {
    const names = computeCountyStateBreakdown({}).map((row) => row.name);

    expect(names).toEqual(names.slice().sort((left, right) => left.localeCompare(right)));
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
    [1, 300, '0.3%'],
    [1, 200, '0.5%'],
    [58, 58, '100.0%'],
  ])('formats %p of %p as %s', (visited, total, expected) => {
    expect(formatPercentVisited(visited, total)).toBe(expected);
  });

  it('does not round a nonzero share down to 0.0%', () => {
    expect(formatPercentVisited(1, 3144)).toBe('<0.1%');
  });

  it('switches from "<0.1%" to a rounded value at the 0.05% boundary', () => {
    expect(formatPercentVisited(1, 2001)).toBe('<0.1%');
    expect(formatPercentVisited(1, 1999)).toBe('0.1%');
  });

  it('shows a dash when there is no total to compare against', () => {
    expect(formatPercentVisited(0, 0)).toBe(EM_DASH);
  });
});
