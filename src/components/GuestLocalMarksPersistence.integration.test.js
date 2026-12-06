// Integration test (task 17.4): guest local marks persist in this browser's
// localStorage (and survive an unmount/remount) and never trigger a
// Visit_Record_API call.
//
// This spans the real wiring across three layers, rather than testing any
// one of them in isolation (which tasks 14.2-14.5 and
// useStateBoundaryClickHandler.test.js's own unit tests already cover):
//
//   StateBoundaryOverlay (map click -> resolveRegionAtLatLng -> onStateBoundaryClick)
//     -> useStateBoundaryClickHandler (real hook, wired to shared state)
//       -> handleStateBoundaryClick (pure toggle logic)
//         -> apiClient.saveVisitedState (spied; must NEVER be called for a guest)
//
// Requirement 9.1: a guest's marks are remembered, in the shared store for the
// session and in localStorage (GUEST_VISITED_PLACES_STORAGE_KEY) so they are
// still there on a later visit.
// Requirement 9.4: an unauthenticated user's marks are never sent to the
// Visit_Record_API.
//
// Fixtures (REGIONS / makeFakeMap / setUpFakeGoogleMaps) are adapted from
// StateBoundaryOverlay.test.js; the reset-shared-state pattern is adapted
// from useStateBoundaryClickHandler.test.js's `resetSharedState()`.

import React from 'react';
import { render, act } from '@testing-library/react';

import { StateBoundaryOverlay } from './StateBoundaryOverlay';
import { useStateBoundaryClickHandler } from '../state/useStateBoundaryClickHandler';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useToastError,
  useLocalSaveNotice,
} from '../state/sharedState';
import {
  GUEST_VISITED_PLACES_STORAGE_KEY,
  emptyVisitedPlaceIds,
} from '../state/guestVisitedPlacesStorage';

const REGIONS = [
  {
    placeId: 'CA',
    name: 'California',
    polygons: [
      [
        [-10, -10],
        [10, -10],
        [10, 10],
        [-10, 10],
      ],
    ],
  },
  {
    placeId: 'NV',
    name: 'Nevada',
    polygons: [
      [
        [20, 20],
        [30, 20],
        [30, 30],
        [20, 30],
      ],
    ],
  },
];

function makeFakeMap() {
  const listeners = {};
  return {
    addListener: jest.fn((eventName, handler) => {
      listeners[eventName] = handler;
      return { remove: jest.fn() };
    }),
    trigger(eventName, event) {
      listeners[eventName](event);
    },
  };
}

function makeFakePolygon() {
  return {
    setMap: jest.fn(),
    setOptions: jest.fn(),
  };
}

function setUpFakeGoogleMaps() {
  const polygons = [];
  window.google = {
    maps: {
      Polygon: jest.fn().mockImplementation(function Polygon(options) {
        Object.assign(this, makeFakePolygon());
        this.options = options;
        polygons.push(this);
      }),
    },
  };
  return polygons;
}

afterEach(() => {
  delete window.google;
  window.localStorage.clear();
});

function resetSharedState() {
  function Reset() {
    const [, setSession] = useSession();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setToastError] = useToastError();
    const [, setLocalSaveNotice] = useLocalSaveNotice();
    React.useEffect(() => {
      setSession(null);
      setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
      setPendingPlaceIds(emptyVisitedPlaceIds());
      setToastError(null);
      setLocalSaveNotice(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  const { unmount } = render(<Reset />);
  unmount();
}

beforeEach(() => {
  window.localStorage.clear();
  resetSharedState();
});

function readStoredGuestMarks() {
  return JSON.parse(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY));
}

// Sibling probe component reading the shared visited-state map (the
// 'us-state' slice, per task 21.1), following the SessionProbe pattern
// used in LoginPage.test.js.
function VisitedStateIdsProbe() {
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  return (
    <div data-testid="visited-state-ids-probe">
      {JSON.stringify(visitedPlaceIdsByCategory['us-state'])}
    </div>
  );
}

// Wires a REAL onStateBoundaryClick (built from the real
// useStateBoundaryClickHandler hook) into StateBoundaryOverlay -- the
// integration point under test.
function GuestMapHarness({ map, apiClient }) {
  const onStateBoundaryClick = useStateBoundaryClickHandler(apiClient);
  return (
    <>
      <StateBoundaryOverlay map={map} regions={REGIONS} onStateBoundaryClick={onStateBoundaryClick} />
      <VisitedStateIdsProbe />
    </>
  );
}

async function clickMapCenter(map) {
  // handleStateBoundaryClick's settle() resolves asynchronously (even for a
  // guest, it's an async function), so flush that microtask inside act() as
  // well to avoid an act() warning from the resulting setPendingStateIds call.
  await act(async () => {
    map.trigger('click', { latLng: { lat: 0, lng: 0 } });
    await Promise.resolve();
  });
}

describe('Guest local marks persistence (integration)', () => {
  it('stores a mark made while unauthenticated in localStorage, keeps it across a re-render and an unmount/remount, and never calls the Visit_Record_API', async () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const apiClient = { saveVisitedState: jest.fn() };

    const { rerender, unmount, getByTestId } = render(
      <GuestMapHarness map={map} apiClient={apiClient} />
    );

    // Guest/unauthenticated: no session was set (resetSharedState left it
    // null), nothing is stored, and visitedStateIds starts empty.
    expect(getByTestId('visited-state-ids-probe').textContent).toBe(JSON.stringify({}));
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();

    // Click a known region (CA) -- this goes through the real
    // StateBoundaryOverlay -> resolveRegionAtLatLng -> onStateBoundaryClick
    // (useStateBoundaryClickHandler) -> handleStateBoundaryClick chain.
    await clickMapCenter(map);

    expect(getByTestId('visited-state-ids-probe').textContent).toBe(JSON.stringify({ CA: true }));
    // The mark is written to this browser's localStorage, for every category.
    expect(readStoredGuestMarks()).toEqual({
      ...emptyVisitedPlaceIds(),
      'us-state': { CA: true },
    });

    // Re-render the component tree. Because useVisitedPlaceIdsByCategory is
    // shared state (make-shared-state-hook's module-level state), not local
    // component state, the mark must survive this re-render.
    rerender(<GuestMapHarness map={map} apiClient={apiClient} />);

    expect(getByTestId('visited-state-ids-probe').textContent).toBe(JSON.stringify({ CA: true }));

    // A fully new tree (unmount, then mount) still shows the mark, and the
    // stored copy is unchanged.
    unmount();
    const remounted = render(<GuestMapHarness map={makeFakeMap()} apiClient={apiClient} />);

    expect(remounted.getByTestId('visited-state-ids-probe').textContent).toBe(
      JSON.stringify({ CA: true })
    );
    expect(readStoredGuestMarks()['us-state']).toEqual({ CA: true });

    // Requirement 9.4: guest marks never hit the Visit_Record_API, before
    // or after the re-render.
    expect(apiClient.saveVisitedState).not.toHaveBeenCalled();
  });

  it('removes the mark from localStorage when the same place is clicked again', async () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const apiClient = { saveVisitedState: jest.fn() };

    const { getByTestId } = render(<GuestMapHarness map={map} apiClient={apiClient} />);

    await clickMapCenter(map);
    expect(readStoredGuestMarks()['us-state']).toEqual({ CA: true });

    await clickMapCenter(map);

    expect(getByTestId('visited-state-ids-probe').textContent).toBe(JSON.stringify({}));
    expect(readStoredGuestMarks()['us-state']).toEqual({});
    expect(apiClient.saveVisitedState).not.toHaveBeenCalled();
  });
});
