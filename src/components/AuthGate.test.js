// AuthGate's routing: which page it shows, URL and category sync, the
// session restore on reload, and the banners it renders above every page.
// The pages and TopNav are mocked; their own behavior has its own tests.
//
// `useSession` and the other shared stores keep their values at module scope,
// so `beforeEach` resets them.

import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

import {
  useSession,
  useSelectedPlaceCategory,
  useToastError,
  useVisitedPlaceIdsByCategory,
} from '../state/sharedState';
import { SESSION_HINT_STORAGE_KEY } from '../state/sessionPersistence';
import { restoreSession } from '../services/authenticationService';

// By default no session can be restored (a signed-out visitor).
jest.mock('../services/authenticationService', () => ({
  restoreSession: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('./MapView', () => {
  const { LoginPromptBanner } = require('./LoginPromptBanner');
  return {
    MapView: ({ onRequestLogin, onRequestSignUp }) => (
      <div data-testid="mock-map-page">
        <LoginPromptBanner
          onRequestLogin={onRequestLogin}
          onRequestSignUp={onRequestSignUp}
        />
      </div>
    ),
  };
});
jest.mock('./LoginPage', () => ({
  LoginPage: ({ onRequestSignUp, successMessage }) => (
    <div data-testid="mock-login-page">
      {successMessage ? (
        <div data-testid="mock-login-success-message">{successMessage}</div>
      ) : null}
      <button type="button" onClick={onRequestSignUp} data-testid="mock-signup-link">
        Sign up
      </button>
    </div>
  ),
}));
jest.mock('./SignUpPage', () => ({
  SignUpPage: ({ onSignUpComplete }) => (
    <div data-testid="mock-signup-page">
      <button
        type="button"
        onClick={() => onSignUpComplete('some test message')}
        data-testid="mock-signup-complete"
      >
        Complete sign up
      </button>
    </div>
  ),
}));
jest.mock('./PublicPlacesPage', () => ({
  PublicPlacesPage: ({
    username,
    placeCategory,
    showSignUpPrompt,
    onRequestLogin,
    onRequestSignUp,
  }) => (
    <div data-testid="mock-public-places-page">
      {username}:{placeCategory}
      {showSignUpPrompt ? (
        <>
          <button type="button" onClick={onRequestLogin} data-testid="mock-public-places-login-link">
            Log in
          </button>
          <button type="button" onClick={onRequestSignUp} data-testid="mock-public-places-signup-link">
            Sign up
          </button>
        </>
      ) : null}
    </div>
  ),
}));
jest.mock('./TopNav', () => ({
  TopNav: ({ onRequestLogin, onNavigateToPlaceCategory, activePlaceCategory }) => (
    <div data-testid="mock-top-nav" data-active-category={activePlaceCategory || ''}>
      <button
        type="button"
        onClick={() => onNavigateToPlaceCategory('country')}
        data-testid="mock-country-link"
      >
        Countries
      </button>
      <button type="button" onClick={onRequestLogin} data-testid="mock-login-control">
        Log in
      </button>
    </div>
  ),
}));

import { AuthGate } from './AuthGate';

function ResetSession() {
  const [, setSession] = useSession();
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const [, setToastError] = useToastError();
  React.useEffect(() => {
    setSession(null);
    setSelectedPlaceCategory('us-state');
    setToastError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SessionProbeForSignUp() {
  const [session] = useSession();
  return (
    <div data-testid="session-probe-signup">{session ? 'has-session' : 'no-session'}</div>
  );
}

function SessionSetter() {
  const [, setSession] = useSession();
  return (
    <button
      type="button"
      data-testid="set-session"
      onClick={() =>
        setSession({ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 })
      }
    >
      Sign in
    </button>
  );
}

function SessionClearer() {
  const [, setSession] = useSession();
  return (
    <button type="button" data-testid="clear-session" onClick={() => setSession(null)}>
      Sign out
    </button>
  );
}

function SelectedPlaceCategoryControl() {
  const [selectedPlaceCategory] = useSelectedPlaceCategory();
  return <div data-testid="selected-place-category">{selectedPlaceCategory}</div>;
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  const { unmount } = render(<ResetSession />);
  unmount();
});

describe('AuthGate', () => {
  it('renders the default map route (Requirement 1.1)', async () => {
    render(<AuthGate />);

    expect(await screen.findByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('loads a public shared-places URL without requiring a session', async () => {
    window.history.replaceState(
      {},
      '',
      '/places/alice/us-county'
    );

    render(<AuthGate />);

    expect(await screen.findByTestId('mock-public-places-page')).toHaveTextContent(
      'alice:us-county'
    );
    expect(screen.getByTestId('mock-top-nav')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-public-places-signup-link'));
    expect(await screen.findByTestId('mock-signup-page')).toBeInTheDocument();
  });

  it('opens LoginPage from a guest public places page', async () => {
    window.history.replaceState({}, '', '/places/alice/country');

    render(<AuthGate />);

    fireEvent.click(await screen.findByTestId('mock-public-places-login-link'));

    expect(await screen.findByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-public-places-page')).not.toBeInTheDocument();
  });

  it('renders the top header for signed-out visitors and keeps it after login', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    const header = document.querySelector('header');
    expect(header).toContainElement(screen.getByTestId('mock-top-nav'));

    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(header).toContainElement(screen.getByTestId('mock-top-nav'));
  });

  it('discards the signed-out visitor\'s local marks when a session is restored on reload', async () => {
    window.sessionStorage.setItem(SESSION_HINT_STORAGE_KEY, '1');
    restoreSession.mockResolvedValueOnce({
      username: 'alice',
      accessToken: 'token',
      expiresAt: Date.now() + 100000,
    });

    function VisitedProbe() {
      const [visitedPlaceIdsByCategory, setVisitedPlaceIdsByCategory] =
        useVisitedPlaceIdsByCategory();
      return (
        <>
          <button
            type="button"
            data-testid="seed-guest-marks"
            onClick={() =>
              setVisitedPlaceIdsByCategory({
                'us-state': { '06': true },
                'us-county': {},
                country: {},
              })
            }
          >
            Seed
          </button>
          <div data-testid="visited-probe">{JSON.stringify(visitedPlaceIdsByCategory['us-state'])}</div>
        </>
      );
    }

    // Guest marks are in the store (as loaded from local storage at startup)
    // before the restored session arrives.
    render(<VisitedProbe />);
    fireEvent.click(screen.getByTestId('seed-guest-marks'));
    expect(screen.getByTestId('visited-probe').textContent).toBe('{"06":true}');

    await act(async () => {
      render(
        <>
          <AuthGate />
          <SessionProbeForSignUp />
        </>
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId('session-probe-signup')).toHaveTextContent('has-session')
    );
    expect(screen.getByTestId('visited-probe').textContent).toBe('{}');
  });

  it('lets a signed-out visitor pick a category from the top header', () => {
    render(<AuthGate />);

    fireEvent.click(screen.getByTestId('mock-country-link'));

    expect(window.location.pathname).toBe('/countries');
    expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', 'country');
  });

  it('returns the map to US states when a user signs out after choosing another category', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
        <SessionClearer />
        <SelectedPlaceCategoryControl />
      </>
    );

    fireEvent.click(screen.getByTestId('set-session'));
    fireEvent.click(screen.getByTestId('mock-country-link'));
    expect(window.location.pathname).toBe('/countries');
    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');

    fireEvent.click(screen.getByTestId('clear-session'));

    expect(window.location.pathname).toBe('/');
    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('us-state');
  });

  it('returns to MapPage automatically once the session becomes non-null (Requirements 1.6/1.7)', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('navigates an authenticated user to the selected category URL and synchronizes the map category', () => {
    window.history.replaceState({}, '', '/');
    render(
      <>
        <AuthGate />
        <SessionSetter />
        <SelectedPlaceCategoryControl />
      </>
    );

    fireEvent.click(screen.getByTestId('set-session'));
    fireEvent.click(screen.getByTestId('mock-country-link'));

    expect(window.location.pathname).toBe('/countries');
    expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', 'country');
    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');
  });

  it('navigates Login_Page -> Sign_Up_Page -> back to Login_Page on onSignUpComplete, without ever setting useSession (Requirement 12.1, 12.2, 12.7)', async () => {
    render(
      <>
        <AuthGate />
        <SessionProbeForSignUp />
      </>
    );

    // Login_Page -> Sign_Up_Page, via LoginPage's sign-up link.
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(await screen.findByTestId('mock-signup-link'));

    expect(await screen.findByTestId('mock-signup-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Sign_Up_Page -> Login_Page, via onSignUpComplete.
    fireEvent.click(screen.getByTestId('mock-signup-complete'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-signup-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Signing up and confirming never creates a session.
    expect(screen.getByTestId('session-probe-signup')).toHaveTextContent('no-session');

    // The message passed to onSignUpComplete reaches LoginPage.
    expect(screen.getByTestId('mock-login-success-message')).toHaveTextContent(
      'some test message'
    );
  });

  it('navigates from the unauthenticated map page to Login_Page via the login-prompt banner\'s "Log in" link (Requirement 9.2)', () => {
    render(<AuthGate />);

    // Starting point: unauthenticated, on the map page, banner showing.
    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.getByTestId('login-prompt-banner')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-signup-page')).not.toBeInTheDocument();
  });

  it('navigates from the unauthenticated map page to Sign_Up_Page via the login-prompt banner\'s "sign up for an account" link (Requirement 9.2)', () => {
    render(<AuthGate />);

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));

    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('clears the sign-up success message once a subsequent login succeeds', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    // Login_Page -> Sign_Up_Page -> back to Login_Page, with a message.
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('mock-signup-link'));
    fireEvent.click(screen.getByTestId('mock-signup-complete'));

    expect(screen.getByTestId('mock-login-success-message')).toHaveTextContent(
      'some test message'
    );

    // A successful login clears the message and returns to MapPage.
    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

    // Log back in to inspect LoginPage's props again -- the message
    // should no longer be present since a successful login already
    // cleared it.
    act(() => {
      fireEvent.click(screen.getByTestId('mock-login-control'));
    });
    expect(screen.queryByTestId('mock-login-success-message')).not.toBeInTheDocument();
  });

  it('shows a failed save as a toast until it is dismissed', () => {
    function ToastSetter() {
      const [, setToastError] = useToastError();
      return (
        <button type="button" data-testid="set-toast" onClick={() => setToastError({ kind: 'TIMEOUT' })}>
          Fail a save
        </button>
      );
    }
    render(
      <>
        <AuthGate />
        <ToastSetter />
      </>
    );
    expect(screen.queryByTestId('toast-error')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('set-toast'));
    expect(screen.getByTestId('toast-error')).toHaveTextContent(
      'Your change was not saved because the server did not respond.'
    );

    fireEvent.click(screen.getByTestId('toast-error-dismiss'));
    expect(screen.queryByTestId('toast-error')).not.toBeInTheDocument();
  });
});
