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

export function SignUpConfirmationForm({ onSubmit, errorMessage = null, submitLabel = 'Confirm' }) {
  const [code, setCode] = React.useState('');
  const [validationMessage, setValidationMessage] = React.useState(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Guards against calling setIsSubmitting after unmount. The effect must set
  // it back to `true`: StrictMode's development mount, cleanup, re-mount cycle
  // runs the cleanup once, and the useRef initializer does not run again, so
  // without the reset the form would stay disabled after a rejected code.
  const isMountedRef = React.useRef(true);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  function handleSubmit(event) {
    event.preventDefault();

    if (code.trim().length === 0) {
      setValidationMessage('Enter the confirmation code sent to your email.');
      return;
    }

    setValidationMessage(null);
    setIsSubmitting(true);

    Promise.resolve(onSubmit(code)).finally(() => {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    });
  }

  const displayedMessage = validationMessage || errorMessage;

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
