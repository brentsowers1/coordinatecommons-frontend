// Below the map: how many of the places on screen are visited and, when few
// enough are on screen, two columns naming the visited places and the places
// not visited yet, each sorted by name. With more places than that, a
// category with a parent category (counties in states) counts them per parent
// instead. Places are toggled on the map only; the lists have no click
// handling.
import React from 'react';
import { getPlaceCategory } from '../data/placeCategories';
import { partitionSortedPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';

// The most places listed by name. Every US state fits, so the whole country
// on screen lists them all.
export const MAXIMUM_LISTED_PLACES = 60;

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const PlaceColumn = React.memo(function PlaceColumn({ heading, places, emptyText, listTestId, itemTestIdPrefix }) {
  return (
    <div>
      <h3>{heading}</h3>
      {places.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        // Pico adds a bottom margin to every list item based on this
        // variable. Shrinking it keeps long lists compact.
        <ul data-testid={listTestId} style={{ '--pico-typography-spacing-vertical': '0.25rem' }}>
          {places.map((place) => (
            <li key={place.placeId} data-testid={`${itemTestIdPrefix}${place.placeId}`}>
              {place.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

/** Visited and total counts of the places per parent, sorted by parent name. */
function countPerParent(places, visitedPlaceIds, parentCategory) {
  const parentNames = new Map(
    getPlaceCategory(parentCategory).places.map(({ placeId, name }) => [placeId, name])
  );
  const countsByParentId = new Map();
  for (const { placeId, parentId } of places) {
    if (!countsByParentId.has(parentId)) {
      countsByParentId.set(parentId, { parentId, name: parentNames.get(parentId), visited: 0, total: 0 });
    }
    const counts = countsByParentId.get(parentId);
    counts.total += 1;
    if (visitedPlaceIds != null && Object.prototype.hasOwnProperty.call(visitedPlaceIds, placeId)) {
      counts.visited += 1;
    }
  }
  return [...countsByParentId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function ParentCountsTable({ places, visitedPlaceIds, parentCategory }) {
  const rows = React.useMemo(
    () => countPerParent(places, visitedPlaceIds, parentCategory),
    [places, visitedPlaceIds, parentCategory]
  );
  return (
    <table data-testid="places-in-view-parents">
      <thead>
        <tr>
          <th scope="col">{capitalize(getPlaceCategory(parentCategory).placeNoun)}</th>
          <th scope="col">Visited</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ parentId, name, visited, total }) => (
          <tr key={parentId} data-testid={`places-in-view-parent-${parentId}`}>
            <th scope="row">{name}</th>
            <td>
              {visited} of {total}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Memoized so hovering the map, which re-renders the info panel, does not
 * re-render these lists.
 *
 * @param {Object} props
 * @param {string} props.placeCategory
 * @param {Array<{ placeId: string, name: string, parentId?: string }>} props.places - the places on screen
 * @param {{ [placeId: string]: true }} [props.visitedPlaceIds]
 */
export const PlaceVisitStatusLists = React.memo(function PlaceVisitStatusLists({
  placeCategory,
  places,
  visitedPlaceIds,
}) {
  const { navigationLabel, parentCategory } = getPlaceCategory(placeCategory);
  const sortedPlaces = React.useMemo(
    () => [...places].sort((a, b) => a.name.localeCompare(b.name)),
    [places]
  );
  const { visited, notVisited } = React.useMemo(
    () => partitionSortedPlaceBoundariesByVisited(sortedPlaces, visitedPlaceIds),
    [sortedPlaces, visitedPlaceIds]
  );
  const pluralNoun = navigationLabel.toLowerCase();
  const listsNames = places.length <= MAXIMUM_LISTED_PLACES;

  let details = null;
  if (places.length > 0 && listsNames) {
    details = (
      <div className="grid">
        <PlaceColumn
          heading="Visited"
          places={visited}
          emptyText="None yet"
          listTestId="visited-states-list"
          itemTestIdPrefix="visited-state-item-"
        />
        <PlaceColumn
          heading="Not Visited"
          places={notVisited}
          emptyText="None"
          listTestId="not-visited-states-list"
          itemTestIdPrefix="not-visited-state-item-"
        />
      </div>
    );
  } else if (!listsNames) {
    details = (
      <>
        {parentCategory ? (
          <ParentCountsTable places={places} visitedPlaceIds={visitedPlaceIds} parentCategory={parentCategory} />
        ) : null}
        <p data-testid="places-in-view-zoom-hint">Zoom in to list {pluralNoun} by name.</p>
      </>
    );
  }

  return (
    <section data-testid="visited-states-lists">
      <h2>{navigationLabel} in this view</h2>
      <p data-testid="places-in-view-summary">
        {places.length === 0
          ? `No ${pluralNoun} in this view.`
          : `${visited.length} of ${places.length} visited.`}
      </p>
      {details}
    </section>
  );
});
