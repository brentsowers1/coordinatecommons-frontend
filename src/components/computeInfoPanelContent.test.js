import fc from 'fast-check';

import { computeInfoPanelContent } from './computeInfoPanelContent';

// Excludes "__proto__" (and other reserved/prototype-chain keys): a plain
// object used as a map treats a "__proto__" key specially (it sets the
// prototype rather than an own property), which is a JS object-literal
// pitfall unrelated to computeInfoPanelContent's actual behavior — real
// placeIds are USPS codes (or county GEOIDs) and never take this value.
const safeStringId = fc
  .string({ minLength: 1 })
  .filter((s) => s !== '__proto__' && s !== 'constructor' && s !== 'prototype');

const regionArb = fc.record({ placeId: safeStringId, name: fc.string() });

function indexById(regions) {
  const byId = {};
  for (const region of regions) {
    byId[region.placeId] = region;
  }
  return byId;
}

// Builds a visitedPlaceIds map from an explicit set of visited ids. The map's
// values are arbitrary booleans: the app's visited maps are keyed by
// membership (an own key means visited), so the value is irrelevant. Keeping
// the expected answer in a Set means the oracle does not reuse the
// hasOwnProperty check that computeInfoPanelContent itself uses.
function mapFromSet(visitedSet, valueFor) {
  const map = {};
  let index = 0;
  for (const id of visitedSet) {
    map[id] = valueFor(index);
    index += 1;
  }
  return map;
}

// Feature: state-visit-tracker, Property 18: The info panel always displays the currently
// targeted region's name and visited status
describe('computeInfoPanelContent - Property 18', () => {
  it('always returns the targeted region\'s name and a visited flag matching its membership in the visited set, for any target, and toggling only that membership changes only the visited flag', () => {
    fc.assert(
      fc.property(
        fc
          .uniqueArray(regionArb, { selector: (region) => region.placeId, minLength: 1 })
          .chain((regions) => {
            const placeIds = regions.map((region) => region.placeId);
            return fc.tuple(
              fc.constant(regions),
              fc.constantFrom(...placeIds),
              fc.constantFrom(...placeIds),
              // Visited subset of the known ids, plus unrelated extra ids.
              fc.subarray(placeIds),
              fc.array(safeStringId),
              fc.array(fc.boolean(), { minLength: 1 })
            );
          }),
        ([regions, firstPlaceId, secondPlaceId, visitedSubset, extraIds, values]) => {
          const placeBoundariesById = indexById(regions);
          const visitedSet = new Set([...visitedSubset, ...extraIds]);
          const visitedPlaceIds = mapFromSet(visitedSet, (index) => values[index % values.length]);

          // Each target is evaluated independently: the function is pure
          // and must not leak state between calls, including when the
          // target changes directly from one region to a different one.
          for (const infoPanelPlaceId of [firstPlaceId, secondPlaceId]) {
            const result = computeInfoPanelContent(
              infoPanelPlaceId,
              placeBoundariesById,
              visitedPlaceIds
            );

            expect(result).toEqual({
              placeId: infoPanelPlaceId,
              name: placeBoundariesById[infoPanelPlaceId].name,
              visited: visitedSet.has(infoPanelPlaceId),
            });

            // Property 20: a visitedPlaceIds change alone flips `visited`
            // for the same target, with placeId/name unchanged.
            const toggledSet = new Set(visitedSet);
            if (toggledSet.has(infoPanelPlaceId)) {
              toggledSet.delete(infoPanelPlaceId);
            } else {
              toggledSet.add(infoPanelPlaceId);
            }
            const toggled = computeInfoPanelContent(
              infoPanelPlaceId,
              placeBoundariesById,
              mapFromSet(toggledSet, () => true)
            );
            expect(toggled).toEqual({ ...result, visited: !result.visited });
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  it('treats a visited-map entry as membership even when its value is false (membership is by own key)', () => {
    const placeBoundariesById = { CA: { placeId: 'CA', name: 'California' } };

    expect(computeInfoPanelContent('CA', placeBoundariesById, { CA: false }).visited).toBe(true);
    expect(computeInfoPanelContent('CA', placeBoundariesById, { CA: true }).visited).toBe(true);
    expect(computeInfoPanelContent('CA', placeBoundariesById, {}).visited).toBe(false);
  });

  it('does not treat inherited Object.prototype keys as visited', () => {
    const placeBoundariesById = { toString: { placeId: 'toString', name: 'Inherited Name' } };

    expect(computeInfoPanelContent('toString', placeBoundariesById, {})).toEqual({
      placeId: 'toString',
      name: 'Inherited Name',
      visited: false,
    });
  });

  it.each([null, undefined])(
    'reports a targeted region as not visited when visitedPlaceIds is %p',
    (visitedPlaceIds) => {
      const placeBoundariesById = { CA: { placeId: 'CA', name: 'California' } };

      expect(computeInfoPanelContent('CA', placeBoundariesById, visitedPlaceIds)).toEqual({
        placeId: 'CA',
        name: 'California',
        visited: false,
      });
    }
  );
});

describe('computeInfoPanelContent - unresolvable targets', () => {
  it('falls back to the neutral placeholder when the target id is not in placeBoundariesById, whatever the visited map holds', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(regionArb, { selector: (region) => region.placeId }),
        safeStringId,
        fc.array(safeStringId),
        (regions, unknownId, visitedIds) => {
          const placeBoundariesById = indexById(regions);
          delete placeBoundariesById[unknownId];

          const result = computeInfoPanelContent(
            unknownId,
            placeBoundariesById,
            mapFromSet(new Set([...visitedIds, unknownId]), () => true)
          );

          expect(result).toEqual({ placeId: null });
        }
      ),
      { numRuns: 100 }
    );
  });

  it.each(['toString', 'constructor', 'hasOwnProperty'])(
    'does not resolve the inherited Object.prototype key %p as a region',
    (inheritedKey) => {
      expect(computeInfoPanelContent(inheritedKey, {}, {})).toEqual({ placeId: null });
    }
  );

  it.each([null, undefined])(
    'falls back to the neutral placeholder when placeBoundariesById is %p',
    (placeBoundariesById) => {
      expect(computeInfoPanelContent('CA', placeBoundariesById, { CA: true })).toEqual({
        placeId: null,
      });
    }
  );
});

// Feature: state-visit-tracker, Property 19: The info panel shows the neutral placeholder
// whenever nothing is targeted
describe('computeInfoPanelContent - Property 19', () => {
  it.each([null, undefined])(
    'never looks up the string form of a missing target (%p) in placeBoundariesById',
    (infoPanelPlaceId) => {
      const placeBoundariesById = {
        null: { placeId: 'null', name: 'Null Place' },
        undefined: { placeId: 'undefined', name: 'Undefined Place' },
      };

      expect(computeInfoPanelContent(infoPanelPlaceId, placeBoundariesById, {})).toEqual({
        placeId: null,
      });
    }
  );

  it('always returns the neutral placeholder (no name, no visited status) when infoPanelPlaceId is null or undefined, regardless of placeBoundariesById or visitedPlaceIds', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(null, undefined),
        fc.oneof(fc.constant(null), fc.constant(undefined), fc.dictionary(safeStringId, regionArb)),
        fc.oneof(
          fc.constant(null),
          fc.constant(undefined),
          fc.dictionary(safeStringId, fc.boolean())
        ),
        (infoPanelPlaceId, placeBoundariesById, visitedPlaceIds) => {
          const result = computeInfoPanelContent(
            infoPanelPlaceId,
            placeBoundariesById,
            visitedPlaceIds
          );

          expect(result).toEqual({ placeId: null });
          expect(Object.keys(result)).toEqual(['placeId']);
        }
      ),
      { numRuns: 100 }
    );
  });
});
