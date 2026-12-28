// PlaceVisitStatusLists summarizes the places on screen (the `places` prop)
// by visited status: names in two columns when few enough are on screen,
// otherwise counts per parent for counties and only the summary for others.

import { render, screen, within } from '@testing-library/react';
import statePlaces from '../data/catalogs/generated/us-state-places.json';
import countyPlaces from '../data/catalogs/generated/us-county-places.json';
import countryPlaces from '../data/catalogs/generated/country-places.json';

import { MAXIMUM_LISTED_PLACES, PlaceVisitStatusLists } from './PlaceVisitStatusLists';
jest.mock('../data/placeCatalogs', () => ({
  usePlaceCatalog: (placeCategory) => ({
    status: 'ready',
    places:
      placeCategory === 'us-state'
        ? require('../data/catalogs/generated/us-state-places.json')
        : [],
  }),
}));

const PLACES = [
  { placeId: '06', name: 'California' },
  { placeId: '36', name: 'New York' },
];

function renderStateLists(visitedPlaceIds) {
  return render(
    <PlaceVisitStatusLists placeCategory="us-state" places={PLACES} visitedPlaceIds={visitedPlaceIds} />
  );
}

const summaryText = () => screen.getByTestId('places-in-view-summary').textContent;

const catalogsByCategory = {
  'us-state': statePlaces,
  'us-county': countyPlaces,
  country: countryPlaces,
};

/** The first `count` catalog places of a category, as MapView passes them. */
const catalogPlaces = (placeCategory, count) => catalogsByCategory[placeCategory].slice(0, count);

describe('PlaceVisitStatusLists', () => {
  it('lists each place in exactly one column by visited status, under a one-line summary', () => {
    // Texas is visited but not on screen.
    renderStateLists({ '06': true, '48': true });

    expect(summaryText()).toBe('1 of 2 states on screen visited (50.0%), 2 of 51 total visited (3.9%)');
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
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

  it('leaves out the total when every place is on screen', () => {
    render(
      <PlaceVisitStatusLists
        placeCategory="us-state"
        places={catalogPlaces('us-state', 51)}
        visitedPlaceIds={{ '06': true }}
      />
    );

    expect(summaryText()).toBe('1 of 51 states on screen visited (2.0%)');
  });

  it('uses the singular noun for one place on screen', () => {
    render(<PlaceVisitStatusLists placeCategory="us-county" places={catalogPlaces('us-county', 1)} visitedPlaceIds={{}} />);

    expect(summaryText()).toBe('0 of 1 county on screen visited (0.0%), 0 of 3144 total visited (0.0%)');
  });

  it('says so when no place is on screen', () => {
    render(<PlaceVisitStatusLists placeCategory="country" places={[]} visitedPlaceIds={{ FRA: true }} />);

    expect(summaryText()).toBe('No countries on screen, 1 of 245 total visited (0.4%)');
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

  it('lists the states on screen with all their counties counted, highest share visited first, then by name', () => {
    const countiesOf = (stateId) =>
      countyPlaces.filter(({ parentId }) => parentId === stateId);
    // Catalog totals: Alabama 67, Alaska 30, Arizona 15, Arkansas 75.
    const alabama = countiesOf('01');
    const alaska = countiesOf('02');
    // One visited county on screen, two in Alaska off screen, and one in
    // California, which has no county on screen.
    const visitedPlaceIds = {
      [alabama[0].placeId]: true,
      [alaska[1].placeId]: true,
      [alaska[2].placeId]: true,
      [countiesOf('06')[0].placeId]: true,
    };

    render(
      <PlaceVisitStatusLists
        placeCategory="us-county"
        // Arkansas before Arizona, to show the name order is not the input order.
        places={[countiesOf('05')[0], ...alabama, countiesOf('04')[0], alaska[0]]}
        allPlaces={countyPlaces}
        visitedPlaceIds={visitedPlaceIds}
      />
    );

    expect(summaryText()).toBe('1 of 70 counties on screen visited (1.4%), 4 of 3144 total visited (0.1%)');
    expect(screen.queryByTestId('visited-states-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('not-visited-states-list')).not.toBeInTheDocument();
    const table = screen.getByTestId('places-in-view-parents');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'State',
      'Visited',
    ]);
    expect(within(table).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      'Alaska2 of 30 (6.7%)',
      'Alabama1 of 67 (1.5%)',
      'Arizona0 of 15 (0.0%)',
      'Arkansas0 of 75 (0.0%)',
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

    expect(summaryText()).toBe(
      `1 of ${MAXIMUM_LISTED_PLACES + 1} countries on screen visited (1.6%), 1 of 245 total visited (0.4%)`
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByTestId('places-in-view-zoom-hint')).toHaveTextContent('Zoom in to list countries by name.');
  });
});
