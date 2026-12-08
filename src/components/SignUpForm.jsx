// Sign-up form: username, email, optional location, password and password
// confirmation. It validates the fields with `validateSignUpFields` and
// disables itself while a submission is pending. Calling `signUp()` and
// mapping its errors to messages belong to SignUpPage.
//
// Props:
//   onSubmit(username, email, password, location) => Promise
//     Called only when validation passes, so invalid input never reaches
//     Cognito. `location` is an empty string when left blank; `signUp()`
//     treats empty or whitespace-only as no location. The form stays disabled
//     until the promise settles; its result is ignored here.
//   errorMessage (optional): shown verbatim above the submit button. A local
//     validation message takes precedence and is cleared on each submit.
//   submitLabel (optional, default 'Sign up')

import React from 'react';
import { validateSignUpFields, MAX_LOCATION_LENGTH } from '../services/authenticationService';

export const PASSWORD_REQUIREMENTS_MESSAGE =
  'Password must be at least 12 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.';

/** Maps a validateSignUpFields() rejection reason to user-facing copy. */
function messageForValidationReason(reason) {
  if (reason === 'TOO_LONG') {
    return 'One of the fields is too long.';
  }
  if (reason === 'INVALID_EMAIL') {
    return 'Enter a valid email address.';
  }
  if (reason === 'PASSWORD_MISMATCH') {
    return 'Password and password confirmation do not match.';
  }
  // 'REQUIRED' and any unrecognized reason.
  return 'Username, email, password, and password confirmation are all required.';
}

/**
 * @param {Object} props
 * @param {(username: string, email: string, password: string, location: string) => Promise<any>} props.onSubmit
 * @param {string | null} [props.errorMessage]
 * @param {string} [props.submitLabel]
 */
export function SignUpForm({ onSubmit, errorMessage = null, submitLabel = 'Sign up' }) {
  const [username, setUsername] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [validationMessage, setValidationMessage] = React.useState(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Guards against setting state after unmount if `onSubmit`'s promise
  // settles post-unmount (e.g. the parent has already navigated away).
  const isMountedRef = React.useRef(true);
  React.useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  function handleSubmit(event) {
    event.preventDefault();

    const validation = validateSignUpFields(username, email, password, confirmPassword);
    if (!validation.valid) {
      setValidationMessage(messageForValidationReason(validation.reason));
      return;
    }

    setValidationMessage(null);
    setIsSubmitting(true);

    Promise.resolve(onSubmit(username, email, password, location)).finally(() => {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    });
  }

  const displayedMessage = validationMessage || errorMessage;

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div>
        <label htmlFor="signup-username">Username</label>
        <input
          id="signup-username"
          name="username"
          type="text"
          maxLength={128}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          disabled={isSubmitting}
          autoComplete="username"
        />
      </div>
      <div>
        <label htmlFor="signup-email">Email address</label>
        <input
          id="signup-email"
          name="email"
          type="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={isSubmitting}
          autoComplete="email"
        />
      </div>
      <div>
        <label htmlFor="signup-location">Location (optional)</label>
        <input
          id="signup-location"
          name="location"
          type="text"
          maxLength={MAX_LOCATION_LENGTH}
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          disabled={isSubmitting}
          autoComplete="address-level2"
        />
      </div>
      <div>
        <label htmlFor="signup-password">Password</label>
        <small id="signup-password-requirements">{PASSWORD_REQUIREMENTS_MESSAGE}</small>
        <input
          id="signup-password"
          name="password"
          type="password"
          maxLength={256}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={isSubmitting}
          autoComplete="new-password"
          aria-describedby="signup-password-requirements"
        />
      </div>
      <div>
        <label htmlFor="signup-confirm-password">Confirm password</label>
        <input
          id="signup-confirm-password"
          name="confirmPassword"
          type="password"
          maxLength={256}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          disabled={isSubmitting}
          autoComplete="new-password"
        />
      </div>
      {displayedMessage ? <p role="alert">{displayedMessage}</p> : null}
      <button type="submit" disabled={isSubmitting}>
        {submitLabel}
      </button>
      {isSubmitting ? <span role="status">Loading&hellip;</span> : null}
    </form>
  );
}
