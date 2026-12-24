// The panel below the map that names the hovered (or tapped) place and says
// whether it has been visited. It sits in the normal page flow, not next to
// the pointer. PlaceBoundaryOverlay decides which place it shows.
import React from 'react';
import {
  useInfoPanelPlaceId,
  useLocalSaveNotice,
  usePendingPlaceIds,
  useSelectedPlaceCategory,
} from '../state/sharedState';
import { getPlaceCategory } from '../data/placeCategories';
import { computeInfoPanelContent } from './computeInfoPanelContent';
import { useIsHoverCapable } from './PlaceBoundaryOverlay';

const LOCAL_SAVE_NOTICE_DURATION_MS = 3000;

/**
 * @param {Object} props
 * @param {Array<{ placeId: string, name: string }>} [props.places] - the
 *   places of the selected category.
 * @param {{ [placeId: string]: true }} [props.visitedPlaceIds]
 * @param {boolean} [props.readOnly] - hides the save status for shared maps.
 */
export function PlaceInfoPanel({ places = [], visitedPlaceIds, readOnly = false }) {
  const [selectedPlaceCategory] = useSelectedPlaceCategory();
  const [infoPanelPlaceId, setInfoPanelPlaceId] = useInfoPanelPlaceId();
  const [pendingPlaceIds] = usePendingPlaceIds();
  const [localSaveNotice, setLocalSaveNotice] = useLocalSaveNotice();
  const isHoverCapable = useIsHoverCapable();

  // A place ID from the previous category means nothing in the new one.
  React.useEffect(() => {
    setInfoPanelPlaceId(null);
  }, [selectedPlaceCategory, setInfoPanelPlaceId]);

  const placesById = React.useMemo(
    () => Object.fromEntries(places.map((place) => [place.placeId, place])),
    [places]
  );
  const content = computeInfoPanelContent(infoPanelPlaceId, placesById, visitedPlaceIds);
  const placeNoun = getPlaceCategory(selectedPlaceCategory)?.placeNoun ?? 'place';

  // The "Saved locally" notice for a signed-out visitor's click clears after a
  // few seconds, and only shows while the panel is on the place clicked.
  React.useEffect(() => {
    if (!localSaveNotice) {
      return undefined;
    }
    const timer = setTimeout(() => setLocalSaveNotice(null), LOCAL_SAVE_NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [localSaveNotice, setLocalSaveNotice]);

  const isSaving =
    !readOnly &&
    content.placeId != null &&
    Boolean(pendingPlaceIds[selectedPlaceCategory]?.[content.placeId]);
  const isSavedLocally =
    !readOnly &&
    localSaveNotice != null &&
    content.placeId != null &&
    localSaveNotice.placeCategory === selectedPlaceCategory &&
    localSaveNotice.placeId === content.placeId;

  return (
    <div data-testid="state-info-panel">
      {content.placeId == null ? (
        // Touch devices get no hint: a tap marks the place, and then the
        // panel names it with its new status.
        isHoverCapable ? (
          <p data-testid="state-info-panel-placeholder">
            Hover over a {placeNoun} to see its name and visited status.
          </p>
        ) : null
      ) : (
        <p data-testid="state-info-panel-content">
          {content.name} &mdash; {content.visited ? 'Visited' : 'Not visited'}
        </p>
      )}
      {isSaving ? <p data-testid="state-info-panel-saving">Saving&hellip;</p> : null}
      {isSavedLocally ? (
        <p role="status" data-testid="state-info-panel-saved-locally">
          Saved locally
        </p>
      ) : null}
    </div>
  );
}
