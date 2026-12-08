// LoginPage: the form while a login is in flight, its error messages, the
// sign-up link and success message, and recording the login in the user's
// attributes.
//
// `authenticationService.login` is mocked so no Cognito call happens;
// `validateCredentials` stays real so LoginForm lets well-formed input
// through to `onSubmit`.
//
// `useSession` and `useVisitedPlaceIdsByCategory` keep their values at module
// scope, so `beforeEach` resets them.

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { LoginPage } from './LoginPage';
import { useSession, useVisitedPlaceIdsByCategory } from '../state/sharedState';
import { SessionActionsProvider } from '../state/session';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  login: jest.fn(),
}));

import { login } from '../services/authenticationService';
jest.mock('../services/visitRecordApiClient', () => ({
  saveUserAttributes: jest.fn(),
}));
import { saveUserAttributes } from '../services/visitRecordApiClient';

const INVALID_CREDENTIALS_MESSAGE = 'The username or password is invalid.';
const TIMEOUT_MESSAGE = 'The login attempt could not be completed. Please try again.';

function renderLoginPage(element) {
  return render(<SessionActionsProvider>{element}</SessionActionsProvider>);
}

function ResetSharedState() {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  React.useEffect(() => {
    setSession(null);
    setVisitedPlaceIdsByCategory({ 'us-state': {}, 'us-county': {}, 'canada-state': {}, country: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SessionProbe() {
  const [session] = useSession();
  return <div data-testid="session-probe">{session ? 'has-session' : 'no-session'}</div>;
}

function fillValidCredentials() {
  fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alice' } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'correct-password' } });
}

beforeEach(() => {
  login.mockReset();
  saveUserAttributes.mockReset();
  saveUserAttributes.mockResolvedValue({});
  render(<ResetSharedState />);
});

describe('LoginPage - basic rendering', () => {
  it('renders username/password fields and a submit control, accessible by label/role', () => {
    renderLoginPage(<LoginPage />);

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

    renderLoginPage(<LoginPage />);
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

    renderLoginPage(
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

    renderLoginPage(<LoginPage />);
    fillValidCredentials();

    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TIMEOUT_MESSAGE);

    expect(screen.getByRole('button', { name: /log in/i })).not.toBeDisabled();
  });
});

describe('LoginPage - sign-up success message', () => {
  it('renders the successMessage prop above the username field when provided', () => {
    renderLoginPage(<LoginPage successMessage="Your confirmation code was verified. You can now log in." />);

    const message = screen.getByTestId('login-success-message');
    expect(message).toHaveTextContent('Your confirmation code was verified. You can now log in.');

    const usernameField = screen.getByLabelText(/username/i);
    expect(message.compareDocumentPosition(usernameField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not render a success message when the prop is omitted', () => {
    renderLoginPage(<LoginPage />);

    expect(screen.queryByTestId('login-success-message')).not.toBeInTheDocument();
  });
});

describe('LoginPage - sign-up link (Requirement 12.1)', () => {
  it('renders a sign-up link and calls onRequestSignUp when clicked', () => {
    const onRequestSignUp = jest.fn();
    renderLoginPage(<LoginPage onRequestSignUp={onRequestSignUp} />);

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
    renderLoginPage(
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
    renderLoginPage(<LoginPage />);
    fillValidCredentials();
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    await screen.findByRole('alert');
    expect(saveUserAttributes).not.toHaveBeenCalled();
  });

  it('still signs the user in, with no error shown, when saving the attributes fails', async () => {
    login.mockResolvedValue(loginResult);
    saveUserAttributes.mockRejectedValue({ kind: 'FAILURE' });
    renderLoginPage(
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
    renderLoginPage(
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