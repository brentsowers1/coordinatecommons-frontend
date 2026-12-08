import { GUEST_VISITED_PLACES_STORAGE_KEY, loadGuestVisitedPlaceIds, setGuestPlaceVisited } from './guestVisitedPlacesStorage';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';

beforeEach(() => {
  window.localStorage.clear();
  jest.restoreAllMocks();
});

describe('guestVisitedPlacesStorage', () => {
  it('returns an empty set for every category when nothing is stored', () => {
    expect(loadGuestVisitedPlaceIds()).toEqual({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    expect(emptyPlaceIdsByCategory()).toEqual(loadGuestVisitedPlaceIds());
  });

  it('stores a visited place and reads it back, keeping other categories separate', () => {
    expect(setGuestPlaceVisited('us-state', 'CA', true)).toBe(true);
    expect(setGuestPlaceVisited('us-county', '06075', true)).toBe(true);

    const stored = loadGuestVisitedPlaceIds();
    expect(stored['us-state']).toEqual({ CA: true });
    expect(stored['us-county']).toEqual({ '06075': true });
    expect(stored.country).toEqual({});
  });

  it('removes a place when it is marked not visited, leaving other marks alone', () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('us-state', 'NV', true);

    setGuestPlaceVisited('us-state', 'CA', false);

    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ NV: true });
  });

  it('ignores corrupt or unexpected stored data', () => {
    window.localStorage.setItem(GUEST_VISITED_PLACES_STORAGE_KEY, '{not json');
    expect(loadGuestVisitedPlaceIds()).toEqual(emptyPlaceIdsByCategory());

    window.localStorage.setItem(GUEST_VISITED_PLACES_STORAGE_KEY, JSON.stringify(['CA']));
    expect(loadGuestVisitedPlaceIds()).toEqual(emptyPlaceIdsByCategory());

    window.localStorage.setItem(
      GUEST_VISITED_PLACES_STORAGE_KEY,
      JSON.stringify({
        'us-state': { CA: true, NV: false, TX: 'yes' },
        'not-a-category': { XX: true },
        country: ['US'],
      })
    );
    expect(loadGuestVisitedPlaceIds()).toEqual({
      ...emptyPlaceIdsByCategory(),
      'us-state': { CA: true },
    });
  });

  it('rejects an unknown place category', () => {
    expect(setGuestPlaceVisited('not-a-category', 'XX', true)).toBe(false);
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
  });

  it('reports that nothing was stored when writing fails', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });

    expect(setGuestPlaceVisited('us-state', 'CA', true)).toBe(false);
  });
});
