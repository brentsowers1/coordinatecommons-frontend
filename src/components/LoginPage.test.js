// Unit tests for Login_Page behavior (task 18.3).
//
// Covers:
//   - loading/disabled-state UI while an authentication attempt is in
//     flight (Requirement 1.10)
//   - the invalid-credentials error message, and that useSession is left
//     untouched on that path (Requirement 1.8)
//   - the timeout/unreachable error message (Requirement 1.9)
//   - basic rendering sanity: the username/password fields and submit
//     control are present and accessible by label/role (Requirements 1.1,
//     1.2 -- the broader "Map_View is default"/"login control visible"
//     behavior belongs to AuthGate and is covered by AuthGate.test.js)
//   - how a failed attempt is reported (stale errors cleared on resubmit,
//     unrecognized rejections fall back to the timeout message)
//   - clearing the visited-place cache on a successful login
//
// `authenticationService.login` is mocked so no real Cognito call happens;
// `validateCredentials` is left as the real implementation (via
// `jest.requireActual`) so LoginForm's client-side validation still lets a
// well-formed username/password through to `onSubmit`.
//
// Shared-state note: `useSession`/`useVisitedPlaceIdsByCategory` (from
// `make-shared-state-hook`) hold their value at module scope, so it
// persists across tests within this file (Jest isolates modules per test
// *file*, not per test). A `beforeEach` resets both back to their initial
// values via a small harness component before every test. The guest marks in
// localStorage and the visited-place cache are reset the same way.

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { LoginPage } from './LoginPage';
import { useSession, useVisitedPlaceIdsByCategory } from '../state/sharedState';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';
import {
  clearVisitedPlacesCache,
  updateVisitedPlacesCache,
  useVisitedPlacesLoader,
} from '../state/useVisitedPlacesLoader';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  login: jest.fn(),
}));

import { login } from '../services/authenticationService';
jest.mock('../services/visitRecordApiClient', () => ({
  saveUserAttributes: jest.fn(),
  listVisitedPlaces: jest.fn(),
}));
import { saveUserAttributes, listVisitedPlaces } from '../services/visitRecordApiClient';

const INVALID_CREDENTIALS_MESSAGE = 'The username or password is invalid.';
const TIMEOUT_MESSAGE = 'The login attempt could not be completed. Please try again.';

function ResetSharedState() {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  React.useEffect(() => {
    setSession(null);
    setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SessionProbe() {
  const [session] = useSession();
  return <div data-testid="session-probe">{session ? 'has-session' : 'no-session'}</div>;
}

// Stands in for MapView: loads the signed-in user's visited states through the
// real loader, which reuses a cached result for the category if one exists.
function VisitedStatesLoaderProbe() {
  const [session] = useSession();
  const { visitedPlaceIds } = useVisitedPlacesLoader(session, 'us-state');
  return <div data-testid="loader-probe">{JSON.stringify(visitedPlaceIds)}</div>;
}

function fillValidCredentials() {
  fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alice' } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'correct-password' } });
}

beforeEach(() => {
  window.localStorage.clear();
  clearVisitedPlacesCache();
  login.mockReset();
  saveUserAttributes.mockReset();
  saveUserAttributes.mockResolvedValue({});
  listVisitedPlaces.mockReset();
  render(<ResetSharedState />);
});

afterEach(() => {
  window.localStorage.clear();
  clearVisitedPlacesCache();
});

describe('LoginPage - basic rendering', () => {
  it('renders username/password fields and a submit control, accessible by label/role', () => {
    render(<LoginPage />);

    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /log in/i })).toBeInTheDocument();
  });
});

describe('LoginPage - loading/disabled-state UI (Requirement 1.10)', () => {
  it('disables the submit control and shows a loading indicator while login() is pending, then clears it', async () => {
    let resolveLogin;
    login.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLogin = resolve;
        })
    );

    render(<LoginPage />);
    fillValidCredentials();

    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(screen.getByRole('button', { name: /log in/i })).toBeDisabled();
    expect(screen.getByRole('status')).toBeInTheDocument();

    resolveLogin({ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 });

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /log in/i })).not.toBeDisabled();
  });
});

describe('LoginPage - invalid-credentials message (Requirement 1.8)', () => {
  it('shows the invalid-credentials message and leaves useSession untouched', async () => {
    login.mockRejectedValue({ kind: 'INVALID_CREDENTIALS' });

    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();

    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(INVALID_CREDENTIALS_MESSAGE);

    expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');
    // Stays on Login_Page: the form fields are still present.
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
  });
});

describe('LoginPage - timeout/unreachable message (Requirement 1.9)', () => {
  it('shows the timeout/unreachable message and re-enables the submit control', async () => {
    login.mockRejectedValue({ kind: 'TIMEOUT_OR_UNREACHABLE' });

    render(<LoginPage />);
    fillValidCredentials();

    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TIMEOUT_MESSAGE);

    expect(screen.getByRole('button', { name: /log in/i })).not.toBeDisabled();
  });
});

describe('LoginPage - error handling across attempts', () => {
  it('clears the previous error as soon as the form is submitted again', async () => {
    login.mockRejectedValueOnce({ kind: 'INVALID_CREDENTIALS' });

    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_CREDENTIALS_MESSAGE);

    let resolveLogin;
    login.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLogin = resolve;
        })
    );
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    // The second attempt is still pending, and the old error is already gone.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();

    resolveLogin({ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 });
    await waitFor(() =>
      expect(screen.getByTestId('session-probe')).toHaveTextContent('has-session')
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['an unrecognized error kind', { kind: 'SOMETHING_ELSE' }],
    ['an Error object without a kind', new Error('boom')],
    ['a string', 'boom'],
    ['null', null],
    ['undefined', undefined],
  ])('falls back to the timeout message when login rejects with %s', async (_label, rejection) => {
    login.mockRejectedValue(rejection);

    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(TIMEOUT_MESSAGE);
    expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');
    expect(screen.getByRole('button', { name: /log in/i })).not.toBeDisabled();
  });
});

describe('LoginPage - visited-place cache on login', () => {
  it('discards a visited-place result cached by an earlier session so the new user\'s records are loaded', async () => {
    // A result left over from a previous session, as the loader would reuse it.
    updateVisitedPlacesCache('us-state', { CA: true });
    listVisitedPlaces.mockResolvedValue(['NV']);
    login.mockResolvedValue({ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 });

    render(
      <>
        <LoginPage />
        <VisitedStatesLoaderProbe />
      </>
    );
    // Signed out: the stale cached result is what the loader would show.
    expect(screen.getByTestId('loader-probe')).toHaveTextContent('{"CA":true}');
    expect(listVisitedPlaces).not.toHaveBeenCalled();

    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() =>
      expect(listVisitedPlaces).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'alice' }),
        'us-state'
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId('loader-probe')).toHaveTextContent('{"NV":true}')
    );
  });

  it('keeps the cached result when the login fails', async () => {
    updateVisitedPlacesCache('us-state', { CA: true });
    login.mockRejectedValue({ kind: 'INVALID_CREDENTIALS' });

    render(
      <>
        <LoginPage />
        <VisitedStatesLoaderProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));
    await screen.findByRole('alert');

    // A later mount for the same category still finds the cached result.
    expect(listVisitedPlaces).not.toHaveBeenCalled();
    expect(screen.getByTestId('loader-probe')).toHaveTextContent('{"CA":true}');
  });
});

describe('LoginPage - sign-up success message', () => {
  it('renders the successMessage prop above the username field when provided', () => {
    render(<LoginPage successMessage="Your confirmation code was verified. You can now log in." />);

    const message = screen.getByTestId('login-success-message');
    expect(message).toHaveTextContent('Your confirmation code was verified. You can now log in.');

    const usernameField = screen.getByLabelText(/username/i);
    expect(message.compareDocumentPosition(usernameField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not render a success message when the prop is omitted', () => {
    render(<LoginPage />);

    expect(screen.queryByTestId('login-success-message')).not.toBeInTheDocument();
  });
});

describe('LoginPage - sign-up link (Requirement 12.1)', () => {
  it('renders a sign-up link and calls onRequestSignUp when clicked', () => {
    const onRequestSignUp = jest.fn();
    render(<LoginPage onRequestSignUp={onRequestSignUp} />);

    const signUpLink = screen.getByTestId('signup-link');
    expect(signUpLink).toBeInTheDocument();

    fireEvent.click(signUpLink);

    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });
});

describe('LoginPage - saving user attributes on login', () => {
  const loginResult = { username: 'alice', accessToken: 'token-123', expiresAt: Date.now() + 100000 };

  it('saves the user attributes with the new session, including LastLogin, after a successful login', async () => {
    login.mockResolvedValue(loginResult);
    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() => expect(saveUserAttributes).toHaveBeenCalledTimes(1));
    const [session, attributes] = saveUserAttributes.mock.calls[0];
    expect(session).toEqual(
      expect.objectContaining({ username: 'alice', accessToken: 'token-123' })
    );
    expect(Object.keys(attributes)).toEqual(['LastLogin']);
    expect(new Date(attributes.LastLogin).toISOString()).toBe(attributes.LastLogin);
    expect(screen.getByTestId('session-probe')).toHaveTextContent('has-session');
  });

  it('does not save user attributes when the login fails', async () => {
    login.mockRejectedValue({ kind: 'INVALID_CREDENTIALS' });
    render(<LoginPage />);
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await screen.findByRole('alert');
    expect(saveUserAttributes).not.toHaveBeenCalled();
  });

  it('still signs the user in, with no error shown, when saving the attributes fails', async () => {
    login.mockResolvedValue(loginResult);
    saveUserAttributes.mockRejectedValue({ kind: 'FAILURE' });
    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() => expect(saveUserAttributes).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('session-probe')).toHaveTextContent('has-session')
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not wait for the save to finish before completing the login', async () => {
    login.mockResolvedValue(loginResult);
    saveUserAttributes.mockReturnValue(new Promise(() => {}));
    render(
      <>
        <LoginPage />
        <SessionProbe />
      </>
    );
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await waitFor(() =>
      expect(screen.getByTestId('session-probe')).toHaveTextContent('has-session')
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).not.toBeDisabled());
  });
});