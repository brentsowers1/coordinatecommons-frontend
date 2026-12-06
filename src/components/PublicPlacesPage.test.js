import { render, screen, fireEvent } from '@testing-library/react';

const mockSetSelectedPlaceCategory = jest.fn();

jest.mock('../state/sharedState', () => ({
  useSelectedPlaceCategory: () => ['us-state', mockSetSelectedPlaceCategory],
}));

jest.mock('./MapPage', () => ({
  MapPage: ({ publicUsername }) => (
    <div data-testid="mock-public-map-page">{publicUsername}</div>
  ),
}));

import { PublicPlacesPage } from './PublicPlacesPage';

describe('PublicPlacesPage', () => {
  beforeEach(() => {
    mockSetSelectedPlaceCategory.mockClear();
  });

  it('selects the URL category and names the public owner and place type in the heading', () => {
    render(<PublicPlacesPage username="alice" placeCategory="canada-state" />);

    expect(mockSetSelectedPlaceCategory).toHaveBeenCalledWith('canada-state');
    expect(
      screen.getByRole('heading', { name: "alice's visited Canadian Provinces" })
    ).toBeInTheDocument();
    expect(screen.getByTestId('mock-public-map-page')).toHaveTextContent('alice');
  });

  it.each([
    ['us-state', 'US States'],
    ['us-county', 'US Counties'],
    ['canada-state', 'Canadian Provinces'],
    ['country', 'Countries'],
  ])('names the %s place type in the heading and selects that category', (placeCategory, label) => {
    render(<PublicPlacesPage username="bob" placeCategory={placeCategory} />);

    expect(mockSetSelectedPlaceCategory).toHaveBeenCalledWith(placeCategory);
    expect(
      screen.getByRole('heading', { level: 1, name: `bob's visited ${label}` })
    ).toBeInTheDocument();
  });

  it('shows guest login and sign-up links that navigate to their respective pages', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();
    render(
      <PublicPlacesPage
        username="alice"
        placeCategory="us-state"
        showSignUpPrompt
        onRequestLogin={onRequestLogin}
        onRequestSignUp={onRequestSignUp}
      />
    );

    const loginLink = screen.getByTestId('public-places-login-link');
    const signUpLink = screen.getByTestId('public-places-signup-link');
    expect(loginLink).toHaveAttribute('href', '/login');
    expect(loginLink).toHaveTextContent('Log in');
    expect(signUpLink).toHaveAttribute('href', '/signup');
    expect(signUpLink).toHaveTextContent('sign up for your own account');

    // fireEvent returns false when preventDefault() was called, so the browser
    // does not follow the href (the app navigates itself).
    expect(fireEvent.click(loginLink)).toBe(false);
    expect(fireEvent.click(signUpLink)).toBe(false);
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });

  it('hides the login and sign-up prompt by default', () => {
    render(<PublicPlacesPage username="alice" placeCategory="country" />);

    expect(screen.queryByTestId('public-places-login-link')).not.toBeInTheDocument();
    expect(screen.queryByTestId('public-places-signup-link')).not.toBeInTheDocument();
  });
});
