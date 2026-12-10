// PlaceVisitStatusLists splits the `places` prop into visited and not-visited
// columns using the `visitedPlaceIds` prop.

import { render, screen } from '@testing-library/react';

import { PlaceVisitStatusLists } from './PlaceVisitStatusLists';

const PLACES = [
  { placeId: '06', name: 'California' },
  { placeId: '36', name: 'New York' },
];

function renderStateLists(visitedPlaceIds) {
  return render(
    <PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={visitedPlaceIds} />
  );
}

describe('PlaceVisitStatusLists', () => {
  it('lists each place in exactly one column by visited status', () => {
    renderStateLists({ '06': true });

    expect(screen.getByTestId('visited-state-item-06')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-06')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-36')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-36')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('moves a place between columns when visitedPlaceIds changes', () => {
    const { rerender } = renderStateLists({});
    expect(screen.getByTestId('not-visited-state-item-36')).toBeInTheDocument();

    rerender(<PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={{ '36': true }} />);

    expect(screen.getByTestId('visited-state-item-36')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-36')).not.toBeInTheDocument();
  });

  it('shows "None yet" for an empty column', () => {
    renderStateLists({ '06': true, '36': true });

    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('shows the map-area heading and at most 50 rows per column for counties', () => {
    const counties = Array.from({ length: 60 }, (_, index) => ({
      placeId: String(10000 + index),
      name: `County ${10000 + index}`,
    }));

    render(<PlaceVisitStatusLists placeCategory="us-county" places={counties} visitedPlaceIds={{}} />);

    expect(screen.getByRole('heading', { name: 'Counties in this map area' })).toBeInTheDocument();
    expect(screen.getByText(/Each list shows up to 50 counties\./)).toBeInTheDocument();
    expect(screen.getByTestId('not-visited-states-list').children).toHaveLength(50);
  });
});
