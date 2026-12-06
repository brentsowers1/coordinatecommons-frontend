import React from 'react';
import { render, screen, act } from '@testing-library/react';

import { PlaceInfoPanel, useIsHoverCapable } from './PlaceInfoPanel';
import {
  useSelectedPlaceCategory,
  useInfoPanelPlaceId,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useLocalSaveNotice,
} from '../state/sharedState';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';
import { PLACE_CATEGORIES } from '../routing/routes';

function emptyPendingPlaceIds() {
  return Object.fromEntries(PLACE_CATEGORIES.map((placeCategory) => [placeCategory, {}]));
}

// The shared-state hooks live at module scope and would otherwise persist
// across tests in this file, so every test starts from (and leaves behind)
// their defaults. `seedSharedState` mounts a throwaway harness that writes the
// given values and unmounts, so the component under test starts from them.
function seedSharedState({
  selectedPlaceCategory = 'us-state',
  infoPanelPlaceId = null,
  visitedPlaceIdsByCategory = emptyVisitedPlaceIds(),
  pendingPlaceIds = emptyPendingPlaceIds(),
  localSaveNotice = null,
} = {}) {
  function Harness() {
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setPendingPlaceIds] = usePendingPlaceIds();
    const [, setLocalSaveNotice] = useLocalSaveNotice();
    React.useEffect(() => {
      setSelectedPlaceCategory(selectedPlaceCategory);
      setInfoPanelPlaceId(infoPanelPlaceId);
      setVisitedPlaceIdsByCategory(visitedPlaceIdsByCategory);
      setPendingPlaceIds(pendingPlaceIds);
      setLocalSaveNotice(localSaveNotice);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  const { unmount } = render(<Harness />);
  unmount();
}

// Builds a per-category `{ [placeCategory]: { ...placeIds } }` object with
// every category present.
function byCategory(overrides) {
  return { ...emptyVisitedPlaceIds(), ...overrides };
}

beforeEach(() => {
  seedSharedState();
});

afterEach(() => {
  jest.useRealTimers();
  delete window.matchMedia;
  seedSharedState();
});

// Unit test for the fixed (non-tooltip) positioning of the State_Info_Panel
// (task 15.7).
// Feature: state-visit-tracker, Requirements: 10.1
describe('PlaceInfoPanel - fixed (non-tooltip) positioning', () => {
  it('renders with a static position, not absolute/fixed/sticky as a cursor-following tooltip would', () => {
    render(<PlaceInfoPanel regions={[]} />);

    expect(screen.getByTestId('state-info-panel')).toHaveStyle({ position: 'static' });
  });

  it('does not set any top/left offsets tied to a cursor position', () => {
    render(<PlaceInfoPanel regions={[]} />);

    const panel = screen.getByTestId('state-info-panel');

    expect(panel.style.top).toBe('');
    expect(panel.style.left).toBe('');
  });
});

// Unit tests for the "saving..." indicator (a real, user-visible signal for
// the in-flight-save lifecycle already tracked internally by
// `usePendingPlaceIds`).
// Feature: state-visit-tracker, Requirements: 5.1, 5.2
describe('PlaceInfoPanel - "saving..." indicator', () => {
  const CA_REGION = { placeId: 'CA', name: 'California' };

  function setUpSharedState({ infoPanelPlaceId = null, pendingPlaceIds = {} } = {}) {
    seedSharedState({
      selectedPlaceCategory: 'us-state',
      infoPanelPlaceId,
      pendingPlaceIds: { ...emptyPendingPlaceIds(), 'us-state': pendingPlaceIds },
    });
  }

  it('renders when the targeted state\'s placeId is a key in pendingPlaceIds', () => {
    setUpSharedState({ infoPanelPlaceId: 'CA', pendingPlaceIds: { CA: true } });

    render(<PlaceInfoPanel regions={[CA_REGION]} />);

    expect(screen.getByTestId('state-info-panel-saving')).toBeInTheDocument();
    // Existing content rendering must be unaffected.
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Not visited');
  });

  it('does not render when nothing is targeted (placeholder shown)', () => {
    setUpSharedState({ infoPanelPlaceId: null, pendingPlaceIds: { CA: true } });

    render(<PlaceInfoPanel regions={[CA_REGION]} />);

    expect(screen.getByTestId('state-info-panel-placeholder')).toBeInTheDocument();
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });

  it('does not render when the targeted state is not pending (content shown, but not saving)', () => {
    setUpSharedState({ infoPanelPlaceId: 'CA', pendingPlaceIds: {} });

    render(<PlaceInfoPanel regions={[CA_REGION]} />);

    expect(screen.getByTestId('state-info-panel-content')).toBeInTheDocument();
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });

  it('does not render when a DIFFERENT state (not the targeted one) is pending', () => {
    setUpSharedState({ infoPanelPlaceId: 'CA', pendingPlaceIds: { NY: true } });

    render(<PlaceInfoPanel regions={[CA_REGION]} />);

    expect(screen.getByTestId('state-info-panel-content')).toBeInTheDocument();
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });

  it('does not render on a read-only (shared) view, even when the targeted place is pending in the viewer\'s store', () => {
    setUpSharedState({ infoPanelPlaceId: 'CA', pendingPlaceIds: { CA: true } });

    render(<PlaceInfoPanel regions={[CA_REGION]} readOnly />);

    expect(screen.getByTestId('state-info-panel-content')).toBeInTheDocument();
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });
});

describe('PlaceInfoPanel - content and placeholder', () => {
  const CA_REGION = { placeId: 'CA', name: 'California' };

  it('renders the neutral state placeholder when nothing is targeted in the us-state category', () => {
    render(<PlaceInfoPanel regions={[]} />);

    expect(screen.getByTestId('state-info-panel-placeholder')).toHaveTextContent(
      'Hover over or click a state to see its name and visited status.'
    );
  });

  it('words the placeholder for counties when the selected category is us-county', () => {
    seedSharedState({ selectedPlaceCategory: 'us-county' });

    render(<PlaceInfoPanel regions={[]} />);

    expect(screen.getByTestId('state-info-panel-placeholder')).toHaveTextContent(
      'Hover over or click a county to see its name and visited status.'
    );
  });

  it('shows visited status from visitedPlaceIdsOverride instead of the viewer\'s own store', () => {
    seedSharedState({
      infoPanelPlaceId: 'CA',
      visitedPlaceIdsByCategory: byCategory({ 'us-state': {} }),
    });

    const { rerender } = render(
      <PlaceInfoPanel regions={[CA_REGION]} visitedPlaceIdsOverride={{ CA: true }} />
    );
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Visited');

    rerender(<PlaceInfoPanel regions={[CA_REGION]} visitedPlaceIdsOverride={{}} />);
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Not visited');
  });

  it('ignores the viewer\'s own visited places when an override is given', () => {
    seedSharedState({
      infoPanelPlaceId: 'CA',
      visitedPlaceIdsByCategory: byCategory({ 'us-state': { CA: true } }),
    });

    render(<PlaceInfoPanel regions={[CA_REGION]} visitedPlaceIdsOverride={{}} />);

    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Not visited');
  });
});

describe('useIsHoverCapable', () => {
  function Probe() {
    return <div data-testid="hover-capable">{String(useIsHoverCapable())}</div>;
  }

  it('is true, asking for a hovering fine pointer, when matchMedia matches', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });

    render(<Probe />);

    expect(window.matchMedia).toHaveBeenCalledWith('(hover: hover) and (pointer: fine)');
    expect(screen.getByTestId('hover-capable')).toHaveTextContent('true');
  });

  it('is false when matchMedia does not match (touch-only device)', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });

    render(<Probe />);

    expect(screen.getByTestId('hover-capable')).toHaveTextContent('false');
  });

  it('falls back to true when matchMedia is not available', () => {
    expect(window.matchMedia).toBeUndefined();

    render(<Probe />);

    expect(screen.getByTestId('hover-capable')).toHaveTextContent('true');
  });
});

// "Saved locally" confirmation for a signed-out visitor's click.
describe('PlaceInfoPanel - "Saved locally" confirmation', () => {
  const CA_REGION = { placeId: 'CA', name: 'California' };
  const NV_REGION = { placeId: 'NV', name: 'Nevada' };

  it('shows "Saved locally" for the place that was just saved', () => {
    seedSharedState({
      infoPanelPlaceId: 'CA',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });
    render(<PlaceInfoPanel regions={[CA_REGION, NV_REGION]} />);

    expect(screen.getByTestId('state-info-panel-saved-locally')).toHaveTextContent(
      /^Saved locally$/
    );
  });

  it('does not show it for a different place', () => {
    seedSharedState({
      infoPanelPlaceId: 'NV',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });
    render(<PlaceInfoPanel regions={[CA_REGION, NV_REGION]} />);

    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });

  it('does not show it for a different category', () => {
    seedSharedState({
      selectedPlaceCategory: 'country',
      infoPanelPlaceId: 'CA',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });
    render(<PlaceInfoPanel regions={[CA_REGION]} />);

    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });

  it('does not show it on a read-only (shared) view', () => {
    seedSharedState({
      infoPanelPlaceId: 'CA',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });
    render(<PlaceInfoPanel regions={[CA_REGION]} readOnly />);

    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });

  it('is still visible just before 3 seconds have passed and gone once they have', () => {
    jest.useFakeTimers();
    seedSharedState({
      infoPanelPlaceId: 'CA',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });
    render(<PlaceInfoPanel regions={[CA_REGION]} />);
    expect(screen.getByTestId('state-info-panel-saved-locally')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(2999);
    });
    expect(screen.getByTestId('state-info-panel-saved-locally')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });

  it('restarts the 3 second display time when a new notice object is stored for the same place', () => {
    jest.useFakeTimers();
    seedSharedState({
      infoPanelPlaceId: 'CA',
      localSaveNotice: { placeCategory: 'us-state', placeId: 'CA' },
    });

    let setLocalSaveNotice;
    function NoticeControl() {
      [, setLocalSaveNotice] = useLocalSaveNotice();
      return null;
    }
    render(
      <>
        <NoticeControl />
        <PlaceInfoPanel regions={[CA_REGION]} />
      </>
    );
    expect(screen.getByTestId('state-info-panel-saved-locally')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    // A second click on the same place stores a new notice object.
    act(() => {
      setLocalSaveNotice({ placeCategory: 'us-state', placeId: 'CA' });
    });

    // 2000ms after the second click (4000ms after the first): still showing.
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('state-info-panel-saved-locally')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });
});

// Unit test for reading `useSelectedPlaceCategory` and scoping both
// `visitedPlaceIds` and the pending-ids lookup to it (task 30.1), mirroring
// PlaceVisitStatusLists.test.js's own category-scoping test (task 21.8).
// Feature: state-visit-tracker, Requirements: 15.4
describe('PlaceInfoPanel - Selected_Place_Category scoping', () => {
  const SHARED_PLACE_ID = 'CA';
  const US_REGION = { placeId: SHARED_PLACE_ID, name: 'California' };
  const CANADA_REGION = { placeId: SHARED_PLACE_ID, name: 'Alberta' };

  // 'us-state' slice: CA neither visited nor pending. 'canada-state' slice:
  // CA (standing in for Alberta) both visited AND pending, targeted by the
  // same shared placeId.
  function seedWithCanadaVisitedAndPending(selectedPlaceCategory) {
    seedSharedState({
      selectedPlaceCategory,
      infoPanelPlaceId: SHARED_PLACE_ID,
      visitedPlaceIdsByCategory: byCategory({ 'canada-state': { [SHARED_PLACE_ID]: true } }),
      pendingPlaceIds: { ...emptyPendingPlaceIds(), 'canada-state': { [SHARED_PLACE_ID]: true } },
    });
  }

  it('reflects the currently selected category\'s visited/saving slice, not always the us-state slice', () => {
    // Selecting 'canada-state' must show the canada-state region's name,
    // "Visited", and the saving indicator. `regions` is scoped to just the
    // canada-state region, matching how MapView only ever passes the
    // Selected_Place_Category's own boundary list.
    seedWithCanadaVisitedAndPending('canada-state');

    render(<PlaceInfoPanel regions={[CANADA_REGION]} />);

    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('Alberta \u2014 Visited');
    expect(screen.getByTestId('state-info-panel-saving')).toBeInTheDocument();
  });

  it('switches back to reflecting the us-state slice when the category is switched back to us-state', () => {
    seedWithCanadaVisitedAndPending('canada-state');

    let setSelectedPlaceCategory;
    function CategoryControl() {
      [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
      return null;
    }
    const { rerender } = render(
      <>
        <CategoryControl />
        <PlaceInfoPanel regions={[CANADA_REGION]} />
      </>
    );
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('Alberta \u2014 Visited');
    expect(screen.getByTestId('state-info-panel-saving')).toBeInTheDocument();

    // Once switched back to 'us-state', MapView would pass the us-state
    // region list instead -- simulated here by passing US_REGION.
    act(() => {
      setSelectedPlaceCategory('us-state');
    });
    rerender(
      <>
        <CategoryControl />
        <PlaceInfoPanel regions={[US_REGION]} />
      </>
    );

    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Not visited');
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });
});
