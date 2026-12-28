// Username/password form for the login page. It validates the fields with
// `validateCredentials` and disables itself while a submission is pending.
// Logging in, mapping errors to messages, and navigation belong to LoginPage.
//
// Props:
//   onSubmit(username, password) => Promise
//     Called only when validation passes, so invalid input never reaches
//     Cognito. The form stays disabled until the promise settles; its result
//     is ignored here.
//   errorMessage (optional): shown verbatim above the submit button. A local
//     validation message takes precedence and is cleared on each submit.
//   submitLabel (optional, default 'Log in')

import React from 'react';
import { validateCredentials } from '../services/authenticationValidation';
import { useAsyncFormSubmit } from './useAsyncFormSubmit';

/** Maps a validateCredentials() rejection reason to user-facing copy. */
function messageForValidationReason(reason) {
  if (reason === 'TOO_LONG') {
    return 'Username or password is too long.';
  }
  // 'REQUIRED' and any unrecognized reason.
  return 'Both fields are required.';
}

/**
 * @param {Object} props
 * @param {(username: string, password: string) => Promise<any>} props.onSubmit
 * @param {string | null} [props.errorMessage]
 * @param {string} [props.submitLabel]
 */
export function LoginForm({ onSubmit, errorMessage = null, submitLabel = 'Log in' }) {
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const { handleSubmit, isSubmitting, displayedMessage } = useAsyncFormSubmit({
    validate: () => {
      const validation = validateCredentials(username, password);
      return validation.valid
        ? validation
        : { ...validation, message: messageForValidationReason(validation.reason) };
    },
    onSubmit: () => onSubmit(username, password),
    errorMessage,
  });

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div>
        <label htmlFor="login-username">Username</label>
        <input
          id="login-username"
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
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          name="password"
          type="password"
          maxLength={256}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={isSubmitting}
          autoComplete="current-password"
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
