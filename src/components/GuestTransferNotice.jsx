// Banner telling a new account's owner what happened to the places they marked
// before signing up (see services/guestMarksTransfer.js). It is shown after the
// first login and stays until dismissed or the user logs out. It renders
// nothing when no transfer happened.

import { useGuestTransferNotice } from '../state/sharedState';

function placesText(count) {
  return `${count} ${count === 1 ? 'place' : 'places'}`;
}

export function GuestTransferNotice() {
  const [notice, setNotice] = useGuestTransferNotice();

  if (!notice) {
    return null;
  }

  const { transferred, failed } = notice;
  const isPartial = failed > 0;

  function handleDismissClick(event) {
    event.preventDefault();
    setNotice(null);
  }

  return (
    <article role={isPartial ? 'alert' : 'status'} data-testid="guest-transfer-notice">
      <p>
        {isPartial
          ? `${placesText(transferred)} you marked before signing up ${
              transferred === 1 ? 'was' : 'were'
            } saved to your account. ${placesText(failed)} could not be saved and ${
              failed === 1 ? 'is' : 'are'
            } still on this device. We will try again the next time you log in.`
          : `${placesText(transferred)} you marked before signing up ${
              transferred === 1 ? 'was' : 'were'
            } saved to your account.`}{' '}
        <a href="#" onClick={handleDismissClick} data-testid="guest-transfer-notice-dismiss">
          Dismiss
        </a>
      </p>
    </article>
  );
}
