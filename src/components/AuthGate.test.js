// Tests for AuthGate: the navigation-state owner (see AuthGate.jsx's module
// comment for the design rationale).
//
// MapPage, LoginPage, SignUpPage, MyPage, PlaceEditorPage, PublicPlacesPage,
// and TopNav are mocked so this file only exercises AuthGate's own logic:
// default-to-MapPage (Requirement 1.1), URL <-> route synchronization
// (including popstate), switching to LoginPage/SignUpPage via the pages'
// callbacks (Requirements 1.2, 12.1), returning to the map once useSession
// becomes non-null (Requirements 1.6/1.7), session restore on reload, and
// publishing the header height. Each page's own behavior is covered by its own
// test file. GuestTransferNotice is intentionally NOT mocked so the test can
// prove AuthGate renders it.
//
// Shared-state note: the shared hooks hold their values at module scope, so
// they persist across tests within this file. A `beforeEach` resets them via
// a small harness component before every test (matching LoginPage.test.js's
// convention).

import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';

import {
  useSession,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
  useGuestTransferNotice,
} from '../state/sharedState';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';
import { restoreSession } from '../services/authenticationService';

// By default no session can be restored (a signed-out visitor).
jest.mock('../services/authenticationService', () => ({
  restoreSession: jest.fn(() => Promise.resolve(null)),
}));

// The MapPage mock renders the REAL `LoginPromptBanner` with whatever
// navigation callbacks AuthGate passes it, standing in for the
// MapPage -> MapView -> banner nesting (whose own forwarding is covered by
// MapPage.test.js/MapView.test.js). That keeps the heavy Maps
// loader/region-fetch out of this file while still exercising the real
// user-facing navigation added by Requirement 9.2: clicking the banner's
// links from the map page shows Login_Page / Sign_Up_Page.
jest.mock('./MapPage', () => {
  const { LoginPromptBanner } = require('./LoginPromptBanner');
  return {
    MapPage: ({ onRequestLogin, onRequestSignUp }) => (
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
jest.mock('./MyPage', () => ({
  MyPage: ({ onNavigateToEditor, onRequestLogin, onRequestSignUp }) => (
    <div data-testid="mock-my-page">
      <button
        type="button"
        onClick={() => onNavigateToEditor('country')}
        data-testid="mock-my-page-edit-country"
      >
        Edit countries
      </button>
      <button type="button" onClick={onRequestLogin} data-testid="mock-my-page-login-link">
        Log in
      </button>
      <button type="button" onClick={onRequestSignUp} data-testid="mock-my-page-signup-link">
        Sign up
      </button>
    </div>
  ),
}));
jest.mock('./PlaceEditorPage', () => ({
  PlaceEditorPage: ({ placeCategory, onRequestLogin, onRequestSignUp }) => (
    <div data-testid="mock-place-editor-page">
      {placeCategory}
      <button type="button" onClick={onRequestLogin} data-testid="mock-editor-login-link">
        Log in
      </button>
      <button type="button" onClick={onRequestSignUp} data-testid="mock-editor-signup-link">
        Sign up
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
  TopNav: ({
    onRequestLogin,
    onNavigateToMyPage,
    onNavigateToPlaceCategory,
    activePlaceCategory,
  }) => (
    <div data-testid="mock-top-nav" data-active-category={activePlaceCategory || ''}>
      <button type="button" onClick={onNavigateToMyPage} data-testid="mock-my-page-link">
        My Page
      </button>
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

function makeSession(username = 'alice') {
  return { username, accessToken: 'token', expiresAt: Date.now() + 100000 };
}

function ResetSharedState() {
  const [, setSession] = useSession();
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  React.useEffect(() => {
    setSession(null);
    setSelectedPlaceCategory('us-state');
    setVisitedPlaceIdsByCategory(emptyVisitedPlaceIds());
    setGuestTransferNotice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SessionProbe() {
  const [session] = useSession();
  return (
    <div data-testid="session-probe">{session ? `session:${session.username}` : 'no-session'}</div>
  );
}

function SessionSetter() {
  const [, setSession] = useSession();
  return (
    <button
      type="button"
      data-testid="set-session"
      onClick={() => setSession(makeSession())}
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
  const [selectedPlaceCategory, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  return (
    <>
      <button
        type="button"
        data-testid="set-country-category"
        onClick={() => setSelectedPlaceCategory('country')}
      >
        Select countries
      </button>
      <div data-testid="selected-place-category">{selectedPlaceCategory}</div>
    </>
  );
}

function VisitedProbe() {
  const [visitedPlaceIdsByCategory, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  return (
    <>
      <button
        type="button"
        data-testid="seed-guest-marks"
        onClick={() =>
          setVisitedPlaceIdsByCategory({
            ...emptyVisitedPlaceIds(),
            'us-state': { CA: true },
          })
        }
      >
        Seed
      </button>
      <div data-testid="visited-probe">{JSON.stringify(visitedPlaceIdsByCategory['us-state'])}</div>
    </>
  );
}

function GuestTransferNoticeSeeder() {
  const [, setGuestTransferNotice] = useGuestTransferNotice();
  return (
    <button
      type="button"
      data-testid="seed-transfer-notice"
      onClick={() => setGuestTransferNotice({ transferred: 2, failed: 1 })}
    >
      Seed notice
    </button>
  );
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  const { unmount } = render(<ResetSharedState />);
  unmount();
});

describe('AuthGate', () => {
  it('renders MapPage by default (Requirement 1.1)', () => {
    render(<AuthGate />);

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
  });

  it('loads a public shared-places URL without requiring a session', () => {
    window.history.replaceState(
      {},
      '',
      '/places/alice/canada-state'
    );

    render(<AuthGate />);

    expect(screen.getByTestId('mock-public-places-page')).toHaveTextContent(
      'alice:canada-state'
    );
    expect(screen.getByTestId('mock-top-nav')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-public-places-signup-link'));
    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
  });

  it('opens LoginPage from a guest public places page', () => {
    window.history.replaceState({}, '', '/places/alice/country');

    render(<AuthGate />);

    fireEvent.click(screen.getByTestId('mock-public-places-login-link'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-public-places-page')).not.toBeInTheDocument();
  });

  it('renders the top navigation inside the header for signed-out visitors and keeps it after login', () => {
    render(
      <>
        <AuthGate />
        <SessionSetter />
      </>
    );

    const header = document.querySelector('header');
    expect(header).not.toBeNull();
    expect(within(header).getByTestId('mock-top-nav')).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByTestId('set-session'));
    });

    const headerAfterLogin = document.querySelector('header');
    expect(headerAfterLogin).not.toBeNull();
    expect(within(headerAfterLogin).getByTestId('mock-top-nav')).toBeInTheDocument();
  });

  it('discards the signed-out visitor\'s local marks when a session is restored on reload', async () => {
    restoreSession.mockResolvedValueOnce(makeSession());

    // Guest marks are in the store (as loaded from local storage at startup)
    // before the restored session arrives.
    render(<VisitedProbe />);
    fireEvent.click(screen.getByTestId('seed-guest-marks'));
    expect(screen.getByTestId('visited-probe').textContent).toBe('{"CA":true}');

    await act(async () => {
      render(<SessionProbe />);
      render(<AuthGate />);
    });

    expect(screen.getByTestId('session-probe')).toHaveTextContent('session:alice');
    expect(screen.getByTestId('visited-probe').textContent).toBe('{}');
  });

  it('lets a signed-out visitor pick a category from the top header', () => {
    render(
      <>
        <AuthGate />
        <SelectedPlaceCategoryControl />
      </>
    );

    fireEvent.click(screen.getByTestId('mock-country-link'));

    expect(window.location.pathname).toBe('/countries');
    expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', 'country');
    expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');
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
    expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', 'us-state');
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

  it('navigates Login_Page -> Sign_Up_Page -> back to Login_Page on onSignUpComplete, without ever setting useSession (Requirement 12.1, 12.2, 12.7)', () => {
    render(
      <>
        <AuthGate />
        <SessionProbe />
      </>
    );

    // Login_Page -> Sign_Up_Page, via LoginPage's sign-up link.
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('mock-signup-link'));

    expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Sign_Up_Page -> Login_Page, via onSignUpComplete.
    fireEvent.click(screen.getByTestId('mock-signup-complete'));

    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-signup-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

    // Requirement 12.7: sign-up + confirmation never creates a Session.
    expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');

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
    expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-login-success-message')).not.toBeInTheDocument();
  });

  describe('browser history (popstate)', () => {
    it('re-reads the route when the user goes Back/Forward to another URL', () => {
      render(
        <>
          <AuthGate />
          <SelectedPlaceCategoryControl />
        </>
      );
      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

      window.history.pushState({}, '', '/places/alice/country');
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      expect(screen.getByTestId('mock-public-places-page')).toHaveTextContent('alice:country');
      expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();

      window.history.pushState({}, '', '/countries');
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
      expect(screen.getByTestId('mock-top-nav')).toHaveAttribute(
        'data-active-category',
        'country'
      );
      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');
    });

    it('stops listening for popstate after unmount', () => {
      const removeSpy = jest.spyOn(window, 'removeEventListener');
      try {
        const { unmount } = render(<AuthGate />);
        unmount();

        expect(removeSpy).toHaveBeenCalledWith('popstate', expect.any(Function));
      } finally {
        removeSpy.mockRestore();
      }
    });
  });

  describe('guest category handling', () => {
    it('keeps the Canadian provinces category for a guest who opens /canadian-provinces', () => {
      window.history.replaceState({}, '', '/canadian-provinces');

      render(
        <>
          <SelectedPlaceCategoryControl />
          <AuthGate />
        </>
      );

      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('canada-state');
      expect(screen.getByTestId('mock-top-nav')).toHaveAttribute(
        'data-active-category',
        'canada-state'
      );
    });

    it('resets a guest on the root URL to US states', () => {
      render(<SelectedPlaceCategoryControl />);
      fireEvent.click(screen.getByTestId('set-country-category'));
      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');

      render(<AuthGate />);

      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('us-state');
      expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', 'us-state');
    });
  });

  describe('My Page and editor routes', () => {
    it('opens /mypage from the top navigation My Page callback', () => {
      render(<AuthGate />);

      fireEvent.click(screen.getByTestId('mock-my-page-link'));

      expect(window.location.pathname).toBe('/mypage');
      expect(screen.getByTestId('mock-my-page')).toBeInTheDocument();
      expect(screen.queryByTestId('mock-map-page')).not.toBeInTheDocument();
      expect(screen.getByTestId('mock-top-nav')).toHaveAttribute('data-active-category', '');
    });

    it('renders MyPage at /mypage and opens Login_Page from its log in callback', () => {
      window.history.replaceState({}, '', '/mypage');
      render(<AuthGate />);

      expect(screen.getByTestId('mock-my-page')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('mock-my-page-login-link'));
      expect(screen.getByTestId('mock-login-page')).toBeInTheDocument();
      expect(screen.queryByTestId('mock-my-page')).not.toBeInTheDocument();
    });

    it('opens Sign_Up_Page from the MyPage sign up callback', () => {
      window.history.replaceState({}, '', '/mypage');
      render(<AuthGate />);

      fireEvent.click(screen.getByTestId('mock-my-page-signup-link'));

      expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    });

    it('opens the category editor from the MyPage edit callback and keeps the category in sync', () => {
      window.history.replaceState({}, '', '/mypage');
      render(
        <>
          <AuthGate />
          <SelectedPlaceCategoryControl />
        </>
      );

      fireEvent.click(screen.getByTestId('mock-my-page-edit-country'));

      expect(window.location.pathname).toBe('/places/my/country');
      expect(screen.getByTestId('mock-place-editor-page')).toHaveTextContent('country');
      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('country');
    });

    it('wires the editor page login and sign up callbacks', () => {
      window.history.replaceState({}, '', '/places/my/us-county');
      render(<AuthGate />);

      expect(screen.getByTestId('mock-place-editor-page')).toHaveTextContent('us-county');

      fireEvent.click(screen.getByTestId('mock-editor-signup-link'));
      expect(screen.getByTestId('mock-signup-page')).toBeInTheDocument();
    });

    it('returns to the map after login from /mypage', () => {
      window.history.replaceState({}, '', '/mypage');
      render(
        <>
          <AuthGate />
          <SessionSetter />
        </>
      );

      act(() => {
        fireEvent.click(screen.getByTestId('set-session'));
      });

      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
    });
  });

  describe('session restore on reload', () => {
    it('keeps the requested /mypage route when a session is restored', async () => {
      restoreSession.mockResolvedValueOnce(makeSession());
      window.history.replaceState({}, '', '/mypage');

      await act(async () => {
        render(
          <>
            <AuthGate />
            <SessionProbe />
          </>
        );
      });

      expect(screen.getByTestId('session-probe')).toHaveTextContent('session:alice');
      expect(screen.getByTestId('mock-my-page')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/mypage');
    });

    it('keeps a requested editor URL and its category when a session is restored', async () => {
      restoreSession.mockResolvedValueOnce(makeSession());
      window.history.replaceState({}, '', '/places/my/canada-state');

      await act(async () => {
        render(
          <>
            <SelectedPlaceCategoryControl />
            <AuthGate />
          </>
        );
      });

      expect(screen.getByTestId('mock-place-editor-page')).toHaveTextContent('canada-state');
      expect(window.location.pathname).toBe('/places/my/canada-state');
      expect(screen.getByTestId('selected-place-category')).toHaveTextContent('canada-state');
    });

    it('does not let a late restore result overwrite a login that happened first', async () => {
      let resolveRestore;
      restoreSession.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRestore = resolve;
        })
      );

      render(
        <>
          <AuthGate />
          <SessionSetter />
          <SessionProbe />
          <VisitedProbe />
        </>
      );

      act(() => {
        fireEvent.click(screen.getByTestId('set-session'));
      });
      // Marks in the store after the login must survive the late restore.
      fireEvent.click(screen.getByTestId('seed-guest-marks'));
      expect(screen.getByTestId('session-probe')).toHaveTextContent('session:alice');

      await act(async () => {
        resolveRestore(makeSession('bob'));
      });

      expect(screen.getByTestId('session-probe')).toHaveTextContent('session:alice');
      expect(screen.getByTestId('visited-probe').textContent).toBe('{"CA":true}');
    });

    it('stays signed out when the restore fails', async () => {
      restoreSession.mockRejectedValueOnce(new Error('storage unavailable'));

      await act(async () => {
        render(
          <>
            <AuthGate />
            <SessionProbe />
          </>
        );
      });

      expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');
      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
    });

    it('ignores a restore result that arrives after AuthGate unmounted', async () => {
      let resolveRestore;
      restoreSession.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRestore = resolve;
        })
      );

      const { unmount } = render(<AuthGate />);
      render(<SessionProbe />);
      unmount();

      await act(async () => {
        resolveRestore(makeSession());
      });

      expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');
    });

    it('takes a restored user off /mypage and back to the map on sign out', async () => {
      restoreSession.mockResolvedValueOnce(makeSession());
      window.history.replaceState({}, '', '/mypage');

      await act(async () => {
        render(
          <>
            <AuthGate />
            <SessionClearer />
          </>
        );
      });
      expect(screen.getByTestId('mock-my-page')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('clear-session'));

      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
      expect(screen.queryByTestId('mock-my-page')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
    });
  });

  describe('shared place pages', () => {
    it('keeps a signed-in viewer on the shared page after sign out and then offers the sign-up prompt', async () => {
      restoreSession.mockResolvedValueOnce(makeSession());
      window.history.replaceState({}, '', '/places/bob/country');

      await act(async () => {
        render(
          <>
            <AuthGate />
            <SessionClearer />
          </>
        );
      });

      // A signed-in viewer is not prompted to log in or sign up.
      expect(screen.getByTestId('mock-public-places-page')).toHaveTextContent('bob:country');
      expect(screen.queryByTestId('mock-public-places-login-link')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-public-places-signup-link')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('clear-session'));

      expect(screen.getByTestId('mock-public-places-page')).toHaveTextContent('bob:country');
      expect(window.location.pathname).toBe('/places/bob/country');
      expect(screen.getByTestId('mock-public-places-login-link')).toBeInTheDocument();
      expect(screen.getByTestId('mock-public-places-signup-link')).toBeInTheDocument();
    });

    it('shows the sign-up prompt to a guest viewer', () => {
      window.history.replaceState({}, '', '/places/bob/country');

      render(<AuthGate />);

      expect(screen.getByTestId('mock-public-places-login-link')).toBeInTheDocument();
      expect(screen.getByTestId('mock-public-places-signup-link')).toBeInTheDocument();
    });
  });

  describe('guest transfer notice', () => {
    it('shows the partial-transfer notice after login and lets the user dismiss it', () => {
      render(
        <>
          <AuthGate />
          <SessionSetter />
          <GuestTransferNoticeSeeder />
        </>
      );
      expect(screen.queryByTestId('guest-transfer-notice')).not.toBeInTheDocument();

      // LoginPage records the transfer result, then sets the session.
      fireEvent.click(screen.getByTestId('seed-transfer-notice'));
      act(() => {
        fireEvent.click(screen.getByTestId('set-session'));
      });

      const notice = screen.getByTestId('guest-transfer-notice');
      expect(notice.closest('main')).not.toBeNull();
      expect(notice).toHaveAttribute('role', 'alert');
      expect(notice).toHaveTextContent('2 places you marked before signing up were saved');
      expect(notice).toHaveTextContent('1 place could not be saved');
      expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('guest-transfer-notice-dismiss'));

      expect(screen.queryByTestId('guest-transfer-notice')).not.toBeInTheDocument();
    });
  });

  describe('--site-header-height', () => {
    let offsetHeightSpy;
    let originalResizeObserver;
    let observers;

    beforeEach(() => {
      observers = [];
      offsetHeightSpy = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80);
      originalResizeObserver = window.ResizeObserver;
      window.ResizeObserver = class MockResizeObserver {
        constructor(callback) {
          this.callback = callback;
          this.observe = jest.fn();
          this.disconnect = jest.fn();
          observers.push(this);
        }
      };
    });

    afterEach(() => {
      offsetHeightSpy.mockRestore();
      if (originalResizeObserver === undefined) {
        delete window.ResizeObserver;
      } else {
        window.ResizeObserver = originalResizeObserver;
      }
      document.documentElement.style.removeProperty('--site-header-height');
    });

    it('publishes the header height, follows resizes, and removes it on unmount', () => {
      const { unmount } = render(<AuthGate />);
      const root = document.documentElement;

      expect(root.style.getPropertyValue('--site-header-height')).toBe('80px');
      expect(observers).toHaveLength(1);
      expect(observers[0].observe).toHaveBeenCalledWith(document.querySelector('header'));

      offsetHeightSpy.mockReturnValue(120);
      act(() => {
        observers[0].callback();
      });
      expect(root.style.getPropertyValue('--site-header-height')).toBe('120px');

      unmount();

      expect(observers[0].disconnect).toHaveBeenCalled();
      expect(root.style.getPropertyValue('--site-header-height')).toBe('');
    });
  });
});
