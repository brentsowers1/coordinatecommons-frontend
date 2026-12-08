// The map for the selected place category, with the info panel and the
// visited / not visited lists below it. Shows the viewer's own places, or,
// when `publicUsername` is set, that user's shared places without editing.
import React from 'react';
import { useGoogleMapsLoader } from './useGoogleMapsLoader';
import { usePlaceBoundariesLoader } from '../data/placeBoundaries';
import { formatCountyNameWithState } from '../data/usStateCounties';
import { GoogleMapCanvas } from './GoogleMapCanvas';
import {
  HOVERED_COUNTY_STYLE,
  HOVERED_PLACE_STYLE,
  PlaceBoundaryOverlay,
} from './PlaceBoundaryOverlay';
import { StateOutlineOverlay } from './StateOutlineOverlay';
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
import {
  COUNTY_MINIMUM_ZOOM,
  useViewportCountyBoundaries,
} from '../state/useViewportCountyBoundaries';

// Geographic center of the contiguous United States. Used when the county map
// opens from a view too wide for county detail.
export const COUNTY_INITIAL_CENTER = { lat: 39.8283, lng: -98.5795 };

export function setMapMinimumZoomForCategory(map, isCounty) {
  if (!map || typeof map.setOptions !== 'function') {
    return;
  }
  map.setOptions({ minZoom: isCounty ? COUNTY_MINIMUM_ZOOM : 0 });
}

export function focusCountyMapAtMinimumZoom(map) {
  if (!map || typeof map.getZoom !== 'function' || map.getZoom() >= COUNTY_MINIMUM_ZOOM) {
    return;
  }
  map.setCenter(COUNTY_INITIAL_CENTER);
  map.setZoom(COUNTY_MINIMUM_ZOOM);
}

/** The counties in a county API response, named "County, ST". */
export function countyPlacesFromFeatureCollection(featureCollection) {
  if (!featureCollection || !Array.isArray(featureCollection.features)) {
    return [];
  }
  return featureCollection.features
    .map((feature) => ({
      placeId: feature?.properties?.placeId,
      name: feature?.properties?.name,
    }))
    .filter((place) => typeof place.placeId === 'string' && typeof place.name === 'string')
    .map((place) => ({ ...place, name: formatCountyNameWithState(place.placeId, place.name) }));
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

function BoundaryDataFailure({ onRetry }) {
  return (
    <div role="alert" data-testid="map-view-error">
      <p>The region data failed to load.</p>
      <button type="button" onClick={onRetry}>
        Retry loading region data
      </button>
    </div>
  );
}

// MapView does not read the hovered place (PlaceInfoPanel does), so hovering
// does not re-render it.
export function MapView({ onRequestLogin, onRequestSignUp, publicUsername } = {}) {
  const mapScriptLoader = useGoogleMapsLoader();
  const [placeCategory] = useSelectedPlaceCategory();
  const isCounty = placeCategory === 'us-county';
  const isReadOnly = Boolean(publicUsername);
  const boundaries = usePlaceBoundariesLoader(placeCategory);
  const [map, setMap] = React.useState(null);
  const countyBoundaries = useViewportCountyBoundaries(map, isCounty);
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

  // Counties need zoom 5 or closer. Recenter first: raising `minZoom` makes
  // Google clamp the zoom right away, after which the map would no longer
  // look too wide and would stay wherever the previous category left it.
  React.useEffect(() => {
    if (isCounty) {
      focusCountyMapAtMinimumZoom(map);
    }
    setMapMinimumZoomForCategory(map, isCounty);
  }, [isCounty, map]);

  const featureCollection = isCounty
    ? countyBoundaries.featureCollection
    : boundaries.featureCollection;
  const countyPlaces = React.useMemo(
    () => countyPlacesFromFeatureCollection(countyBoundaries.featureCollection),
    [countyBoundaries.featureCollection]
  );
  const places = isCounty ? countyPlaces : boundaries.places;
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
        <PlaceBoundaryOverlay
          key={placeCategory}
          map={map}
          featureCollection={featureCollection}
          visitedPlaceIds={visitedPlaceIds}
          hoveredStyle={isCounty ? HOVERED_COUNTY_STYLE : HOVERED_PLACE_STYLE}
          onPlaceClick={handlePlaceClick}
          readOnly={isReadOnly}
        />
      ) : null}
      {map && isCounty ? (
        <StateOutlineOverlay
          map={map}
          stateBoundaries={countyBoundaries.featureCollection?.stateBoundaries}
        />
      ) : null}
      {boundaries.status === 'loading' ? (
        <p role="status" data-testid="map-view-loading">Loading map&hellip;</p>
      ) : null}
      {boundaries.status === 'error' ? <BoundaryDataFailure onRetry={boundaries.retry} /> : null}
      {isCounty && countyBoundaries.status === 'below-zoom' ? (
        <p data-testid="county-zoom-prompt">
          Zoom in to level {COUNTY_MINIMUM_ZOOM} to view county boundaries.
        </p>
      ) : null}
      {isCounty && countyBoundaries.status === 'loading' ? (
        <p role="status" data-testid="county-boundaries-loading">Loading county boundaries&hellip;</p>
      ) : null}
      {isCounty && countyBoundaries.status === 'error' ? (
        <div role="alert" data-testid="county-boundaries-load-error">
          <p>{countyBoundaries.error}</p>
          <button type="button" onClick={countyBoundaries.retry}>Retry loading county boundaries</button>
        </div>
      ) : null}
      <PlaceInfoPanel places={places} visitedPlaceIds={visitedPlaceIds} readOnly={isReadOnly} />
      {loginPrompt}
      <PlaceVisitStatusLists places={places} visitedPlaceIds={visitedPlaceIds} isCounty={isCounty} />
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
