// Tests for PlaceEditorPage: the category-specific editor route. It sets the
// shared Selected_Place_Category from its `placeCategory` prop and renders the
// ordinary (editable) MapPage, forwarding the login and sign-up callbacks.
//
// MapPage and the shared category hook are mocked so only PlaceEditorPage's own
// behavior is exercised.

import { render, screen, fireEvent } from '@testing-library/react';

const mockSetSelectedPlaceCategory = jest.fn();
const mockMapPageProps = jest.fn();

jest.mock('../state/sharedState', () => ({
  useSelectedPlaceCategory: () => ['us-state', mockSetSelectedPlaceCategory],
}));

jest.mock('./MapPage', () => ({
  MapPage: (props) => {
    mockMapPageProps(props);
    return (
      <div data-testid="mock-map-page">
        <button type="button" onClick={props.onRequestLogin} data-testid="mock-map-page-login">
          Log in
        </button>
        <button type="button" onClick={props.onRequestSignUp} data-testid="mock-map-page-signup">
          Sign up
        </button>
      </div>
    );
  },
}));

import { PlaceEditorPage } from './PlaceEditorPage';

describe('PlaceEditorPage', () => {
  beforeEach(() => {
    mockSetSelectedPlaceCategory.mockClear();
    mockMapPageProps.mockClear();
  });

  it('renders the map page', () => {
    render(<PlaceEditorPage placeCategory="country" />);

    expect(screen.getByTestId('mock-map-page')).toBeInTheDocument();
  });

  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'selects the %s category from the route',
    (placeCategory) => {
      render(<PlaceEditorPage placeCategory={placeCategory} />);

      expect(mockSetSelectedPlaceCategory).toHaveBeenCalledTimes(1);
      expect(mockSetSelectedPlaceCategory).toHaveBeenCalledWith(placeCategory);
    }
  );

  it('selects the new category when the route changes, and not again when it does not', () => {
    const { rerender } = render(<PlaceEditorPage placeCategory="country" />);

    rerender(<PlaceEditorPage placeCategory="country" />);
    expect(mockSetSelectedPlaceCategory).toHaveBeenCalledTimes(1);

    rerender(<PlaceEditorPage placeCategory="canada-state" />);
    expect(mockSetSelectedPlaceCategory).toHaveBeenCalledTimes(2);
    expect(mockSetSelectedPlaceCategory).toHaveBeenLastCalledWith('canada-state');
  });

  it('forwards the login and sign-up callbacks to the map page', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();
    render(
      <PlaceEditorPage
        placeCategory="us-state"
        onRequestLogin={onRequestLogin}
        onRequestSignUp={onRequestSignUp}
      />
    );

    fireEvent.click(screen.getByTestId('mock-map-page-login'));
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mock-map-page-signup'));
    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });

  it('keeps the map editable by not passing a public username', () => {
    render(<PlaceEditorPage placeCategory="us-state" />);

    expect(mockMapPageProps).toHaveBeenCalled();
    mockMapPageProps.mock.calls.forEach(([props]) => {
      expect(props.publicUsername).toBeUndefined();
    });
  });
});
