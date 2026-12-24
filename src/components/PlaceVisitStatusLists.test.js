// PlaceVisitStatusLists summarizes the places on screen (the `places` prop)
// by visited status: names in two columns when few enough are on screen,
// otherwise counts per parent for counties and only the summary for others.

import { render, screen, within } from '@testing-library/react';

import { MAXIMUM_LISTED_PLACES, PlaceVisitStatusLists } from './PlaceVisitStatusLists';
import { getPlaceCategory } from '../data/placeCategories';

const PLACES = [
  { placeId: '06', name: 'California' },
  { placeId: '36', name: 'New York' },
];

function renderStateLists(visitedPlaceIds) {
  return render(
    <PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={visitedPlaceIds} />
  );
}

/** The first `count` catalog places of a category, as MapView passes them. */
const catalogPlaces = (placeCategory, count) => getPlaceCategory(placeCategory).places.slice(0, count);

describe('PlaceVisitStatusLists', () => {
  it('lists each place in exactly one column by visited status, under a count of the visited ones', () => {
    renderStateLists({ '06': true });

    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('States in this view');
    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent('1 of 2 visited.');
    expect(screen.getByTestId('visited-state-item-06')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-06')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-visited-state-item-36')).toBeInTheDocument();
    expect(screen.queryByTestId('visited-state-item-36')).not.toBeInTheDocument();
  });

  it('moves a place between columns when visitedPlaceIds changes', () => {
    const { rerender } = renderStateLists({});
    expect(screen.getByTestId('not-visited-state-item-36')).toBeInTheDocument();

    rerender(<PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={{ '36': true }} />);

    expect(screen.getByTestId('visited-state-item-36')).toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-state-item-36')).not.toBeInTheDocument();
  });

  it('describes empty columns', () => {
    const { rerender } = renderStateLists({ '06': true, '36': true });
    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();

    rerender(<PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={{}} />);
    expect(screen.queryByTestId('visited-states-list')).not.toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('says so when no place is on screen', () => {
    render(<PlaceVisitStatusLists placeCategory="country" places={[]} visitedPlaceIds={{}} />);

    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent('No countries in this view.');
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.queryByTestId('places-in-view-zoom-hint')).not.toBeInTheDocument();
  });

  it(`lists up to ${MAXIMUM_LISTED_PLACES} places by name`, () => {
    render(
      <PlaceVisitStatusLists
        placeCategory="us-county"
        places={catalogPlaces('us-county', MAXIMUM_LISTED_PLACES)}
        visitedPlaceIds={{}}
      />
    );

    expect(screen.getByTestId('not-visited-states-list').children).toHaveLength(MAXIMUM_LISTED_PLACES);
    expect(screen.queryByTestId('places-in-view-parents')).not.toBeInTheDocument();
    expect(screen.queryByTestId('places-in-view-zoom-hint')).not.toBeInTheDocument();
  });

  it('counts too many counties per state instead of naming them', () => {
    // Alabama's 67 counties, plus two of Alaska's.
    const alabama = catalogPlaces('us-county', 67);
    expect(alabama.every(({ parentId }) => parentId === '01')).toBe(true);
    const alaska = getPlaceCategory('us-county').places.filter(({ parentId }) => parentId === '02').slice(0, 2);
    const visitedPlaceIds = { [alabama[0].placeId]: true, [alabama[1].placeId]: true, [alaska[0].placeId]: true };

    render(
      <PlaceVisitStatusLists
        placeCategory="us-county"
        places={[...alaska, ...alabama]}
        visitedPlaceIds={visitedPlaceIds}
      />
    );

    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Counties in this view');
    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent('3 of 69 visited.');
    expect(screen.queryByTestId('visited-states-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    const table = screen.getByTestId('places-in-view-parents');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'State',
      'Visited',
    ]);
    expect(within(table).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      'Alabama2 of 67',
      'Alaska1 of 2',
    ]);
    expect(screen.getByTestId('places-in-view-parent-01')).toBeInTheDocument();
    expect(screen.getByTestId('places-in-view-zoom-hint')).toHaveTextContent('Zoom in to list counties by name.');
  });

  it('shows only the count for too many places without a parent category', () => {
    const countries = catalogPlaces('country', MAXIMUM_LISTED_PLACES + 1);

    render(
      <PlaceVisitStatusLists
        placeCategory="country"
        places={countries}
        visitedPlaceIds={{ [countries[0].placeId]: true }}
      />
    );

    expect(screen.getByTestId('places-in-view-summary')).toHaveTextContent(
      `1 of ${MAXIMUM_LISTED_PLACES + 1} visited.`
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByTestId('places-in-view-zoom-hint')).toHaveTextContent('Zoom in to list countries by name.');
  });
});
