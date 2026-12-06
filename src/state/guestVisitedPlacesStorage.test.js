import {
  GUEST_TRANSFER_USERNAME_STORAGE_KEY,
  GUEST_VISITED_PLACES_STORAGE_KEY,
  clearGuestVisitedPlaces,
  emptyVisitedPlaceIds,
  getPendingGuestTransferUsername,
  loadGuestVisitedPlaceIds,
  setGuestPlaceVisited,
  setPendingGuestTransferUsername,
} from './guestVisitedPlacesStorage';

// Restore spies before touching storage so a spy left from the previous test
// (such as a throwing localStorage getter) cannot break the cleanup.
beforeEach(() => {
  jest.restoreAllMocks();
  window.localStorage.clear();
});

afterEach(() => {
  jest.restoreAllMocks();
  window.localStorage.clear();
});

// Makes `window.localStorage` itself throw, as some browsers do when storage
// access is blocked.
function blockLocalStorage() {
  jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
}

describe('guestVisitedPlacesStorage', () => {
  it('returns an empty set for every category when nothing is stored', () => {
    expect(loadGuestVisitedPlaceIds()).toEqual({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    expect(emptyVisitedPlaceIds()).toEqual(loadGuestVisitedPlaceIds());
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
    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());

    window.localStorage.setItem(GUEST_VISITED_PLACES_STORAGE_KEY, JSON.stringify(['CA']));
    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());

    window.localStorage.setItem(
      GUEST_VISITED_PLACES_STORAGE_KEY,
      JSON.stringify({
        'us-state': { CA: true, NV: false, TX: 'yes' },
        'not-a-category': { XX: true },
        country: ['US'],
      })
    );
    expect(loadGuestVisitedPlaceIds()).toEqual({
      ...emptyVisitedPlaceIds(),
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

describe('pending guest transfer username', () => {
  it('has no pending username until one is stored', () => {
    expect(getPendingGuestTransferUsername()).toBeNull();
  });

  it('stores the trimmed username and reads it back', () => {
    expect(setPendingGuestTransferUsername('  alice \n')).toBe(true);

    expect(getPendingGuestTransferUsername()).toBe('alice');
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
  });

  it('replaces the username remembered earlier', () => {
    setPendingGuestTransferUsername('alice');

    expect(setPendingGuestTransferUsername('bob')).toBe(true);

    expect(getPendingGuestTransferUsername()).toBe('bob');
  });

  it.each([
    ['an empty string', ''],
    ['a whitespace-only string', ' \t\n '],
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['an object', { username: 'alice' }],
  ])('rejects %s and stores nothing', (_description, value) => {
    expect(setPendingGuestTransferUsername(value)).toBe(false);

    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
  });

  it('keeps the earlier username when a later one is rejected', () => {
    setPendingGuestTransferUsername('alice');

    expect(setPendingGuestTransferUsername('   ')).toBe(false);

    expect(getPendingGuestTransferUsername()).toBe('alice');
  });

  it('reports that nothing was stored when writing fails', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });

    expect(setPendingGuestTransferUsername('alice')).toBe(false);
  });
});

describe('clearGuestVisitedPlaces', () => {
  it('removes the marks and the pending username but not unrelated keys', () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');
    window.localStorage.setItem('unrelated', 'keep me');

    clearGuestVisitedPlaces();

    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem('unrelated')).toBe('keep me');
    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());
  });

  it('does nothing when nothing is stored', () => {
    expect(() => clearGuestVisitedPlaces()).not.toThrow();
  });

  it('does not throw when storage refuses the removal', () => {
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage failure');
    });

    expect(() => clearGuestVisitedPlaces()).not.toThrow();
  });
});

describe('when storage is unavailable', () => {
  it('treats blocked localStorage as nothing stored, without throwing', () => {
    blockLocalStorage();

    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());
    expect(setGuestPlaceVisited('us-state', 'CA', true)).toBe(false);
    expect(setPendingGuestTransferUsername('alice')).toBe(false);
    expect(getPendingGuestTransferUsername()).toBeNull();
    expect(() => clearGuestVisitedPlaces()).not.toThrow();
  });

  it('treats a missing localStorage object as nothing stored', () => {
    jest.spyOn(window, 'localStorage', 'get').mockReturnValue(null);

    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());
    expect(setGuestPlaceVisited('us-state', 'CA', true)).toBe(false);
    expect(setPendingGuestTransferUsername('alice')).toBe(false);
    expect(getPendingGuestTransferUsername()).toBeNull();
    expect(() => clearGuestVisitedPlaces()).not.toThrow();
  });

  it('treats reads that throw as nothing stored', () => {
    window.localStorage.setItem(GUEST_VISITED_PLACES_STORAGE_KEY, JSON.stringify({ country: { FR: true } }));
    window.localStorage.setItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY, 'alice');
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage failure');
    });

    expect(loadGuestVisitedPlaceIds()).toEqual(emptyVisitedPlaceIds());
    expect(getPendingGuestTransferUsername()).toBeNull();
  });
});