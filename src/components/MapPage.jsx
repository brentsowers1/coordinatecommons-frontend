import { MapView } from './MapView';

/**
 * The map page. The login and sign-up callbacks reach the login prompt that
 * MapView shows below the map.
 *
 * @param {Object} props
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 * @param {string} [props.publicUsername] - shows this user's shared places,
 *   read-only.
 */
export function MapPage({ onRequestLogin, onRequestSignUp, publicUsername } = {}) {
  return (
    <MapView
      onRequestLogin={onRequestLogin}
      onRequestSignUp={onRequestSignUp}
      publicUsername={publicUsername}
    />
  );
}
