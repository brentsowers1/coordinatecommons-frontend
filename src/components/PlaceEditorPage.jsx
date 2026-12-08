import { MapPage } from './MapPage';

/**
 * The editor URL for one category (`/places/my/<category>`). Selects that
 * category and shows the normal map.
 *
 * @param {Object} props
 * @param {string} props.placeCategory
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 */
export function PlaceEditorPage({ onRequestLogin, onRequestSignUp }) {
  return <MapPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />;
}
