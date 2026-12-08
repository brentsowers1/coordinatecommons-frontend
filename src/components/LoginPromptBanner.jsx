// Banner asking a signed-out visitor to log in or sign up. MapView and MyPage
// render it; it renders nothing while there is a session.
//
// The wording depends on `useSignOutReason`:
//   - 'SESSION_ENDED' (the API stopped accepting the session, see
//     state/session.js): plain text explaining why the user was signed out,
//     with no links.
//   - anything else (a manual logout, or never signed in): a neutral message
//     with "Log in" and "sign up for an account" links.
//
// The links call the optional `onRequestLogin` / `onRequestSignUp` props, so
// navigation stays with the parent. Without them a click does nothing.

import { useSession, useSignOutReason } from '../state/sharedState';
import { shouldShowLoginPrompt } from './shouldShowLoginPrompt';

const SESSION_ENDED_MESSAGE = 'Your session ended. Sign in to save your visited states.';

/**
 * The neutral message, with "Log in" and "sign up for an account" as links.
 *
 * @param {Object} props
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 */
function NeutralMessage({ onRequestLogin, onRequestSignUp }) {
  function handleLoginClick(event) {
    event.preventDefault();
    if (onRequestLogin) {
      onRequestLogin();
    }
  }

  function handleSignUpClick(event) {
    event.preventDefault();
    if (onRequestSignUp) {
      onRequestSignUp();
    }
  }

  return (
    <p>
      <a href="#" onClick={handleLoginClick} data-testid="login-prompt-login-link">
        Log in
      </a>
      , or{' '}
      <a href="#" onClick={handleSignUpClick} data-testid="login-prompt-signup-link">
        sign up for an account
      </a>
      , to save your visited states, counties, provinces, and countries!
    </p>
  );
}

/**
 * @param {Object} props
 * @param {() => void} [props.onRequestLogin] - called by the "Log in" link.
 * @param {() => void} [props.onRequestSignUp] - called by the "sign up for an
 *   account" link.
 */
export function LoginPromptBanner({ onRequestLogin, onRequestSignUp } = {}) {
  const [session] = useSession();
  const [signOutReason] = useSignOutReason();

  if (!shouldShowLoginPrompt(session)) {
    return null;
  }

  // Pico styles `<article>` as a card (bordered and padded), so it reads as a
  // banner.
  return (
    <article data-testid="login-prompt-banner" role="status">
      {signOutReason === 'SESSION_ENDED' ? (
        <p>{SESSION_ENDED_MESSAGE}</p>
      ) : (
        <NeutralMessage
          onRequestLogin={onRequestLogin}
          onRequestSignUp={onRequestSignUp}
        />
      )}
    </article>
  );
}
