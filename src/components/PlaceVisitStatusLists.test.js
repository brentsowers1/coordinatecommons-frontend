// PlaceVisitStatusLists splits the `places` prop into visited and not-visited
// columns using the `visitedPlaceIds` prop.

import { render, screen } from '@testing-library/react';

import { PlaceVisitStatusLists } from './PlaceVisitStatusLists';

const PLACES = [
  { placeId: 'CA', name: 'California' },
  { placeId: 'NY', name: 'New York' },
];

describe('PlaceVisitStatusLists', () => {
  it('lists each place in exactly one column by visited status', () => {
    render(<PlaceVisitStatusLists places={PLACES} visitedPlaceIds={{ CA: true }} />);

    expect(screen.getByTestId('visited-state-item-CA')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-CA')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-NY')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-NY')).not.toBeInTheDocument();
  });

  it('moves a place between columns when visitedPlaceIds changes', () => {
    const { rerender } = render(<PlaceVisitStatusLists places={PLACES} visitedPlaceIds={{}} />);
    expect(screen.getByTestId('not-visited-state-item-NY')).toBeInTheDocument();

    rerender(<PlaceVisitStatusLists places={PLACES} visitedPlaceIds={{ NY: true }} />);

    expect(screen.getByTestId('visited-state-item-NY')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-NY')).not.toBeInTheDocument();
  });

  it('shows "None yet" for an empty column', () => {
    render(<PlaceVisitStatusLists places={PLACES} visitedPlaceIds={{ CA: true, NY: true }} />);

    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('shows the county heading and at most 50 rows per column for counties', () => {
    const counties = Array.from({ length: 60 }, (_, index) => ({
      placeId: String(1000 + index),
      name: `County ${1000 + index}`,
    }));

    render(<PlaceVisitStatusLists places={counties} visitedPlaceIds={{}} isCounty />);

    expect(screen.getByRole('heading', { name: 'Counties in this map area' })).toBeInTheDocument();
    expect(screen.getByTestId('not-visited-states-list').children).toHaveLength(50);
  });
});
