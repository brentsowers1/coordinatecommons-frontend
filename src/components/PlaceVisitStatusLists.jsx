// Two columns below the map: the visited places of the selected category and
// the places not visited yet, each sorted by name. Places are toggled on the
// map only; the lists have no click handling.
import React from 'react';
import { getPlaceCategory } from '../data/placeCategories';
import { partitionSortedPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';

// Categories whose lists show only the places around the current map view
// (counties) can still have several hundred of them.
const VIEWPORT_LIST_MAXIMUM_ROWS = 50;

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
 * @param {string} props.placeCategory
 * @param {Array<{ placeId: string, name: string }>} [props.places]
 * @param {{ [placeId: string]: true }} [props.visitedPlaceIds]
 */
export const PlaceVisitStatusLists = React.memo(function PlaceVisitStatusLists({
  placeCategory,
  places = [],
  visitedPlaceIds,
}) {
  const { listsViewportPlaces, navigationLabel } = getPlaceCategory(placeCategory);
  const sortedPlaces = React.useMemo(
    () => [...places].sort((a, b) => a.name.localeCompare(b.name)),
    [places]
  );
  const { visited, notVisited } = React.useMemo(
    () => partitionSortedPlaceBoundariesByVisited(sortedPlaces, visitedPlaceIds),
    [sortedPlaces, visitedPlaceIds]
  );
  const maximumRows = listsViewportPlaces ? VIEWPORT_LIST_MAXIMUM_ROWS : undefined;
  const pluralNoun = navigationLabel.toLowerCase();
  return (
    <section data-testid="visited-states-lists">
      {listsViewportPlaces ? (
        <>
          <h2>{navigationLabel} in this map area</h2>
          <p>
            Move or zoom the map to see other {pluralNoun}. Each list shows up to{' '}
            {VIEWPORT_LIST_MAXIMUM_ROWS} {pluralNoun}.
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
