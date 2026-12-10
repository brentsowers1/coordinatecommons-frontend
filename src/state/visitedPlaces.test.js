import { renderHook, act } from '@testing-library/react';

import { useVisitedPlacesLoader, usePlaceVisitToggle } from './visitedPlaces';
import { useSessionActions, SessionActionsProvider } from './session';
import {
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSession,
  useSignOutReason,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from './sharedState';
import { GUEST_VISITED_PLACES_STORAGE_KEY, setGuestPlaceVisited } from './guestVisitedPlacesStorage';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { listVisitedPlaces, saveVisitedPlace } from '../services/visitRecordApiClient';
import { signOutCurrentUser } from '../services/authenticationService';

jest.mock('../services/visitRecordApiClient', () => ({
  listVisitedPlaces: jest.fn(),
  saveVisitedPlace: jest.fn(),
}));
jest.mock('../services/authenticationService', () => ({ signOutCurrentUser: jest.fn() }));

function renderHookWithSessionActions(callback) {
  return renderHook(callback, { wrapper: SessionActionsProvider });
}

const ALICE = { username: 'alice', accessToken: 'alice-token', expiresAt: Date.now() + 3600000 };
const BOB = { username: 'bob', accessToken: 'bob-token', expiresAt: Date.now() + 3600000 };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// The shared state these hooks read and write, plus the session actions.
function useObservedState() {
  const [session] = useSession();
  const [visited, setVisited] = useVisitedPlaceIdsByCategory();
  const [loadStatus] = useVisitedPlacesLoadStatus();
  const [pending] = usePendingPlaceIds();
  const [toast] = useToastError();
  const [notice] = useLocalSaveNotice();
  const [signOutReason] = useSignOutReason();
  const actions = useSessionActions();
  return {
    session,
    states: visited['us-state'],
    setVisited,
    loadStatus,
    pendingStates: pending['us-state'],
    toast,
    notice,
    signOutReason,
    ...actions,
  };
}

function resetSharedState() {
  const { result, unmount } = renderHookWithSessionActions(() => ({
    setSession: useSession()[1],
    setVisited: useVisitedPlaceIdsByCategory()[1],
    setLoadStatus: useVisitedPlacesLoadStatus()[1],
    setPending: usePendingPlaceIds()[1],
    setToast: useToastError()[1],
    setNotice: useLocalSaveNotice()[1],
    setSignOutReason: useSignOutReason()[1],
  }));
  act(() => {
    result.current.setSession(null);
    result.current.setVisited(emptyPlaceIdsByCategory());
    result.current.setLoadStatus({});
    result.current.setPending(emptyPlaceIdsByCategory());
    result.current.setToast(null);
    result.current.setNotice(null);
    result.current.setSignOutReason(null);
  });
  unmount();
}

beforeEach(() => {
  window.localStorage.clear();
  jest.clearAllMocks();
  resetSharedState();
});

describe('useVisitedPlacesLoader', () => {
  function renderLoader() {
    return renderHookWithSessionActions(() => ({
      loader: useVisitedPlacesLoader('us-state'),
      ...useObservedState(),
    }));
  }

  it('is ready for a guest without calling the API', () => {
    const { result } = renderLoader();

    expect(result.current.loader.status).toBe('ready');
    expect(listVisitedPlaces).not.toHaveBeenCalled();
  });

  it('loads the signed-in user\'s places into the store once, even for two hooks on the same category', async () => {
    const load = deferred();
    listVisitedPlaces.mockReturnValue(load.promise);
    const { result } = renderHookWithSessionActions(() => ({
      first: useVisitedPlacesLoader('us-state'),
      second: useVisitedPlacesLoader('us-state'),
      ...useObservedState(),
    }));

    act(() => result.current.startSession(ALICE));

    expect(result.current.first.status).toBe('loading');
    expect(listVisitedPlaces).toHaveBeenCalledTimes(1);
    expect(listVisitedPlaces).toHaveBeenCalledWith(ALICE, 'us-state');

    await act(async () => load.resolve(['06', '36']));

    expect(result.current.states).toEqual({ '06': true, '36': true });
    expect(result.current.first.status).toBe('ready');
    expect(result.current.second.status).toBe('ready');
    expect(listVisitedPlaces).toHaveBeenCalledTimes(1);
  });

  it('discards a response that arrives after the session ended', async () => {
    setGuestPlaceVisited('us-state', '32', true);
    const load = deferred();
    listVisitedPlaces.mockReturnValue(load.promise);
    const { result } = renderLoader();
    act(() => result.current.startSession(ALICE));

    act(() => result.current.endSession('LOGOUT'));
    await act(async () => load.resolve(['06']));

    expect(result.current.session).toBeNull();
    expect(result.current.states).toEqual({ '32': true });
    expect(result.current.loadStatus).toEqual({});
  });

  it('discards the previous session\'s response when another session starts', async () => {
    const aliceLoad = deferred();
    const bobLoad = deferred();
    listVisitedPlaces.mockReturnValueOnce(aliceLoad.promise).mockReturnValueOnce(bobLoad.promise);
    const { result } = renderLoader();
    act(() => result.current.startSession(ALICE));

    act(() => result.current.startSession(BOB));
    expect(listVisitedPlaces).toHaveBeenLastCalledWith(BOB, 'us-state');
    await act(async () => aliceLoad.resolve(['06']));

    expect(result.current.states).toEqual({});
    expect(result.current.loader.status).toBe('loading');

    await act(async () => bobLoad.resolve(['36']));

    expect(result.current.states).toEqual({ '36': true });
    expect(result.current.loader.status).toBe('ready');
  });

  it('reports a failed load as an error, and retry loads again', async () => {
    listVisitedPlaces.mockRejectedValueOnce({ kind: 'FAILURE' }).mockResolvedValueOnce(['06']);
    const { result } = renderLoader();

    await act(async () => result.current.startSession(ALICE));
    expect(result.current.loader.status).toBe('error');

    await act(async () => result.current.loader.retry());

    expect(listVisitedPlaces).toHaveBeenCalledTimes(2);
    expect(result.current.loader.status).toBe('ready');
    expect(result.current.states).toEqual({ '06': true });
  });

  it('ends the session when the load is rejected with AUTH_ERROR', async () => {
    listVisitedPlaces.mockRejectedValue({ kind: 'AUTH_ERROR' });
    const { result } = renderLoader();

    await act(async () => result.current.startSession(ALICE));

    expect(result.current.session).toBeNull();
    expect(result.current.signOutReason).toBe('SESSION_ENDED');
    expect(signOutCurrentUser).toHaveBeenCalledTimes(1);
  });
});

describe('usePlaceVisitToggle', () => {
  function renderToggle() {
    return renderHookWithSessionActions(() => ({
      toggle: usePlaceVisitToggle('us-state'),
      ...useObservedState(),
    }));
  }

  // Each save waits until the test settles the deferred for its place.
  function deferSavesByPlace() {
    const saves = {};
    saveVisitedPlace.mockImplementation((_session, _placeCategory, placeId) => {
      saves[placeId] = deferred();
      return saves[placeId].promise;
    });
    return saves;
  }

  it('stores a guest\'s change in this browser and shows the local-save notice, without the API', async () => {
    const { result } = renderToggle();

    await act(() => result.current.toggle('06'));

    expect(result.current.states).toEqual({ '06': true });
    expect(result.current.pendingStates).toEqual({});
    expect(result.current.notice).toEqual({ placeCategory: 'us-state', placeId: '06' });
    expect(
      JSON.parse(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY))['us-state']
    ).toEqual({ '06': true });
    expect(saveVisitedPlace).not.toHaveBeenCalled();
  });

  it('shows a signed-in change at once, keeps it pending while saving, and clears pending on success', async () => {
    const saves = deferSavesByPlace();
    const { result } = renderToggle();
    act(() => result.current.startSession(ALICE));

    let saving;
    act(() => {
      saving = result.current.toggle('06');
    });

    expect(saveVisitedPlace).toHaveBeenCalledWith(ALICE, 'us-state', '06', true);
    expect(result.current.states).toEqual({ '06': true });
    expect(result.current.pendingStates).toEqual({ '06': true });

    await act(async () => {
      saves['06'].resolve({});
      await saving;
    });

    expect(result.current.states).toEqual({ '06': true });
    expect(result.current.pendingStates).toEqual({});
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
  });

  it('reverts a failed save and shows its error kind', async () => {
    saveVisitedPlace.mockRejectedValue({ kind: 'TIMEOUT' });
    const { result } = renderToggle();
    act(() => {
      result.current.startSession(ALICE);
      result.current.setVisited({ ...emptyPlaceIdsByCategory(), 'us-state': { '36': true } });
    });

    await act(() => result.current.toggle('36'));

    expect(saveVisitedPlace).toHaveBeenCalledWith(ALICE, 'us-state', '36', false);
    expect(result.current.states).toEqual({ '36': true });
    expect(result.current.pendingStates).toEqual({});
    expect(result.current.toast).toEqual({ kind: 'TIMEOUT' });
  });

  it('ends the session when a save is rejected with AUTH_ERROR', async () => {
    saveVisitedPlace.mockRejectedValue({ kind: 'AUTH_ERROR' });
    const { result } = renderToggle();
    act(() => result.current.startSession(ALICE));

    await act(() => result.current.toggle('06'));

    expect(result.current.session).toBeNull();
    expect(result.current.signOutReason).toBe('SESSION_ENDED');
    expect(result.current.toast).toEqual({ kind: 'AUTH_ERROR' });
    expect(result.current.states).toEqual({});
  });

  it('ignores clicks on a place whose save is in flight', () => {
    deferSavesByPlace();
    const { result } = renderToggle();
    act(() => result.current.startSession(ALICE));

    act(() => {
      result.current.toggle('06');
    });
    act(() => {
      result.current.toggle('06');
    });

    expect(saveVisitedPlace).toHaveBeenCalledTimes(1);
    expect(result.current.states).toEqual({ '06': true });
  });

  // Clicking a second place before the first place's save finishes must not
  // let either save overwrite the other place.
  it.each([
    ['06', '36'],
    ['36', '06'],
  ])('keeps both places marked when two saves finish in either order (%s first)', async (firstToSettle, secondToSettle) => {
    const saves = deferSavesByPlace();
    const { result } = renderToggle();
    act(() => result.current.startSession(ALICE));

    const savingByPlace = {};
    act(() => {
      savingByPlace['06'] = result.current.toggle('06');
    });
    act(() => {
      savingByPlace['36'] = result.current.toggle('36');
    });
    expect(result.current.pendingStates).toEqual({ '06': true, '36': true });

    await act(async () => {
      saves[firstToSettle].resolve({});
      await savingByPlace[firstToSettle];
    });
    expect(result.current.states).toEqual({ '06': true, '36': true });

    await act(async () => {
      saves[secondToSettle].resolve({});
      await savingByPlace[secondToSettle];
    });

    expect(result.current.states).toEqual({ '06': true, '36': true });
    expect(result.current.pendingStates).toEqual({});
  });

  it('reverts only the first place when its save fails after the second place\'s save succeeded', async () => {
    const saves = deferSavesByPlace();
    const { result } = renderToggle();
    act(() => result.current.startSession(ALICE));

    let savingCalifornia;
    let savingNewYork;
    act(() => {
      savingCalifornia = result.current.toggle('06');
    });
    act(() => {
      savingNewYork = result.current.toggle('36');
    });

    await act(async () => {
      saves['36'].resolve({});
      await savingNewYork;
    });
    await act(async () => {
      saves['06'].reject({ kind: 'FAILURE' });
      await savingCalifornia;
    });

    expect(result.current.states).toEqual({ '36': true });
    expect(result.current.pendingStates).toEqual({});
    expect(result.current.toast).toEqual({ kind: 'FAILURE' });
  });
});
