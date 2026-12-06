// Unit tests for PlaceVisitStatusLists (Requirement 11). Follows
// TopNav.test.js's `Setter` harness convention for driving the
// `useVisitedPlaceIdsByCategory`/`useSelectedPlaceCategory` shared-state
// hooks (which live at module scope, persisting across tests in this file)
// before/after rendering the component under test.

import React from 'react';
import { render, screen } from '@testing-library/react';

import { PlaceVisitStatusLists } from './PlaceVisitStatusLists';
import { useVisitedPlaceIdsByCategory, useSelectedPlaceCategory } from '../state/sharedState';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';

const CA_REGION = { placeId: 'CA', name: 'California' };
const NY_REGION = { placeId: 'NY', name: 'New York' };
const REGIONS = [CA_REGION, NY_REGION];

function Setter({ visitedStateIds, selectedPlaceCategory }) {
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  React.useEffect(() => {
    setVisitedPlaceIdsByCategory({ ...emptyVisitedPlaceIds(), 'us-state': visitedStateIds });
    if (selectedPlaceCategory != null) {
      setSelectedPlaceCategory(selectedPlaceCategory);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function setUpSharedState({ visitedStateIds = {}, selectedPlaceCategory } = {}) {
  render(<Setter visitedStateIds={visitedStateIds} selectedPlaceCategory={selectedPlaceCategory} />);
}

// Puts the module-scoped shared state back to its defaults (the harness is
// unmounted straight away).
function resetSharedState() {
  const { unmount } = render(<Setter visitedStateIds={{}} selectedPlaceCategory="us-state" />);
  unmount();
}

beforeEach(() => {
  resetSharedState();
});

afterEach(() => {
  resetSharedState();
});

describe('PlaceVisitStatusLists', () => {
  it('places a region whose stateId is in visitedStateIds in the visited list and not the not-visited list', () => {
    setUpSharedState({ visitedStateIds: { CA: true } });

    render(<PlaceVisitStatusLists regions={REGIONS} />);

    expect(screen.getByTestId('visited-state-item-CA')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-CA')).not.toBeInTheDocument();
  });

  it('places a region whose stateId is NOT in visitedStateIds in the not-visited list and not the visited list', () => {
    setUpSharedState({ visitedStateIds: { CA: true } });

    render(<PlaceVisitStatusLists regions={REGIONS} />);

    expect(screen.getByTestId('not-visited-state-item-NY')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-NY')).not.toBeInTheDocument();
  });

  it('reflects a visitedStateIds change without needing a re-mount', () => {
    setUpSharedState({ visitedStateIds: {} });

    render(<PlaceVisitStatusLists regions={REGIONS} />);

    expect(screen.queryByTestId('visited-state-item-NY')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-NY')).toBeInTheDocument();

    // Drive the shared-state hook again, simulating a click on the map
    // marking NY as visited, WITHOUT unmounting/remounting PlaceVisitStatusLists.
    render(<Setter visitedStateIds={{ NY: true }} />);

    expect(screen.getByTestId('visited-state-item-NY')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-NY')).not.toBeInTheDocument();
  });

  it('renders the empty-list placeholder when a column has zero entries', () => {
    setUpSharedState({ visitedStateIds: { CA: true, NY: true } });

    render(<PlaceVisitStatusLists regions={REGIONS} />);

    // notVisited is empty: no <ul>, just the "None yet" placeholder.
    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('uses a public override instead of the viewer shared-state slice', () => {
    setUpSharedState({ visitedStateIds: { CA: true } });

    render(
      <PlaceVisitStatusLists
        regions={REGIONS}
        visitedPlaceIdsOverride={{ NY: true }}
      />
    );

    expect(screen.getByTestId('visited-state-item-NY')).toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-CA')).toBeInTheDocument();
  });

  it('partitions using the Selected_Place_Category slice, not always the us-state slice', () => {
    // Populate the 'us-state' slice with CA visited, and the
    // 'canada-state' slice with NY -- reused here only as an arbitrary
    // placeId, not implying it's an actual Canadian province -- visited,
    // then select 'canada-state'. The component must partition using the
    // 'canada-state' slice (NY visited, CA not), proving it is not
    // hardcoded to 'us-state'.
    function FullSetter() {
      const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
      const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
      React.useEffect(() => {
        setVisitedPlaceIdsByCategory({
          ...emptyVisitedPlaceIds(),
          'us-state': { CA: true },
          'canada-state': { NY: true },
        });
        setSelectedPlaceCategory('canada-state');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    }

    render(<FullSetter />);

    render(<PlaceVisitStatusLists regions={REGIONS} />);

    expect(screen.getByTestId('visited-state-item-NY')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-CA')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-CA')).toBeInTheDocument();
  });
});

describe('PlaceVisitStatusLists - county lists', () => {
  const MAXIMUM_ROWS = 50;
  const VISITED_COUNT = 60;
  const NOT_VISITED_COUNT = 55;

  // Names are zero-padded so the component's alphabetical order matches the
  // numeric order.
  function countyRegions(prefix, count) {
    return Array.from({ length: count }, (_, index) => {
      const number = String(index + 1).padStart(3, '0');
      return { placeId: `${prefix}${number}`, name: `${prefix} County ${number}` };
    });
  }

  const VISITED_COUNTIES = countyRegions('V', VISITED_COUNT);
  const NOT_VISITED_COUNTIES = countyRegions('N', NOT_VISITED_COUNT);
  const ALL_COUNTIES = [...VISITED_COUNTIES, ...NOT_VISITED_COUNTIES];
  const VISITED_IDS = Object.fromEntries(VISITED_COUNTIES.map(({ placeId }) => [placeId, true]));

  it('shows at most 50 entries in each column, keeping the first alphabetically', () => {
    setUpSharedState({ visitedStateIds: {}, selectedPlaceCategory: 'us-county' });

    render(
      <PlaceVisitStatusLists
        regions={ALL_COUNTIES}
        isCounty
        visitedPlaceIdsOverride={VISITED_IDS}
      />
    );

    const visitedItems = screen.getByTestId('visited-states-list').querySelectorAll('li');
    const notVisitedItems = screen.getByTestId('not-visited-states-list').querySelectorAll('li');
    expect(visitedItems).toHaveLength(MAXIMUM_ROWS);
    expect(notVisitedItems).toHaveLength(MAXIMUM_ROWS);

    expect(screen.getByTestId('visited-state-item-V001')).toBeInTheDocument();
    expect(screen.getByTestId('visited-state-item-V050')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-V051')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-N050')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-N051')).not.toBeInTheDocument();
  });

  it('does not cap a column that has 50 or fewer entries', () => {
    render(
      <PlaceVisitStatusLists
        regions={countyRegions('V', 3)}
        isCounty
        visitedPlaceIdsOverride={{ V001: true, V002: true, V003: true }}
      />
    );

    expect(screen.getByTestId('visited-states-list').querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('shows the county heading and the "up to 50 counties" explanation', () => {
    render(<PlaceVisitStatusLists regions={REGIONS} isCounty />);

    expect(screen.getByRole('heading', { name: 'Counties in this map area' })).toBeInTheDocument();
    expect(
      screen.getByText('Move or zoom the map to see other counties. Each list shows up to 50 counties.')
    ).toBeInTheDocument();
  });

  it('shows neither the county heading nor a row cap for other categories', () => {
    render(
      <PlaceVisitStatusLists
        regions={ALL_COUNTIES}
        visitedPlaceIdsOverride={VISITED_IDS}
      />
    );

    expect(screen.queryByText('Counties in this map area')).not.toBeInTheDocument();
    expect(screen.getByTestId('visited-states-list').querySelectorAll('li')).toHaveLength(VISITED_COUNT);
    expect(screen.getByTestId('not-visited-states-list').querySelectorAll('li')).toHaveLength(
      NOT_VISITED_COUNT
    );
  });
});