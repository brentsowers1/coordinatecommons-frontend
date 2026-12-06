import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { GuestTransferNotice } from './GuestTransferNotice';
import { useGuestTransferNotice } from '../state/sharedState';

function SetNotice({ notice }) {
  const [, setNotice] = useGuestTransferNotice();
  React.useEffect(() => {
    setNotice(notice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function show(notice) {
  render(<SetNotice notice={notice} />);
  render(<GuestTransferNotice />);
}

describe('GuestTransferNotice', () => {
  it('renders nothing when no transfer happened', () => {
    show(null);

    expect(screen.queryByTestId('guest-transfer-notice')).not.toBeInTheDocument();
  });

  it('says how many places were saved to the account', () => {
    show({ transferred: 3, failed: 0 });

    expect(screen.getByTestId('guest-transfer-notice')).toHaveTextContent(
      '3 places you marked before signing up were saved to your account.'
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('uses the singular for one place', () => {
    show({ transferred: 1, failed: 0 });

    expect(screen.getByTestId('guest-transfer-notice')).toHaveTextContent(
      '1 place you marked before signing up was saved to your account.'
    );
  });

  it('warns when some places could not be saved', () => {
    show({ transferred: 2, failed: 1 });

    expect(screen.getByRole('alert')).toHaveTextContent(
      '2 places you marked before signing up were saved to your account. 1 place could not be saved and is still on this device. We will try again the next time you log in.'
    );
  });

  it('uses the plural "are still" when several places could not be saved', () => {
    show({ transferred: 2, failed: 3 });

    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent(
      '2 places you marked before signing up were saved to your account. 3 places could not be saved and are still on this device. We will try again the next time you log in.'
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('uses "was saved" with a partial result when exactly one place was saved', () => {
    show({ transferred: 1, failed: 2 });

    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 place you marked before signing up was saved to your account. 2 places could not be saved and are still on this device.'
    );
  });

  it('reports a transfer where nothing could be saved', () => {
    show({ transferred: 0, failed: 1 });

    expect(screen.getByRole('alert')).toHaveTextContent(
      '0 places you marked before signing up were saved to your account. 1 place could not be saved and is still on this device.'
    );
  });

  it('prevents the default link navigation when dismissing', () => {
    show({ transferred: 2, failed: 0 });

    expect(fireEvent.click(screen.getByTestId('guest-transfer-notice-dismiss'))).toBe(false);
  });

  it('goes away when dismissed', () => {
    show({ transferred: 2, failed: 0 });

    fireEvent.click(screen.getByTestId('guest-transfer-notice-dismiss'));

    expect(screen.queryByTestId('guest-transfer-notice')).not.toBeInTheDocument();
  });
});
