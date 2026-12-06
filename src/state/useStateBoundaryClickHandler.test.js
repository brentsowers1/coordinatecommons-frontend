// Unit tests for useStateBoundaryClickHandler (task 14.6): the wiring
// between the pure `handlePlaceBoundaryClick` orchestration function and
// the Shared_State_Store (useSession/useVisitedPlaceIdsByCategory/
// usePendingPlaceIds/useToastError). Properties 10-13 already cover handlePlaceBoundaryClick
// itself (tasks 14.2-14.5); these tests only cover that the wiring applies
// the optimistic update, then the settled result, and surfaces a toast
// error on revert (Requirements 5.3, 9.4).

import React from 'react';
import { render, screen, fireEvent, waitFor, act, renderHook } from '@testing-library/react';

import { useStateBoundaryClickHandler } from './useStateBoundaryClickHandler';
import {
  useVisitedPlacesLoader,
  updateVisitedPlacesCache,
  clearVisitedPlacesCache,
} from './useVisitedPlacesLoader';
import {
  useSession,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useToastError,
  useLocalSaveNotice,
} from './sharedState';
import { loadGuestVisitedPlaceIds, emptyVisitedPlaceIds } from './guestVisitedPlacesStorage';
import { PLACE_CATEGORIES } from '../routing/routes';

jest.mock('./useVisitedPlacesLoader', () => {
  const actual = jest.requireActual('./useVisitedPlacesLoader');
  return {
    ...actual,
    updateVisitedPlacesCache: jest.fn(actual.updateVisitedPlacesCache),
  };
});

function Harness({ apiClient, category = 'us-state' }) {
  const onStateBoundaryClick = useStateBoundaryClickHandler(apiClient);
  const [, setSession] = useSession();
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [pendingPlaceIds] = usePendingPlaceIds();
  const visitedStateIds = visitedPlaceIdsByCategory[category];
  const pendingStateIds = pendingPlaceIds[category];
  const [toastError] = useToastError();

  return (
    <div>
      <span data-testid="visited">{JSON.stringify(visitedStateIds)}</span>
      <span data-testid="pending">{JSON.stringify(pendingStateIds)}</span>
      <span data-testid="toastError">{JSON.stringify(toastError)}</span>
      <button onClick={() => setSession({ username: 'alice', accessToken: 'tok', expiresAt: Date.now() + 100000 })}>
        sign in
      </button>
      <button onClick={() => setSession(null)}>sign out</button>
      <button onClick={() => onStateBoundaryClick('CA')}>click CA</button>
    </div>
  );
}

// Sets the Selected_Place_Category for the duration of the test (the shared
// store is reset in beforeEach).
function CategorySetter({ category }) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  React.useEffect(() => {
    setSelectedPlaceCategory(category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function emptyPendingPlaceIds() {
  return Object.fromEntries(PLACE_CATEGORIES.map((category) => [category, {}]));
}

function resetSharedState() {
  function Reset() {
    const [, setSession] = useSession();
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setToastError] = useToastError();
    const [, setLocalSaveNotice] = useLocalSaveNotice();
    React.useEffect(() => {
      setLocalSaveNotice(null);
      setSession(null);
      setSelectedPlaceCategory('us-state');
      setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
      setPendingPlaceIds(emptyPendingPlaceIds());
      setToastError(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  const { unmount } = render(<Reset />);
  unmount();
}

// Waits for the click's save to settle, which the hook applies from a promise
// callback after the click handler has returned.
async function waitForNoPendingSaves() {
  await waitFor(() =>
    expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({}))
  );
}

// Module-level state shared across tests: local storage, the loader's
// per-category cache, global.fetch and the shared-state store.
let originalFetch;

beforeEach(() => {
  originalFetch = global.fetch;
  window.localStorage.clear();
  clearVisitedPlacesCache();
  resetSharedState();
  updateVisitedPlacesCache.mockClear();
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('useStateBoundaryClickHandler', () => {
  it('applies the optimistic update immediately, then the settled result on a successful authenticated save', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));

    // Optimistic update: CA marked visited and pending immediately.
    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));
    expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({ CA: true }));

    await waitForNoPendingSaves();

    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));
    expect(screen.getByTestId('toastError').textContent).toBe(JSON.stringify(null));
    expect(apiClient.saveVisitedState).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: 'tok' }),
      'us-state',
      'CA',
      true
    );
  });

  it('reverts the optimistic update and surfaces the rejection as a toast error when the save fails', async () => {
    const apiClient = {
      saveVisitedState: jest.fn().mockRejectedValue({ kind: 'TIMEOUT' }),
    };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));

    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));

    await waitFor(() =>
      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}))
    );

    expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({}));
    expect(JSON.parse(screen.getByTestId('toastError').textContent)).toEqual({ kind: 'TIMEOUT' });
  });

  it('falls back to a FAILURE toast error when the save rejects without an error value', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockRejectedValue(undefined) };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));

    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('toastError').textContent)).toEqual({ kind: 'FAILURE' })
    );
    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}));
  });

  it('toggles locally and never calls the API when unauthenticated', async () => {
    const apiClient = { saveVisitedState: jest.fn() };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('click CA'));

    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));

    await waitForNoPendingSaves();

    expect(apiClient.saveVisitedState).not.toHaveBeenCalled();
    expect(updateVisitedPlacesCache).not.toHaveBeenCalled();
    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));
  });

  describe('remembering a signed-out visitor\'s marks in this browser', () => {
    function NoticeProbe() {
      const [notice] = useLocalSaveNotice();
      return <span data-testid="notice">{JSON.stringify(notice)}</span>;
    }

    it('stores the mark in local storage and announces it as saved locally', async () => {
      const apiClient = { saveVisitedState: jest.fn() };
      render(
        <>
          <Harness apiClient={apiClient} />
          <NoticeProbe />
        </>
      );

      fireEvent.click(screen.getByText('click CA'));
      await waitForNoPendingSaves();

      expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
      expect(screen.getByTestId('notice').textContent).toBe(
        JSON.stringify({ placeCategory: 'us-state', placeId: 'CA' })
      );
    });

    it('removes the mark from local storage when the place is clicked again', async () => {
      render(<Harness apiClient={{ saveVisitedState: jest.fn() }} />);

      fireEvent.click(screen.getByText('click CA'));
      await waitForNoPendingSaves();
      fireEvent.click(screen.getByText('click CA'));
      await waitForNoPendingSaves();

      expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({});
    });

    it('does not announce a local save when storage cannot be written', async () => {
      jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      render(
        <>
          <Harness apiClient={{ saveVisitedState: jest.fn() }} />
          <NoticeProbe />
        </>
      );

      fireEvent.click(screen.getByText('click CA'));
      await waitForNoPendingSaves();

      expect(screen.getByTestId('notice').textContent).toBe('null');
    });

    it('does not store a signed-in user\'s marks locally', async () => {
      const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };
      render(
        <>
          <Harness apiClient={apiClient} />
          <NoticeProbe />
        </>
      );

      fireEvent.click(screen.getByText('sign in'));
      fireEvent.click(screen.getByText('click CA'));
      await waitForNoPendingSaves();

      expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({});
      expect(screen.getByTestId('notice').textContent).toBe('null');
    });
  });

  it('ignores repeated clicks while a request for that stateId is pending', async () => {
    let resolveSave;
    const apiClient = {
      saveVisitedState: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveSave = resolve;
          })
      ),
    };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));
    fireEvent.click(screen.getByText('click CA'));
    fireEvent.click(screen.getByText('click CA'));

    expect(apiClient.saveVisitedState).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSave(undefined);
      await Promise.resolve();
    });

    await waitForNoPendingSaves();
  });

  describe('a save that settles after the session has changed', () => {
    // Stands in for the session boundary (logout / login) clearing the store
    // and the loader cache while a save is still in flight.
    function clearStoreAtSessionBoundary() {
      function Clear() {
        const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
        const [, setPendingPlaceIds] = usePendingPlaceIds();
        return (
          <button
            onClick={() => {
              setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
              setPendingPlaceIds(emptyPendingPlaceIds());
              clearVisitedPlacesCache();
            }}
          >
            clear store
          </button>
        );
      }
      render(<Clear />);
      fireEvent.click(screen.getByText('clear store'));
    }

    function deferredSave() {
      const deferred = {};
      deferred.promise = new Promise((resolve, reject) => {
        deferred.resolve = resolve;
        deferred.reject = reject;
      });
      return { deferred, apiClient: { saveVisitedState: jest.fn(() => deferred.promise) } };
    }

    async function settleSave(action) {
      await act(async () => {
        action();
        // Let the settle() chain and the hook's then-callback run.
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    it('does not repopulate the store after the user signs out', async () => {
      const { deferred, apiClient } = deferredSave();
      render(<Harness apiClient={apiClient} />);
      fireEvent.click(screen.getByText('sign in'));
      fireEvent.click(screen.getByText('click CA'));
      expect(apiClient.saveVisitedState).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByText('sign out'));
      clearStoreAtSessionBoundary();
      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}));

      await settleSave(() => deferred.resolve(undefined));

      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}));
      expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({}));
      expect(updateVisitedPlacesCache).not.toHaveBeenCalled();
    });

    it('does not repopulate the store after a different session signs in', async () => {
      const { deferred, apiClient } = deferredSave();
      render(<Harness apiClient={apiClient} />);
      fireEvent.click(screen.getByText('sign in'));
      fireEvent.click(screen.getByText('click CA'));

      // 'sign in' stores a new session object each time.
      fireEvent.click(screen.getByText('sign in'));
      clearStoreAtSessionBoundary();

      await settleSave(() => deferred.resolve(undefined));

      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}));
      expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({}));
      expect(updateVisitedPlacesCache).not.toHaveBeenCalled();
    });

    it('does not show a toast error for a save that fails after the user signs out', async () => {
      const { deferred, apiClient } = deferredSave();
      render(<Harness apiClient={apiClient} />);
      fireEvent.click(screen.getByText('sign in'));
      fireEvent.click(screen.getByText('click CA'));

      fireEvent.click(screen.getByText('sign out'));
      clearStoreAtSessionBoundary();

      await settleSave(() => deferred.reject({ kind: 'FAILURE' }));

      expect(screen.getByTestId('toastError').textContent).toBe(JSON.stringify(null));
      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}));
      expect(updateVisitedPlacesCache).not.toHaveBeenCalled();
    });
  });

  // Bugfix regression test (Requirement 15.2): this hook must read the
  // *current* Selected_Place_Category itself -- not a hardcoded
  // 'us-state' -- so saves under any other category send the correct
  // placeCategory/placeType, and update that category's own slice of the
  // per-category stores rather than 'us-state''s.
  it('uses the current (non-us-state) Selected_Place_Category for the save call and for the store slice it reads/writes', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };

    render(<CategorySetter category="canada-state" />);

    render(<Harness apiClient={apiClient} category="canada-state" />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));

    // Optimistic update applied to the 'canada-state' slice.
    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));
    expect(screen.getByTestId('pending').textContent).toBe(JSON.stringify({ CA: true }));

    await waitForNoPendingSaves();

    expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));
    expect(apiClient.saveVisitedState).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: 'tok' }),
      'canada-state',
      'CA',
      true
    );

    // Every other category's slice must remain untouched by a 'canada-state' save.
    function OtherSlicesReader() {
      const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
      const [pendingPlaceIds] = usePendingPlaceIds();
      const others = PLACE_CATEGORIES.filter((category) => category !== 'canada-state');
      return (
        <span data-testid="other-slices">
          {JSON.stringify(others.map((category) => [visitedPlaceIdsByCategory[category], pendingPlaceIds[category]]))}
        </span>
      );
    }
    render(<OtherSlicesReader />);
    expect(screen.getByTestId('other-slices').textContent).toBe(
      JSON.stringify([
        [{}, {}],
        [{}, {}],
        [{}, {}],
      ])
    );
  });

  // Bugfix regression tests: this hook must keep useVisitedPlacesLoader's
  // per-category cache (updateVisitedPlacesCache) in sync with the settled
  // (authoritative) result on BOTH the success path and the
  // reverted-failure path, so a later switch away from and back to this
  // category never causes useVisitedPlacesLoader to reapply stale
  // pre-save data over the shared store (see useVisitedPlacesLoader.js's
  // updateVisitedPlacesCache doc comment for the full bug).
  it('calls updateVisitedPlacesCache with the correct category and final map once a successful save settles', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };
    render(<Harness apiClient={apiClient} category="canada-state" />);
    render(<CategorySetter category="canada-state" />);

    fireEvent.click(screen.getByText('sign in'));

    // Not called yet from the optimistic (pre-settle) update.
    fireEvent.click(screen.getByText('click CA'));
    expect(updateVisitedPlacesCache).not.toHaveBeenCalled();

    await waitForNoPendingSaves();

    expect(updateVisitedPlacesCache).toHaveBeenCalledTimes(1);
    expect(updateVisitedPlacesCache).toHaveBeenCalledWith('canada-state', { CA: true });
  });

  it('calls updateVisitedPlacesCache with the reverted map once a failed save settles', async () => {
    const apiClient = { saveVisitedState: jest.fn().mockRejectedValue({ kind: 'FAILURE' }) };
    render(<Harness apiClient={apiClient} />);

    fireEvent.click(screen.getByText('sign in'));
    fireEvent.click(screen.getByText('click CA'));

    expect(updateVisitedPlacesCache).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({}))
    );

    expect(updateVisitedPlacesCache).toHaveBeenCalledTimes(1);
    expect(updateVisitedPlacesCache).toHaveBeenCalledWith('us-state', {});
  });

  it(
    'end-to-end: a saved place under a non-default category is not lost when switching away and back (reproduces the stale-cache bug)',
    async () => {
      // Seed the loader's cache for 'canada-state' with an empty (pre-save)
      // result, matching the bug scenario: the category was already loaded
      // once before the user clicks a boundary.
      updateVisitedPlacesCache('canada-state', {});
      updateVisitedPlacesCache.mockClear();

      const apiClient = { saveVisitedState: jest.fn().mockResolvedValue(undefined) };

      render(<CategorySetter category="canada-state" />);
      render(<Harness apiClient={apiClient} category="canada-state" />);

      fireEvent.click(screen.getByText('sign in'));
      fireEvent.click(screen.getByText('click CA'));

      await waitForNoPendingSaves();
      expect(screen.getByTestId('visited').textContent).toBe(JSON.stringify({ CA: true }));

      // Simulate switching away to a different category and back: remount
      // useVisitedPlacesLoader for the same category, as MapView would do.
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy;

      const reMount = renderHook(() =>
        useVisitedPlacesLoader(
          { username: 'alice', accessToken: 'tok', expiresAt: Date.now() + 100000 },
          'canada-state'
        )
      );

      // The just-saved place must still be present -- NOT the stale
      // pre-save {} that was cached before the click -- and no new fetch
      // should have been issued (it's served straight from the
      // now-updated cache).
      expect(reMount.result.current.status).toBe('ready');
      expect(reMount.result.current.visitedPlaceIds).toEqual({ CA: true });
      expect(fetchSpy).not.toHaveBeenCalled();

      reMount.unmount();
    }
  );
});
