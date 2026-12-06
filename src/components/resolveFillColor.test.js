import fc from 'fast-check';

import {
  VISITED_FILL_COLOR,
  NOT_VISITED_FILL_COLOR,
  resolveFillColor,
} from './resolveFillColor';

describe('resolveFillColor', () => {
  test('uses the documented green for visited and gray for not-visited places', () => {
    expect(VISITED_FILL_COLOR).toBe('#2e7d32');
    expect(NOT_VISITED_FILL_COLOR).toBe('#9e9e9e');
    expect(resolveFillColor('CA', { CA: true })).toBe('#2e7d32');
    expect(resolveFillColor('TX', { CA: true })).toBe('#9e9e9e');
  });

  test('treats a visited-map entry as membership even when its value is false (membership is by own key)', () => {
    expect(resolveFillColor('CA', { CA: false })).toBe('#2e7d32');
  });

  test('does not treat inherited Object.prototype keys as visited', () => {
    expect(resolveFillColor('toString', {})).toBe('#9e9e9e');
    expect(resolveFillColor('constructor', {})).toBe('#9e9e9e');
  });

  test.each([null, undefined])('returns the not-visited color when visitedPlaceIds is %p', (visitedPlaceIds) => {
    expect(resolveFillColor('CA', visitedPlaceIds)).toBe('#9e9e9e');
  });

  // Feature: state-visit-tracker, Property 14: Fill color is exactly one of two fixed, distinct colors, determined solely by membership in the current category's slice
  test('property: returns VISITED_FILL_COLOR iff placeId is an own key of visitedPlaceIds (a single category\'s slice), otherwise NOT_VISITED_FILL_COLOR', () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.dictionary(fc.string(), fc.boolean()),
        fc.boolean(),
        fc.boolean(),
        (placeId, baseVisitedPlaceIds, includePlaceId, valueForPlaceId) => {
          // Ensure placeId is definitely absent from the base map even if
          // the generator happened to include it, then add it back (with an
          // arbitrary boolean value) only when this run says it is visited.
          const { [placeId]: _omitted, ...rest } = baseVisitedPlaceIds;
          const visitedPlaceIds = includePlaceId ? { ...rest, [placeId]: valueForPlaceId } : rest;

          const result = resolveFillColor(placeId, visitedPlaceIds);

          expect(result).toBe(includePlaceId ? '#2e7d32' : '#9e9e9e');
          expect([VISITED_FILL_COLOR, NOT_VISITED_FILL_COLOR]).toContain(result);
        }
      ),
      { numRuns: 100 }
    );
  });
});
