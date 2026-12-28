// Sign-up page. It calls `signUp()` and then `confirmSignUp()`, and maps their
// errors to messages. The forms handle field validation and pending state.
//
// Step 'fields' shows SignUpForm. After `signUp()` succeeds, step
// 'confirming' asks for the 6-digit code sent to the submitted email address
// and suggests checking the spam folder for mail from Cognito's default
// sender, no-reply@verificationemail.com.
//
// Confirming the account does not sign the user in; only the login page
// creates a session. The success message is passed to `onSignUpComplete`
// rather than shown here, because the parent replaces this page with the
// login page right away.

import React from 'react';
import { SignUpForm, PASSWORD_REQUIREMENTS_MESSAGE } from './SignUpForm';
import { SignUpConfirmationForm } from './SignUpConfirmationForm';
import { signUp, confirmSignUp } from '../services/authenticationService';
import { setPendingGuestTransferUsername } from '../state/guestVisitedPlacesStorage';

const USERNAME_EXISTS_MESSAGE = 'That username is already taken.';
const INVALID_PASSWORD_MESSAGE = PASSWORD_REQUIREMENTS_MESSAGE;
const INVALID_CODE_MESSAGE = 'That confirmation code is invalid or has expired.';
const TIMEOUT_MESSAGE = 'The request could not be completed. Please try again.';
const SUCCESS_MESSAGE = 'Your confirmation code was verified. You can now log in.';

/**
 * @param {Object} props
 * @param {(message: string) => void} props.onSignUpComplete - called with a
 *   success message once the account is confirmed. The caller shows the login
 *   page and that message.
 */
export function SignUpPage({ onSignUpComplete }) {
  const [step, setStep] = React.useState('fields'); // 'fields' | 'confirming'
  const [username, setUsername] = React.useState(null);
  const [email, setEmail] = React.useState(null);
  const [errorMessage, setErrorMessage] = React.useState(null);

  async function handleSignUpSubmit(submittedUsername, submittedEmail, password, location) {
    setErrorMessage(null);

    try {
      const result = await signUp(submittedUsername, submittedEmail, password, location);
      setUsername(result.username);
      setEmail(submittedEmail);
      setStep('confirming');
    } catch (error) {
      const kind = error && error.kind;
      if (kind === 'USERNAME_EXISTS') {
        setErrorMessage(USERNAME_EXISTS_MESSAGE);
      } else if (kind === 'INVALID_PASSWORD') {
        setErrorMessage(INVALID_PASSWORD_MESSAGE);
      } else {
        setErrorMessage(TIMEOUT_MESSAGE);
      }
    }
  }

  async function handleConfirmationSubmit(code) {
    setErrorMessage(null);

    try {
      await confirmSignUp(username, code);
      // The places this visitor marked before signing up move into this new
      // account the first time it logs in (see guestMarksTransfer.js).
      setPendingGuestTransferUsername(username);
      onSignUpComplete(SUCCESS_MESSAGE);
    } catch (error) {
      const kind = error && error.kind;
      if (kind === 'INVALID_CODE') {
        setErrorMessage(INVALID_CODE_MESSAGE);
      } else {
        setErrorMessage(TIMEOUT_MESSAGE);
      }
    }
  }

  if (step === 'confirming') {
    return (
      <>
        <p data-testid="signup-confirmation-instructions">
          We sent a 6-digit confirmation code to {email}. Enter it below to confirm your account.
          If you don&rsquo;t see it, check your spam or junk folder for an email from
          no-reply@verificationemail.com.
        </p>
        <SignUpConfirmationForm onSubmit={handleConfirmationSubmit} errorMessage={errorMessage} />
      </>
    );
  }

  return <SignUpForm onSubmit={handleSignUpSubmit} errorMessage={errorMessage} />;
}
