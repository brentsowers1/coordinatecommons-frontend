// Below the map: how many of the places on screen and of all the category's
// places are visited and, when few enough are on screen, two columns naming
// the visited places and the places not visited yet, each sorted by name.
// With more places than that, a category with a parent category (counties in
// states) instead lists the parents on screen with how many of all their
// places are visited, highest share visited first.
// Places are toggled on the map only; the lists have no click handling.
import React from 'react';
import { countVisitedPlaces, getPlaceCategory } from '../data/placeCategories';
import { usePlaceCatalog } from '../data/placeCatalogs';
import { partitionSortedPlaceBoundariesByVisited } from './partitionPlaceBoundariesByVisited';
import { formatPercentVisited } from './computeCountyStateBreakdown';

// The most places listed by name. Every US state fits, so the whole country
// on screen lists them all.
export const MAXIMUM_LISTED_PLACES = 60;

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "3 of 41 (7.3%)" */
function visitedShare(visited, total) {
  return `${visited} of ${total} (${formatPercentVisited(visited, total)})`;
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

/**
 * For each parent with a place on screen, the visited and total counts of
 * all its places, on screen or not. Highest share visited first, then by
 * parent name.
 */
function countPerParent(places, allPlaces, visitedPlaceIds, parentPlaces) {
  const parentNames = new Map(parentPlaces.map(({ placeId, name }) => [placeId, name]));
  const countsByParentId = new Map(
    places.map(({ parentId }) => [parentId, { parentId, name: parentNames.get(parentId), visited: 0, total: 0 }])
  );
  for (const { placeId, parentId } of allPlaces) {
    const counts = countsByParentId.get(parentId);
    if (!counts) {
      continue;
    }
    counts.total += 1;
    if (visitedPlaceIds != null && Object.prototype.hasOwnProperty.call(visitedPlaceIds, placeId)) {
      counts.visited += 1;
    }
  }
  // Shares compared by cross-multiplying, so equal ones tie exactly.
  return [...countsByParentId.values()].sort(
    (a, b) => b.visited * a.total - a.visited * b.total || a.name.localeCompare(b.name)
  );
}

function ParentCountsTable({ places, allPlaces, visitedPlaceIds, parentCategory }) {
  const { places: parentPlaces, status } = usePlaceCatalog(parentCategory);
  const rows = React.useMemo(
    () => (status === 'ready' ? countPerParent(places, allPlaces, visitedPlaceIds, parentPlaces) : []),
    [allPlaces, parentPlaces, places, status, visitedPlaceIds]
  );
  if (status !== 'ready') {
    return <p role="status">Loading {getPlaceCategory(parentCategory).navigationLabel.toLowerCase()}&hellip;</p>;
  }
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
            <td>{visitedShare(visited, total)}</td>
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
  allPlaces = places,
  visitedPlaceIds,
}) {
  const { navigationLabel, placeNoun, parentCategory, totalCount } = getPlaceCategory(placeCategory);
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

  // One line, e.g. "7 of 2800 counties on screen visited (0.3%), 7 of 3144
  // total visited (0.2%)". With every place on screen, the total would repeat
  // the same numbers.
  const summaryParts = [
    places.length === 0
      ? `No ${pluralNoun} on screen`
      : `${visited.length} of ${places.length} ${places.length === 1 ? placeNoun : pluralNoun} on screen ` +
        `visited (${formatPercentVisited(visited.length, places.length)})`,
  ];
  if (places.length !== totalCount) {
    const visitedCount = countVisitedPlaces(placeCategory, visitedPlaceIds);
    summaryParts.push(
      `${visitedCount} of ${totalCount} total visited (${formatPercentVisited(visitedCount, totalCount)})`
    );
  }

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
          <ParentCountsTable
            places={places}
            allPlaces={allPlaces}
            visitedPlaceIds={visitedPlaceIds}
            parentCategory={parentCategory}
          />
        ) : null}
        <p data-testid="places-in-view-zoom-hint">Zoom in to list {pluralNoun} by name.</p>
      </>
    );
  }

  return (
    <section data-testid="visited-states-lists">
      <p data-testid="places-in-view-summary">{summaryParts.join(', ')}</p>
      {details}
    </section>
  );
});
