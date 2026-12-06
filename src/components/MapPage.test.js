// Tests for MapPage.
//
// MapPage has no logic of its own: it renders MapView and passes its three
// props (`onRequestLogin`, `onRequestSignUp`, `publicUsername`) straight
// through. MapView pulls in the real Google Maps script loader / region loader
// / fetch, which is heavier than this component-composition test needs, so
// it is mocked here with a stand-in that exposes what it received.
//
// The login-prompt banner (shown to guests, hidden for a session) is rendered
// inside MapView, not MapPage, and is covered by LoginPromptBanner.test.js
// (its gating) and MapView.test.js (its placement). Login/logout navigation
// lives in `TopNav` (rendered by `AuthGate`) and is covered by
// TopNav.test.js/AuthGate.test.js.

import { render, screen, fireEvent } from '@testing-library/react';

jest.mock('./MapView', () => ({
  MapView: ({ onRequestLogin, onRequestSignUp, publicUsername }) => (
    <div data-testid="mock-map-view" data-public-username={publicUsername}>
      <button type="button" onClick={onRequestLogin} data-testid="mock-map-view-login">
        Log in
      </button>
      <button type="button" onClick={onRequestSignUp} data-testid="mock-map-view-signup">
        Sign up
      </button>
    </div>
  ),
}));

import { MapPage } from './MapPage';

describe('MapPage', () => {
  it('renders MapView', () => {
    render(<MapPage />);

    expect(screen.getByTestId('mock-map-view')).toBeInTheDocument();
  });

  it('passes no public username to MapView by default, so the map stays editable', () => {
    render(<MapPage />);

    expect(screen.getByTestId('mock-map-view')).not.toHaveAttribute('data-public-username');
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
  it('forwards onRequestLogin to MapView', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();

    render(<MapPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />);

    fireEvent.click(screen.getByTestId('mock-map-view-login'));

    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).not.toHaveBeenCalled();
  });

  it('forwards onRequestSignUp to MapView', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();

    render(<MapPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />);

    fireEvent.click(screen.getByTestId('mock-map-view-signup'));

    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
    expect(onRequestLogin).not.toHaveBeenCalled();
  });
});
