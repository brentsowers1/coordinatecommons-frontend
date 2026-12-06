// Login_Page: moving the places marked before sign-up into a newly created
// account at its first login (see services/guestMarksTransfer.js).

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { LoginPage } from './LoginPage';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  useGuestTransferNotice,
} from '../state/sharedState';
import {
  emptyVisitedPlaceIds,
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

function ResetSharedState() {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  React.useEffect(() => {
    setSession(null);
    setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
    setGuestTransferNotice(null);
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

// Records, in order, each time the session becomes visible to the rest of the
// app. Compared with the order of save calls it shows that every save finished
// before the session was published.
function SessionPublishLogger({ events }) {
  const [session] = useSession();
  React.useEffect(() => {
    if (session) {
      events.push('session-published');
    }
  }, [session, events]);
  return null;
}

// Puts a notice from an earlier login into the store, as it would be if the
// previous account's banner had not been dismissed. Render it after `Probes`:
// a sibling's mount effect runs before a later sibling subscribes to the shared
// hook, and the later sibling would not see the value.
function StaleNoticeSeeder() {
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  React.useEffect(() => {
    setGuestTransferNotice({ transferred: 5, failed: 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function expectStaleNoticeSeeded() {
  expect(JSON.parse(screen.getByTestId('notice-probe').textContent)).toEqual({
    transferred: 5,
    failed: 2,
  });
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

afterEach(() => {
  window.localStorage.clear();
});

describe('LoginPage - transferring places marked before sign-up', () => {
  it('saves the marks to the new account before it is logged in, then clears local storage', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('us-state', 'NV', true);
    setGuestPlaceVisited('country', 'FR', true);
    setPendingGuestTransferUsername('alice');
    const events = [];
    saveVisitedPlace.mockImplementation(async () => {
      events.push('save');
    });

    render(
      <>
        <LoginPage />
        <Probes />
        <SessionPublishLogger events={events} />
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
    expect(events).toEqual(['save', 'save', 'save', 'session-published']);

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

    render(
      <>
        <Probes />
        <StaleNoticeSeeder />
        <LoginPage />
      </>
    );
    expectStaleNoticeSeeded();
    logInAs('bob');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
    expect(screen.getByTestId('notice-probe').textContent).toBe('null');
  });

  it.each([
    ['Alice', 'alice'],
    ['alice', 'ALICE'],
  ])(
    'matches the new account regardless of letter case (logging in as %s, sign-up stored %s)',
    async (loginUsername, pendingUsername) => {
      setGuestPlaceVisited('us-state', 'CA', true);
      setPendingGuestTransferUsername(pendingUsername);

      render(
        <>
          <LoginPage />
          <Probes />
        </>
      );
      logInAs(loginUsername);

      await waitFor(() =>
        expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
      );
      expect(saveVisitedPlace).toHaveBeenCalledTimes(1);
      expect(saveVisitedPlace).toHaveBeenCalledWith(
        expect.objectContaining({ username: loginUsername }),
        'us-state',
        'CA',
        true
      );
      expect(window.localStorage.getItem(GUEST_VISITED_PLACES_STORAGE_KEY)).toBeNull();
      expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
      expect(JSON.parse(screen.getByTestId('notice-probe').textContent)).toEqual({
        transferred: 1,
        failed: 0,
      });
    }
  );

  it('transfers nothing and shows no notice when the new account has no marks to move', async () => {
    setPendingGuestTransferUsername('alice');

    render(
      <>
        <Probes />
        <StaleNoticeSeeder />
        <LoginPage />
      </>
    );
    expectStaleNoticeSeeded();
    logInAs('alice');

    await waitFor(() =>
      expect(screen.getByTestId('session-probe').textContent).toBe('has-session')
    );
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(screen.getByTestId('notice-probe').textContent).toBe('null');
    // The sign-up is settled, so the account is no longer pending.
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBeNull();
  });

  it('discards the marks on an ordinary login with no sign-up pending, without saving them', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setGuestPlaceVisited('country', 'FR', true);

    render(
      <>
        <Probes />
        <StaleNoticeSeeder />
        <LoginPage />
      </>
    );
    expectStaleNoticeSeeded();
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

    render(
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

  it('keeps both the marks and the pending username when a login fails while a sign-up is pending', async () => {
    setGuestPlaceVisited('us-state', 'CA', true);
    setPendingGuestTransferUsername('alice');
    login.mockRejectedValue({ kind: 'INVALID_CREDENTIALS' });

    render(
      <>
        <LoginPage />
        <Probes />
      </>
    );
    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await screen.findByText('The username or password is invalid.');
    expect(saveVisitedPlace).not.toHaveBeenCalled();
    expect(loadGuestVisitedPlaceIds()['us-state']).toEqual({ CA: true });
    expect(window.localStorage.getItem(GUEST_TRANSFER_USERNAME_STORAGE_KEY)).toBe('alice');
    expect(screen.getByTestId('session-probe').textContent).toBe('no-session');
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

    render(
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

    render(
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
