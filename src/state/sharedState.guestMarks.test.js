import { renderHook } from '@testing-library/react';

import { setGuestPlaceVisited } from './guestVisitedPlacesStorage';

// The shared store reads local storage once, when sharedState.js is first
// loaded, as happens on a page load. This file therefore stores the marks
// first and only then loads sharedState.js, which Jest loads fresh per file.
describe('shared visited-place store on page load', () => {
  it('starts from the signed-out visitor\'s marks saved in local storage', () => {
    window.localStorage.clear();
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('country', 'FR', true);

    const { useVisitedPlaceIdsByCategory } = require('./sharedState');
    const { result } = renderHook(() => useVisitedPlaceIdsByCategory());

    expect(result.current[0]['us-state']).toEqual({ CA: true });
    expect(result.current[0].country).toEqual({ FR: true });
    expect(result.current[0]['us-county']).toEqual({});
    expect(result.current[0]['canada-state']).toEqual({});
  });
});
