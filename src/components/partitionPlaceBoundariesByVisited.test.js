import fc from 'fast-check';
import { partitionPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';

const placeBoundaryArbitrary = fc.record({
  placeId: fc.string({ minLength: 1, maxLength: 5 }),
  name: fc.string({ minLength: 1, maxLength: 20 }),
});

// A visited map built from an explicit set of visited ids. Values are
// arbitrary booleans because membership is by own key, not by value.
function visitedMapFor(visitedIds, values) {
  const map = {};
  let index = 0;
  for (const id of visitedIds) {
    map[id] = values[index % values.length];
    index += 1;
  }
  return map;
}

describe('partitionPlaceBoundariesByVisited', () => {
  // Feature: state-visit-tracker, Property 22: The visited/not-visited lists partition exactly the currently loaded regions by membership
  test('property: together the two lists contain exactly the input placeBoundaries, split solely by placeId membership in visitedPlaceIds', () => {
    fc.assert(
      fc.property(
        fc
          .uniqueArray(placeBoundaryArbitrary, { selector: (placeBoundary) => placeBoundary.placeId })
          .chain((placeBoundaries) =>
            fc.tuple(
              fc.constant(placeBoundaries),
              // A subset of the generated ids, so the visited branch is exercised.
              fc.subarray(placeBoundaries.map((placeBoundary) => placeBoundary.placeId)),
              // Unrelated visited ids that match no boundary.
              fc.array(fc.string({ minLength: 6, maxLength: 8 })),
              fc.array(fc.boolean(), { minLength: 1 })
            )
          ),
        ([placeBoundaries, visitedSubset, unrelatedIds, values]) => {
          const visitedSet = new Set([...visitedSubset, ...unrelatedIds]);
          const visitedPlaceIds = visitedMapFor(visitedSet, values);

          const { visited, notVisited } = partitionPlaceBoundariesByVisited(
            placeBoundaries,
            visitedPlaceIds
          );

          // No duplicates, none omitted: the union (by placeId) equals the input.
          const unionPlaceIds = [...visited, ...notVisited].map((p) => p.placeId).sort();
          const inputPlaceIds = placeBoundaries.map((p) => p.placeId).sort();
          expect(unionPlaceIds).toEqual(inputPlaceIds);
          expect(visited.length + notVisited.length).toBe(placeBoundaries.length);

          // Membership in each list is determined solely by placeId membership.
          expect(visited.every((p) => visitedSet.has(p.placeId))).toBe(true);
          expect(notVisited.every((p) => !visitedSet.has(p.placeId))).toBe(true);
          expect(visited).toHaveLength(visitedSubset.length);

          // Entries are passed through as the same objects.
          for (const placeBoundary of placeBoundaries) {
            const list = visitedSet.has(placeBoundary.placeId) ? visited : notVisited;
            expect(list).toContain(placeBoundary);
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  test('property: both lists are ordered by name', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(placeBoundaryArbitrary, { selector: (placeBoundary) => placeBoundary.placeId }),
        fc.dictionary(fc.string({ minLength: 1, maxLength: 5 }), fc.constant(true)),
        (placeBoundaries, visitedPlaceIds) => {
          const { visited, notVisited } = partitionPlaceBoundariesByVisited(
            placeBoundaries,
            visitedPlaceIds
          );

          for (const list of [visited, notVisited]) {
            for (let i = 1; i < list.length; i += 1) {
              expect(list[i - 1].name.localeCompare(list[i].name)).toBeLessThanOrEqual(0);
            }
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  test('treats a visited-map entry as membership even when its value is false (membership is by own key)', () => {
    const placeBoundaries = [
      { placeId: 'CA', name: 'California' },
      { placeId: 'TX', name: 'Texas' },
    ];

    const { visited, notVisited } = partitionPlaceBoundariesByVisited(placeBoundaries, {
      CA: false,
    });

    expect(visited.map((p) => p.placeId)).toEqual(['CA']);
    expect(notVisited.map((p) => p.placeId)).toEqual(['TX']);
  });

  test('does not treat inherited Object.prototype keys as visited', () => {
    const placeBoundary = { placeId: 'toString', name: 'Inherited' };

    const { visited, notVisited } = partitionPlaceBoundariesByVisited([placeBoundary], {});

    expect(visited).toEqual([]);
    expect(notVisited).toEqual([placeBoundary]);
  });

  test.each([null, undefined])(
    'puts every place boundary in notVisited when visitedPlaceIds is %p',
    (visitedPlaceIds) => {
      const placeBoundaries = [
        { placeId: 'TX', name: 'Texas' },
        { placeId: 'CA', name: 'California' },
      ];

      const { visited, notVisited } = partitionPlaceBoundariesByVisited(
        placeBoundaries,
        visitedPlaceIds
      );

      expect(visited).toEqual([]);
      expect(notVisited.map((p) => p.name)).toEqual(['California', 'Texas']);
    }
  );

  // In the next two tests the placeId order is the REVERSE of the name order,
  // so sorting by placeId (or keeping input order) produces a different
  // result than sorting by name.
  test('sorts the visited list alphabetically by name, not by placeId or input order', () => {
    const placeBoundaries = [
      { placeId: 'A1', name: 'Zulu' },
      { placeId: 'B2', name: 'Mike' },
      { placeId: 'C3', name: 'Alpha' },
    ];
    const visitedPlaceIds = { A1: true, B2: true, C3: true };

    const { visited } = partitionPlaceBoundariesByVisited(placeBoundaries, visitedPlaceIds);

    expect(visited.map((p) => p.name)).toEqual(['Alpha', 'Mike', 'Zulu']);
    expect(visited.map((p) => p.placeId)).toEqual(['C3', 'B2', 'A1']);
  });

  test('sorts the not-visited list alphabetically by name, not by placeId or input order', () => {
    const placeBoundaries = [
      { placeId: 'A1', name: 'Zulu' },
      { placeId: 'B2', name: 'Mike' },
      { placeId: 'C3', name: 'Alpha' },
    ];

    const { notVisited } = partitionPlaceBoundariesByVisited(placeBoundaries, {});

    expect(notVisited.map((p) => p.name)).toEqual(['Alpha', 'Mike', 'Zulu']);
    expect(notVisited.map((p) => p.placeId)).toEqual(['C3', 'B2', 'A1']);
  });

  test('returns two empty arrays for an empty placeBoundaries input', () => {
    const { visited, notVisited } = partitionPlaceBoundariesByVisited([], { CA: true });

    expect(visited).toEqual([]);
    expect(notVisited).toEqual([]);
  });
});
