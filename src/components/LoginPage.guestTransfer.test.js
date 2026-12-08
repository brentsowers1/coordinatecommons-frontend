// Login_Page: moving the places marked before sign-up into a newly created
// account at its first login (see services/guestMarksTransfer.js).

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { LoginPage } from './LoginPage';
import { SessionActionsProvider } from '../state/session';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  useGuestTransferNotice,
} from '../state/sharedState';
import {
  GUEST_TRANSFER_USERNAME_STORAGE_KEY,
  GUEST_VISITED_PLACES_STORAGE_KEY,
  loadGuestVisitedPlaceIds,
  setGuestPlaceVisited,
  setPendingGuestTransferUsername,
} from '../state/guestVisitedPlacesStorage';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  login: jest.fn(),
}));
jest.mock('../services/visitRecordApiClient', () => ({
  saveUserAttributes: jest.fn(),
  saveVisitedPlace: jest.fn(),
}));

import { login } from '../services/authenticationService';
import { saveUserAttributes, saveVisitedPlace } from '../services/visitRecordApiClient';

function renderLoginPage(element) {
  return render(<SessionActionsProvider>{element}</SessionActionsProvider>);
}

function ResetSharedState() {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  React.useEffect(() => {
    setSession(null);
    setVisitedPlaceIdsByCategory({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    // A stale notice, so tests expecting `null` prove that login clears it.
    setGuestTransferNotice({ transferred: 9, failed: 9 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function Probes() {
  const [session] = useSession();
  const [notice] = useGuestTransferNotice();
  return (
    <>
      <div data-testid="session-probe">{session ? 'has-session' : 'no-session'}</div>
      <div data-testid="notice-probe">{JSON.stringify(notice)}</div>
    </>
  );
}

function logInAs(username) {
  login.mockResolvedValue({ username, accessToken: 'token', expiresAt: Date.now() + 100000 });
  fireEvent.change(screen.getByLabelText(/username/i), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'correct-password' } });
  fireEvent.click(screen.getByRole('button', { name: /log in/i }));
}

beforeEach(() => {
  window.localStorage.clear();
  login.mockReset();
  saveUserAttributes.mockReset();
  saveUserAttributes.mockResolvedValue({});
  saveVisitedPlace.mockReset();
  saveVisitedPlace.mockResolvedValue({});
  render(<ResetSharedState />);
});

describe('LoginPage - transferring places marked before sign-up', () => {
  it('saves the marks to the new account at login, then clears local storage', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('us-state', 'NV', true);
    setGuestPlaceVisited('country', 'FR', true);
    setPendingGuestTransferUsername('alice');

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    logInAs('alice');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    const session = expect.objectContaining({ username: 'alice', accessToken: 'token' });
    expect(saveVisitedPlace).toHaveBeenCalledTimes(3);
    expect(saveVisitedPlace).toHaveBeenCalledWith(session, 'us-state', 'CA', true);
    expect(saveVisitedPlace).toHaveBeenCalledWith(session, 'us-state', 'NV', true);
    expect(saveVisitedPlace).toHaveBeenCalledWith(session, 'country', 'FR', true);

    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
    expect(JSON.parse(screen.getByTestId('notice-probe').textContent)).toEqual({
      transferred: 3,
      failed: 0,
    });
  });

  it('transfers nothing for an account other than the one just created', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    logInAs('bob');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
    expect(screen.getByTestId('notice-probe').textContent).toBe('null');
  });

  it('discards the marks on an ordinary login with no sign-up pending, without saving them', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('country', 'FR', true);

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    logInAs('alice');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('notice-probe').textContent).toBe('null');
  });

  it('does not discard the marks when a failed login leaves the visitor signed out', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    login.mockRejectedValue({ kind: 'INVALID_CREDENTIALS' });

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await screen.findByText('The username or password is invalid.');
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
  });

  it('still logs in when a save fails, and keeps the unsaved marks for the next login', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('country', 'FR', true);
    setPendingGuestTransferUsername('alice');
    saveVisitedPlace.mockImplementation(async (_session, placeCategory) => {
      if (placeCategory === 'country') {
        throw { kind: 'FAILURE' };
      }
    });

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    logInAs('alice');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({});
    expect(loadGuestVisitedPlaceIds().country).toEqual({ FR: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
    expect(JSON.parse(screen.getByTestId('notice-probe').textContent)).toEqual({
      transferred: 1,
      failed: 1,
    });
  });

  it('shows progress while the marks are being saved', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');
    let finishSave;
    saveVisitedPlace.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        })
    );

    renderLoginPage(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    logInAs('alice');

    expect(await screen.findByTestId('login-transfer-progress')).toHaveTextContent(
      'Saving the places you marked to your new account'
    );
    expect(screen.getByTestId('session-probe').textContent).toBe('no-session');

    finishSave({});
    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(screen.queryByTestId('login-transfer-progress')).not.toBeInTheDocument();
  });
});
