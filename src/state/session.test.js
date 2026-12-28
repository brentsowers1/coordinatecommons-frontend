import { renderHook, act, waitFor } from '@testing-library/react';

import { getSessionGeneration, useSessionActions } from './session';
import {
  useGuestTransferNotice,
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSession,
  useSignOutReason,
  useToastError,
  useVisitedPlaceIdsByCategory,
  useVisitedPlacesLoadStatus,
} from './sharedState';
import { setGuestPlaceVisited } from './guestVisitedPlacesStorage';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import { signOutCurrentUser } from '../services/authenticationService';

jest.mock('../services/authenticationService', () => ({ signOutCurrentUser: jest.fn() }));

const ALICE = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 3600000 };
const US_STATE_CA = { ...emptyPlaceIdsByCategory(), 'us-state': { '06': true } };

function useAllState() {
  const [session, setSession] = useSession();
  const [visited, setVisited] = useVisitedPlaceIdsByCategory();
  const [loadStatus, setLoadStatus] = useVisitedPlacesLoadStatus();
  const [pending, setPending] = usePendingPlaceIds();
  const [notice, setNotice] = useLocalSaveNotice();
  const [toast, setToast] = useToastError();
  const [transferNotice, setTransferNotice] = useGuestTransferNotice();
  const [signOutReason, setSignOutReason] = useSignOutReason();
  return {
    state: { session, visited, loadStatus, pending, notice, toast, transferNotice, signOutReason },
    seed({ session: seededSession = null, signOutReason: seededReason = null } = {}) {
      setSession(seededSession);
      setVisited(US_STATE_CA);
      setLoadStatus({ 'us-state': 'ready' });
      setPending(US_STATE_CA);
      setNotice({ placeCategory: 'us-state', placeId: '06' });
      setToast({ kind: 'FAILURE' });
      setTransferNotice({ transferred: 1, failed: 0 });
      setSignOutReason(seededReason);
    },
    ...useSessionActions(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  jest.clearAllMocks();
});

describe('useSessionActions', () => {
  it('startSession drops the previous place state and sets the session', () => {
    const { result } = renderHook(useAllState);
    act(() => result.current.seed({ signOutReason: 'LOGOUT' }));
    const generation = getSessionGeneration();

    act(() => result.current.startSession(ALICE));

    expect(result.current.state).toEqual({
      session: ALICE,
      visited: emptyPlaceIdsByCategory(),
      loadStatus: {},
      pending: emptyPlaceIdsByCategory(),
      notice: null,
      toast: null,
      transferNotice: { transferred: 1, failed: 0 },
      signOutReason: null,
    });
    expect(getSessionGeneration()).toBe(generation + 1);
  });

  it('ends the local session and asynchronously signs out of Cognito', async () => {
    setGuestPlaceVisited('us-state', '32', true);
    const { result } = renderHook(useAllState);
    act(() => result.current.seed({ session: ALICE }));
    const generation = getSessionGeneration();

    act(() => result.current.endSession('SESSION_ENDED'));

    await waitFor(() => expect(signOutCurrentUser).toHaveBeenCalledTimes(1));
    expect(result.current.state).toEqual({
      session: null,
      visited: { ...emptyPlaceIdsByCategory(), 'us-state': { '32': true } },
      loadStatus: {},
      pending: emptyPlaceIdsByCategory(),
      notice: null,
      toast: null,
      transferNotice: null,
      signOutReason: 'SESSION_ENDED',
    });
    expect(getSessionGeneration()).toBe(generation + 1);
  });

  it('endSession does nothing without a session', () => {
    const { result } = renderHook(useAllState);
    act(() => result.current.seed());
    const before = result.current.state;
    const generation = getSessionGeneration();

    act(() => result.current.endSession('LOGOUT'));

    expect(signOutCurrentUser).not.toHaveBeenCalled();
    expect(result.current.state).toEqual(before);
    expect(getSessionGeneration()).toBe(generation);
  });
});
