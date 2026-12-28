// The map for the selected place category, with the info panel and the
// visited / not visited lists below it. Shows the viewer's own places, or,
// when `publicUsername` is set, that user's shared places without editing.
// Every category loads and draws its boundaries the same way.
import React from 'react';
import { useGoogleMapsLoader } from './useGoogleMapsLoader';
import { getPlaceCategory } from '../data/placeCategories';
import { usePlaceCatalog } from '../data/placeCatalogs';
import { GoogleMapCanvas } from './GoogleMapCanvas';
import { PlaceBoundaryOverlay } from './PlaceBoundaryOverlay';
import { BoundaryLineOverlay } from './BoundaryLineOverlay';
import { PlaceInfoPanel } from './PlaceInfoPanel';
import { PlaceVisitStatusLists } from './PlaceVisitStatusLists';
import { LoginPromptBanner } from './LoginPromptBanner';
import {
  useSelectedPlaceCategory,
  useSession,
  useVisitedPlaceIdsByCategory,
} from '../state/sharedState';
import { usePlaceVisitToggle, useVisitedPlacesLoader } from '../state/visitedPlaces';
import { usePublicVisitedPlacesLoader } from '../state/usePublicVisitedPlacesLoader';
import { useViewportPlaceBoundaries } from '../state/useViewportPlaceBoundaries';
import { useMapViewport } from '../state/useMapViewport';
import { placeBoxesFromFeatures, placeIdsInViewport } from './placesInView';

// Geographic center of the contiguous United States. The map moves here
// when it opens a category from a zoom below that category's minimum.
export const MINIMUM_ZOOM_CENTER = { lat: 39.8283, lng: -98.5795 };

/**
 * Keeps the map at or above `minimumZoom`. A map that is zoomed out further
 * is recentered first: raising `minZoom` makes Google clamp the zoom right
 * away, and the map would then stay wherever the previous category left it.
 */
export function applyMinimumZoom(map, minimumZoom) {
  if (map.getZoom() < minimumZoom) {
    map.setCenter(MINIMUM_ZOOM_CENTER);
    map.setZoom(minimumZoom);
  }
  map.setOptions({ minZoom: minimumZoom });
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function MapScriptFailure({ onRetry }) {
  return (
    <div role="alert" data-testid="map-view-error">
      <p>The map failed to load.</p>
      <button type="button" onClick={onRetry}>
        Retry loading map
      </button>
    </div>
  );
}

// MapView does not read the hovered place (PlaceInfoPanel does), so hovering
// does not re-render it.
export function MapView({ onRequestLogin, onRequestSignUp, publicUsername } = {}) {
  const mapScriptLoader = useGoogleMapsLoader();
  const [placeCategory] = useSelectedPlaceCategory();
  const definition = getPlaceCategory(placeCategory);
  const { status: catalogStatus, places } = usePlaceCatalog(placeCategory);
  const { minimumZoom, placeNoun } = definition;
  const isReadOnly = Boolean(publicUsername);
  const [map, setMap] = React.useState(null);
  const boundaries = useViewportPlaceBoundaries(map, placeCategory);
  const [session] = useSession();
  const ownVisitedPlaces = useVisitedPlacesLoader(placeCategory, !isReadOnly);
  const publicVisitedPlaces = usePublicVisitedPlacesLoader(
    isReadOnly ? publicUsername : null,
    placeCategory
  );
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const visitedPlaceIds = isReadOnly
    ? publicVisitedPlaces.visitedPlaceIds
    : visitedPlaceIdsByCategory[placeCategory];
  const visitedPlaces = isReadOnly ? publicVisitedPlaces : ownVisitedPlaces;

  React.useEffect(() => {
    if (map) {
      applyMinimumZoom(map, minimumZoom);
    }
  }, [map, minimumZoom]);

  const featureCollection = boundaries.featureCollection;
  const features = featureCollection?.features;
  const viewport = useMapViewport(map);
  const placeBoxes = React.useMemo(() => (features ? placeBoxesFromFeatures(features) : null), [features]);
  // The catalog places drawn on screen, or null until there are boundaries
  // and map bounds to compare.
  const placesInView = React.useMemo(() => {
    if (!placeBoxes || !viewport) {
      return null;
    }
    const placeIds = placeIdsInViewport(placeBoxes, viewport);
    return places.filter((place) => placeIds.has(place.placeId));
  }, [placeBoxes, places, viewport]);
  const handlePlaceClick = usePlaceVisitToggle(placeCategory);

  const loginPrompt = isReadOnly ? null : (
    <LoginPromptBanner onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />
  );

  if (mapScriptLoader.status === 'error') {
    return (
      <>
        <MapScriptFailure onRetry={mapScriptLoader.retry} />
        {loginPrompt}
      </>
    );
  }
  if (mapScriptLoader.status !== 'ready') {
    return (
      <>
        <div role="status" data-testid="map-view-loading">Loading map&hellip;</div>
        {loginPrompt}
      </>
    );
  }

  return (
    <div data-testid="map-view">
      <GoogleMapCanvas onMapReady={setMap} />
      {map && featureCollection ? (
        <>
          <PlaceBoundaryOverlay
            key={placeCategory}
            map={map}
            featureCollection={featureCollection}
            visitedPlaceIds={visitedPlaceIds}
            onPlaceClick={handlePlaceClick}
            readOnly={isReadOnly}
          />
          <BoundaryLineOverlay map={map} borders={featureCollection.borders} />
        </>
      ) : null}
      {boundaries.status === 'below-zoom' ? (
        <p data-testid="boundaries-zoom-prompt">
          Zoom in to level {minimumZoom} to view {placeNoun} boundaries.
        </p>
      ) : null}
      {boundaries.status === 'loading' ? (
        <p role="status" data-testid="boundaries-loading">Loading {placeNoun} boundaries&hellip;</p>
      ) : null}
      {boundaries.status === 'error' ? (
        <div role="alert" data-testid="boundaries-load-error">
          <p>{capitalize(placeNoun)} boundaries could not be loaded.</p>
          <button type="button" onClick={boundaries.retry}>
            Retry loading {placeNoun} boundaries
          </button>
        </div>
      ) : null}
      {catalogStatus === 'loading' ? (
        <p role="status" data-testid="place-catalog-loading">Loading {placeNoun} names&hellip;</p>
      ) : null}
      {catalogStatus === 'error' ? (
        <p role="alert" data-testid="place-catalog-error">{capitalize(placeNoun)} names could not be loaded.</p>
      ) : null}
      {catalogStatus === 'ready' ? (
        <PlaceInfoPanel places={places} visitedPlaceIds={visitedPlaceIds} readOnly={isReadOnly} />
      ) : null}
      {loginPrompt}
      {catalogStatus === 'ready' && placesInView ? (
        <PlaceVisitStatusLists
          placeCategory={placeCategory}
          places={placesInView}
          allPlaces={places}
          visitedPlaceIds={visitedPlaceIds}
        />
      ) : null}
      {(isReadOnly || session) && visitedPlaces.status === 'error' ? (
        <div role="alert" data-testid="visited-states-load-error">
          <p>
            {isReadOnly
              ? 'The shared visited places could not be loaded.'
              : 'Your visited places could not be loaded.'}
          </p>
          <button type="button" onClick={visitedPlaces.retry}>
            {isReadOnly ? 'Retry loading shared places' : 'Retry loading visited places'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
