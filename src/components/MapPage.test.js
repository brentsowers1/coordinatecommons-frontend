// Smoke tests for MapPage.
//
// MapView pulls in the real Google Maps script loader / region loader /
// fetch, which is heavier than this component-composition test needs, so
// MapView is mocked here -- this test only verifies MapPage renders it per
// design.md's Component Tree (`MapPage --> MapView`). Login/logout
// navigation now lives in `TopNav` (rendered by `AuthGate`), not `MapPage`,
// so that behavior is covered by TopNav.test.js/AuthGate.test.js instead.
//
// `LoginPromptBanner` lives inside `MapView`. The mock MapView below renders
// the real banner only so the callback pass-through can be checked by
// clicking its links. When the banner shows, and where it sits in MapView,
// are covered by LoginPromptBanner.test.js and MapView.test.js.

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

jest.mock('./MapView', () => {
  const { LoginPromptBanner } = require('./LoginPromptBanner');
  return {
    MapView: ({ onRequestLogin, onRequestSignUp, publicUsername }) => (
      <div data-testid="mock-map-view" data-public-username={publicUsername}>
        <LoginPromptBanner
          onRequestLogin={onRequestLogin}
          onRequestSignUp={onRequestSignUp}
        />
      </div>
    ),
  };
});

import { MapPage } from './MapPage';
import { useSession } from '../state/sharedState';

// useSession is module-scoped shared state, so reset it between tests.
function setSession(session) {
  function Harness() {
    const [, setSessionValue] = useSession();
    React.useEffect(() => {
      setSessionValue(session);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  const { unmount } = render(<Harness />);
  unmount();
}

beforeEach(() => {
  setSession(null);
});

afterEach(() => {
  setSession(null);
});

describe('MapPage', () => {
  it('renders MapView', () => {
    render(<MapPage />);

    expect(screen.getByTestId('mock-map-view')).toBeInTheDocument();
  });

  it('forwards the public username that makes MapView read-only', () => {
    render(<MapPage publicUsername="alice" />);

    expect(screen.getByTestId('mock-map-view')).toHaveAttribute(
      'data-public-username',
      'alice'
    );
  });

  // Requirement 9.2: MapPage is a pure pass-through for the banner's two
  // navigation callbacks (AuthGate -> MapPage -> MapView -> banner).
  it('forwards onRequestLogin down to the banner\'s "Log in" link', () => {
    const onRequestLogin = jest.fn();

    render(<MapPage onRequestLogin={onRequestLogin} />);

    fireEvent.click(screen.getByTestId('login-prompt-login-link'));

    expect(onRequestLogin).toHaveBeenCalledTimes(1);
  });

  it('forwards onRequestSignUp down to the banner\'s "sign up for an account" link', () => {
    const onRequestSignUp = jest.fn();

    render(<MapPage onRequestSignUp={onRequestSignUp} />);

    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));

    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });
});
