import React from 'react';
import { useSelectedPlaceCategory } from '../state/sharedState';
import { getPlaceCategory } from '../data/placeCategories';
import { MapPage } from './MapPage';

/**
 * Shows another user's shared places for one category, without editing.
 *
 * @param {Object} props
 * @param {string} props.username - the owner of the shared places.
 * @param {string} props.placeCategory
 * @param {boolean} [props.showSignUpPrompt] - shows log in and sign up links
 *   to signed-out visitors.
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 */
export function PublicPlacesPage({
  username,
  placeCategory,
  showSignUpPrompt = false,
  onRequestLogin = () => {},
  onRequestSignUp = () => {},
}) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  React.useLayoutEffect(() => {
    setSelectedPlaceCategory(placeCategory);
  }, [placeCategory, setSelectedPlaceCategory]);

  function handleLoginClick(event) {
    event.preventDefault();
    onRequestLogin();
  }

  function handleSignUpClick(event) {
    event.preventDefault();
    onRequestSignUp();
  }

  return (
    <section data-testid="public-places-page">
      <h1>{username}&apos;s visited {getPlaceCategory(placeCategory)?.label}</h1>
      {showSignUpPrompt ? (
        <p>
          <a href="/login" onClick={handleLoginClick} data-testid="public-places-login-link">
            Log in
          </a>
          , or{' '}
          <a href="/signup" onClick={handleSignUpClick} data-testid="public-places-signup-link">
            sign up for your own account
          </a>
          , to track places you&apos;ve visited!
        </p>
      ) : null}
      <MapPage publicUsername={username} />
    </section>
  );
}
