// Tells the user that a change to a place could not be saved and was undone
// on the map. Stays until dismissed or replaced by the next error.
import { useToastError } from '../state/sharedState';

const MESSAGES = {
  AUTH_ERROR: 'Your change was not saved because your session ended. Log in and try again.',
  TIMEOUT: 'Your change was not saved because the server did not respond. Please try again.',
  FAILURE: 'Your change could not be saved. Please try again.',
};

export function ToastErrorBanner() {
  const [toastError, setToastError] = useToastError();
  if (!toastError) {
    return null;
  }

  function handleDismissClick(event) {
    event.preventDefault();
    setToastError(null);
  }

  return (
    <article role="alert" data-testid="toast-error">
      <p>
        {MESSAGES[toastError.kind] || MESSAGES.FAILURE}{' '}
        <a href="#" onClick={handleDismissClick} data-testid="toast-error-dismiss">
          Dismiss
        </a>
      </p>
    </article>
  );
}
