// The login page. LoginForm owns the fields, validation and pending state;
// this page performs the login and shows its errors. AuthGate returns to the
// map once the session starts.
import React from 'react';
import { LoginForm } from './LoginForm';
import { login } from '../services/authenticationService';
import { saveUserAttributes } from '../services/visitRecordApiClient';
import { useGuestTransferNotice } from '../state/sharedState';
import { useSessionActionCommand } from '../state/session';
import {
  discardGuestMarksUnlessSignUpPending,
  hasPendingGuestTransferFor,
  transferGuestMarksToAccount,
} from '../services/guestMarksTransfer';

const INVALID_CREDENTIALS_MESSAGE = 'The username or password is invalid.';
const TIMEOUT_MESSAGE = 'The login attempt could not be completed. Please try again.';
const TRANSFER_PROGRESS_MESSAGE = 'Saving the places you marked to your new account\u2026';

/**
 * @param {Object} props
 * @param {() => void} [props.onRequestSignUp] - called when "Sign up" is clicked.
 * @param {string | null} [props.successMessage] - shown above the form, e.g.
 *   after a sign-up is confirmed.
 */
export function LoginPage({ onRequestSignUp, successMessage = null } = {}) {
  const { startSession } = useSessionActionCommand();
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  const [errorMessage, setErrorMessage] = React.useState(null);
  const [progressMessage, setProgressMessage] = React.useState(null);

  // LoginForm only waits for this to settle, so every failure is handled here.
  async function handleSubmit(username, password) {
    setErrorMessage(null);
    try {
      const session = await login(username, password);

      // The first login of an account created from this browser takes over
      // the places marked before sign-up. This finishes before the session
      // starts, so the map loads the account's records with them included. A
      // failed transfer does not stop the login.
      let transferResult = null;
      if (hasPendingGuestTransferFor(session.username)) {
        setProgressMessage(TRANSFER_PROGRESS_MESSAGE);
        transferResult = await transferGuestMarksToAccount(session);
        setProgressMessage(null);
      } else {
        // Any other login discards the marks made while signed out, so they
        // never reach this account or reappear after it logs out.
        discardGuestMarksUnlessSignUpPending();
      }

      startSession(session);
      setGuestTransferNotice(
        transferResult && transferResult.transferred + transferResult.failed > 0
          ? transferResult
          : null
      );
      // Records the login in the user's UserAttributes row, creating the row
      // that shared links need on the first login. Not awaited, and failures
      // are ignored, because the user is already signed in.
      saveUserAttributes(session, { LastLogin: new Date().toISOString() }).catch(() => {});
    } catch (error) {
      setProgressMessage(null);
      const kind = error && error.kind;
      setErrorMessage(kind === 'INVALID_CREDENTIALS' ? INVALID_CREDENTIALS_MESSAGE : TIMEOUT_MESSAGE);
    }
  }

  function handleSignUpClick(event) {
    event.preventDefault();
    if (onRequestSignUp) {
      onRequestSignUp();
    }
  }

  return (
    <>
      {successMessage ? (
        <p role="status" data-testid="login-success-message">
          {successMessage}
        </p>
      ) : null}
      {progressMessage ? (
        <p role="status" data-testid="login-transfer-progress">
          {progressMessage}
        </p>
      ) : null}
      <LoginForm onSubmit={handleSubmit} errorMessage={errorMessage} />
      <p>
        <a href="#" onClick={handleSignUpClick} data-testid="signup-link">
          Sign up
        </a>
      </p>
    </>
  );
}
