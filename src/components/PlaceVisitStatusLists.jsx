// Two columns below the map: the visited places of the selected category and
// the places not visited yet, each sorted by name. Places are toggled on the
// map only; the lists have no click handling.
import React from 'react';
import { partitionSortedPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';

// The county lists only show the counties around the current map view, which
// can be several hundred.
const COUNTY_LIST_MAXIMUM_ROWS = 50;

const PlaceColumn = React.memo(function PlaceColumn({ heading, places, listTestId, itemTestIdPrefix, maximumRows }) {
  const displayedPlaces = maximumRows == null ? places : places.slice(0, maximumRows);
  return (
    <div>
      <h3>{heading}</h3>
      {displayedPlaces.length === 0 ? (
        <p>None yet</p>
      ) : (
        // Pico adds a bottom margin to every list item based on this
        // variable. Shrinking it keeps long lists compact.
        <ul data-testid={listTestId} style={{ '--pico-typography-spacing-vertical': '0.25rem' }}>
          {displayedPlaces.map((place) => (
            <li key={place.placeId} data-testid={`${itemTestIdPrefix}${place.placeId}`}>
              {place.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

/**
 * Memoized so hovering the map, which re-renders the info panel, does not
 * re-render these lists.
 *
 * @param {Object} props
 * @param {Array<{ placeId: string, name: string }>} [props.places]
 * @param {{ [placeId: string]: true }} [props.visitedPlaceIds]
 * @param {boolean} [props.isCounty]
 */
export const PlaceVisitStatusLists = React.memo(function PlaceVisitStatusLists({
  places = [],
  visitedPlaceIds,
  isCounty = false,
}) {
  const sortedPlaces = React.useMemo(
    () => [...places].sort((a, b) => a.name.localeCompare(b.name)),
    [places]
  );
  const { visited, notVisited } = React.useMemo(
    () => partitionSortedPlaceBoundariesByVisited(sortedPlaces, visitedPlaceIds),
    [sortedPlaces, visitedPlaceIds]
  );
  const maximumRows = isCounty ? COUNTY_LIST_MAXIMUM_ROWS : undefined;
  return (
    <section data-testid="visited-states-lists">
      {isCounty ? (
        <>
          <h2>Counties in this map area</h2>
          <p>
            Move or zoom the map to see other counties. Each list shows up to{' '}
            {COUNTY_LIST_MAXIMUM_ROWS} counties.
          </p>
        </>
      ) : null}
      <div className="grid">
        <PlaceColumn
          heading="Visited"
          places={visited}
          listTestId="visited-states-list"
          itemTestIdPrefix="visited-state-item-"
          maximumRows={maximumRows}
        />
        <PlaceColumn
          heading="Not Visited"
          places={notVisited}
          listTestId="not-visited-states-list"
          itemTestIdPrefix="not-visited-state-item-"
          maximumRows={maximumRows}
        />
      </div>
    </section>
  );
});
