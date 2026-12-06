import {
  GUEST_TRANSFER_USERNAME_STORAGE_KEY,
  GUEST_VISITED_PLACES_STORAGE_KEY,
  loadGuestVisitedPlaceIds,
  setGuestPlaceVisited,
  setPendingGuestTransferUsername,
} from '../state/guestVisitedPlacesStorage';
import {
  discardGuestMarksUnlessSignUpPending,
  hasPendingGuestTransferFor,
  transferGuestMarksToAccount,
} from './guestMarksTransfer';

const SESSION = { username: 'Alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

beforeEach(() => {
  window.localStorage.clear();
});

describe('hasPendingGuestTransferFor', () => {
  it('is true only for the account whose sign-up was confirmed, ignoring case and spaces', () => {
    expect(hasPendingGuestTransferFor('alice')).toBe(false);

    setPendingGuestTransferUsername(' alice ');

    expect(hasPendingGuestTransferFor('ALICE')).toBe(true);
    expect(hasPendingGuestTransferFor('bob')).toBe(false);
    expect(hasPendingGuestTransferFor('')).toBe(false);
    expect(hasPendingGuestTransferFor(undefined)).toBe(false);
  });
});

describe('discardGuestMarksUnlessSignUpPending', () => {
  it('clears the marks when no sign-up is pending', () => {
    setGuestPlaceVisited('us-state', 'CA', true);

    discardGuestMarksUnlessSignUpPending();

    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
  });

  it('keeps the marks and the pending account while a sign-up is waiting to receive them', () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');

    discardGuestMarksUnlessSignUpPending();

    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
  });
});

describe('transferGuestMarksToAccount', () => {
  it('does nothing for an account that is not pending', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('bob');
    const save = jest.fn();

    expect(await transferGuestMarksToAccount(SESSION, save)).toEqual({
      transferred: 0,
      failed: 0,
    });

    expect(save).not.toHaveBeenCalled();
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
  });

  it('saves every mark as visited, then clears local storage completely', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('us-county', '06075', true);
    setPendingGuestTransferUsername('alice');
    const save = jest.fn().mockResolvedValue({});

    expect(await transferGuestMarksToAccount(SESSION, save)).toEqual({
      transferred: 2,
      failed: 0,
    });

    expect(save).toHaveBeenCalledWith(SESSION, 'us-state', 'CA', true);
    expect(save).toHaveBeenCalledWith(SESSION, 'us-county', '06075', true);
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
  });

  it('clears the pending account even when there were no marks', async () => {
    setPendingGuestTransferUsername('alice');
    const save = jest.fn();

    expect(await transferGuestMarksToAccount(SESSION, save)).toEqual({
      transferred: 0,
      failed: 0,
    });

    expect(save).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
  });

  it('saves places in the same category one at a time, because the API rewrites one document per category', async () => {
    ['CA', 'NV', 'OR'].forEach((placeId) => setGuestPlaceVisited('us-state', placeId, true));
    setPendingGuestTransferUsername('alice');
    let inFlight = 0;
    let maxInFlight = 0;
    const save = jest.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
    });

    await transferGuestMarksToAccount(SESSION, save);

    expect(save).toHaveBeenCalledTimes(3);
    expect(maxInFlight).toBe(1);
  });

  it('does nothing and keeps the marks when there is no session', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');
    const save = jest.fn();

    expect(await transferGuestMarksToAccount(null, save)).toEqual({
      transferred: 0,
      failed: 0,
    });

    expect(save).not.toHaveBeenCalled();
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
  });

  it('runs categories in parallel: a second category starts before the first category\'s first save resolves', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('country', 'FR', true);
    setPendingGuestTransferUsername('alice');
    const resolveByCategory = {};
    const save = jest.fn(
      (_session, placeCategory) =>
        new Promise((resolve) => {
          resolveByCategory[placeCategory] = resolve;
        })
    );

    const transfer = transferGuestMarksToAccount(SESSION, save);

    // Neither save has resolved yet, but both categories have already started.
    expect(save.mock.calls.map(([, placeCategory]) => placeCategory)).toEqual([
      'us-state',
      'country',
    ]);

    resolveByCategory['us-state']({});
    resolveByCategory.country({});
    expect(await transfer).toEqual({ transferred: 2, failed: 0 });
  });

  it('keeps unsaved marks and the pending account when a save fails, and does not throw', async () => {
    ['CA', 'NV', 'OR'].forEach((placeId) => setGuestPlaceVisited('us-state', placeId, true));
    setGuestPlaceVisited('country', 'FR', true);
    setPendingGuestTransferUsername('alice');
    const save = jest.fn(async (_session, placeCategory, placeId) => {
      if (placeCategory === 'us-state' && placeId === 'NV') {
        throw { kind: 'TIMEOUT' };
      }
    });

    const result = await transferGuestMarksToAccount(SESSION, save);

    // CA and FR were saved; NV failed, so NV and OR remain.
    expect(result).toEqual({ transferred: 2, failed: 2 });
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ NV: true, OR: true });
    expect(loadGuestVisitedPlaceIds().country).toEqual({});
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
  });

  it('retries the remaining marks on a later login', async () => {
    setGuestPlaceVisited('us-state', 'NV', true);
    setPendingGuestTransferUsername('alice');

    await transferGuestMarksToAccount(SESSION, jest.fn().mockRejectedValue({ kind: 'FAILURE' }));
    const retry = jest.fn().mockResolvedValue({});
    const result = await transferGuestMarksToAccount(SESSION, retry);

    expect(result).toEqual({ transferred: 1, failed: 0 });
    expect(retry).toHaveBeenCalledWith(SESSION, 'us-state', 'NV', true);
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
  });
});
