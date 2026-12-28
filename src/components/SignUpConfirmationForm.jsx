// Form for the confirmation code Cognito emails after sign-up. SignUpPage
// shows it in place of SignUpForm once `signUp()` succeeds.
//
// Props:
//   onSubmit(code) => Promise
//     Called only when the trimmed code is non-empty. The form stays disabled
//     until the promise settles; its result is ignored here.
//   errorMessage (optional): shown verbatim above the submit button. The local
//     "enter the code" message takes precedence.
//   submitLabel (optional, default 'Confirm')

import React from 'react';
import { useAsyncFormSubmit } from './useAsyncFormSubmit';

export function SignUpConfirmationForm({ onSubmit, errorMessage = null, submitLabel = 'Confirm' }) {
  const [code, setCode] = React.useState('');
  const { handleSubmit, isSubmitting, displayedMessage } = useAsyncFormSubmit({
    validate: () => ({
      valid: code.trim().length > 0,
      message: 'Enter the confirmation code sent to your email.',
    }),
    onSubmit: () => onSubmit(code),
    errorMessage,
  });

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div>
        <label htmlFor="signup-confirmation-code">Confirmation code</label>
        <input
          id="signup-confirmation-code"
          name="confirmationCode"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          disabled={isSubmitting}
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
