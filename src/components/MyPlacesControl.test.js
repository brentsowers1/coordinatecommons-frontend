// Tests for MyPlacesControl: closed-state label, opening the dropdown,
// option labels, selection indication, selection, and dismissal.
//
// Closed-state label note: the closed-state control always renders the
// fixed label "My Places", regardless of the Selected_Place_Category
// (Requirement 13.4). Tests that need to observe a selection's effect do
// so by reopening the dropdown and checking `aria-checked` on the
// matching option, rather than by reading the closed-state label.
//
// Follows TopNav.test.js's convention of resetting shared state (which
// lives at module scope, persisting across tests in this file) via a
// small setter harness before each test.

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { MyPlacesControl, PLACE_CATEGORY_OPTIONS } from './MyPlacesControl';
import { useSelectedPlaceCategory, useSession } from '../state/sharedState';

function Setter({ selectedPlaceCategory }) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  React.useEffect(() => {
    setSelectedPlaceCategory(selectedPlaceCategory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function setUpSharedState({ selectedPlaceCategory = 'us-state' } = {}) {
  render(<Setter selectedPlaceCategory={selectedPlaceCategory} />);
}

describe('MyPlacesControl', () => {
  it('shows the fixed "My Places" label as the closed-state button text by default', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    const control = screen.getByTestId('my-places-control');
    expect(control).toHaveTextContent('My Places');
    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
  });

  // Regression test for the dropdown rendering its options
  // side-by-side instead of stacked: this control's dropdown `<ul>` is
  // nested inside TopNav's `<nav>`, and Pico.css's documented nav pattern
  // (picocss.com/docs/nav) applies `display: flex` to `nav ul` and
  // `display: inline-block` to `nav li` via unscoped descendant
  // selectors, which also match this dropdown despite it not being one of
  // TopNav's own top-level nav groups. jsdom doesn't compute real CSS
  // cascade/layout (so this can't assert the resulting layout is actually
  // vertical against Pico's stylesheet), but it can assert that the
  // dropdown's own inline `style` explicitly sets `display: block` on
  // both the `<ul>` and each `<li>` -- the override this component relies
  // on (inline styles win specificity over Pico's stylesheet rules) to
  // force one option per line instead of inheriting Pico's flex/inline
  // layout.
  it('sets an explicit block display on the dropdown list and each option to override Pico nav flex/inline-block layout', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    fireEvent.click(screen.getByTestId('my-places-control'));

    const dropdown = screen.getByTestId('my-places-dropdown');
    expect(dropdown.style.display).toBe('block');

    PLACE_CATEGORY_OPTIONS.forEach((option) => {
      const optionListItem = screen.getByTestId(`my-places-option-${option.placeCategory}`).closest('li');
      expect(optionListItem.style.display).toBe('block');
    });
  });

});

// Feature: state-visit-tracker, Requirements: 13.2
describe('MyPlacesControl dropdown option count and literal labels (Requirement 13.2)', () => {
  it('offers four options, including US Counties', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    fireEvent.click(screen.getByTestId('my-places-control'));

    // Hardcoded literal assertions (not derived from PLACE_CATEGORY_OPTIONS)
    // so a typo/regression in the constant itself would be caught, unlike
    // other tests, which derive their expectations from the constant.
    const options = screen.getAllByRole('menuitemradio');
    expect(options).toHaveLength(4);

    const labels = options.map((option) => option.textContent.replace(/^✓\s*/, ''));
    expect(labels).toEqual(['US States', 'US Counties', 'Canadian Provinces', 'Countries']);
  });
});

// Feature: state-visit-tracker, Requirements: 13.4
describe('MyPlacesControl closed-label and open-state indication for every option (Requirement 13.4)', () => {
  it.each(PLACE_CATEGORY_OPTIONS)(
    'always shows the fixed "My Places" closed-state label, regardless of selectedPlaceCategory ("$placeCategory")',
    ({ placeCategory }) => {
      setUpSharedState({ selectedPlaceCategory: placeCategory });
      render(<MyPlacesControl />);

      expect(screen.getByTestId('my-places-control')).toHaveTextContent('My Places');
    }
  );

  it.each(PLACE_CATEGORY_OPTIONS)(
    'indicates "$placeCategory" as checked (and the others as unchecked) while open, for every possible selection',
    ({ placeCategory }) => {
      setUpSharedState({ selectedPlaceCategory: placeCategory });
      render(<MyPlacesControl />);

      fireEvent.click(screen.getByTestId('my-places-control'));

      PLACE_CATEGORY_OPTIONS.forEach((option) => {
        expect(screen.getByTestId(`my-places-option-${option.placeCategory}`)).toHaveAttribute(
          'aria-checked',
          option.placeCategory === placeCategory ? 'true' : 'false'
        );
      });
    }
  );
});

// Feature: state-visit-tracker, Requirements: 13.6
describe('MyPlacesControl renders identically for authenticated and unauthenticated sessions (Requirement 13.6)', () => {
  // Render MyPlacesControl with a real, non-null session in shared state
  // and confirm the closed-label, dropdown-opening, and open-state
  // indication match the unauthenticated case exercised elsewhere here.
  function SessionSetter({ session }) {
    const [, setSession] = useSession();
    React.useEffect(() => {
      setSession(session);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  it('shows the correct closed-state label and dropdown options when an authenticated session is present', () => {
    setUpSharedState({ selectedPlaceCategory: 'canada-state' });
    render(
      <SessionSetter session={{ username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 }} />
    );
    render(<MyPlacesControl />);

    expect(screen.getByTestId('my-places-control')).toHaveTextContent('My Places');

    fireEvent.click(screen.getByTestId('my-places-control'));

    const options = screen.getAllByRole('menuitemradio');
    expect(options).toHaveLength(4);
    expect(screen.getByTestId('my-places-option-canada-state')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('my-places-option-us-state')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('my-places-option-country')).toHaveAttribute('aria-checked', 'false');
  });

});

// Selection (Requirement 13.5) and dismiss-without-selecting (Requirement
// 13.7) behavior. The parameterized test below covers every option,
// including re-selecting the already-active one; the click-outside/Escape
// tests cover dismissal leaving the selection unchanged.
describe('MyPlacesControl selection and dismiss behavior (Requirements 13.5, 13.7)', () => {
  it.each(PLACE_CATEGORY_OPTIONS)(
    'selecting "$placeCategory" always calls the setter with that value and requests navigation, even when already selected',
    ({ placeCategory }) => {
      // Exercise both "already selected" and "not already selected" starting
      // points for each option, per Requirement 13.5's "regardless of
      // whether it matches the value already in effect".
      [placeCategory, PLACE_CATEGORY_OPTIONS.find((o) => o.placeCategory !== placeCategory).placeCategory].forEach(
        (startingSelection) => {
          setUpSharedState({ selectedPlaceCategory: startingSelection });
          const onNavigateToMapPage = jest.fn();
          const { unmount } = render(<MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />);

          fireEvent.click(screen.getByTestId('my-places-control'));
          fireEvent.click(screen.getByTestId(`my-places-option-${placeCategory}`));

          // The closed-state label always stays "My Places"; the setter's
          // effect is observable by reopening the dropdown and checking
          // aria-checked on the just-selected option, regardless of the
          // starting selection.
          expect(screen.getByTestId('my-places-control')).toHaveTextContent('My Places');
          expect(onNavigateToMapPage).toHaveBeenCalledTimes(1);
          expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();

          fireEvent.click(screen.getByTestId('my-places-control'));
          expect(screen.getByTestId(`my-places-option-${placeCategory}`)).toHaveAttribute(
            'aria-checked',
            'true'
          );

          unmount();
        }
      );
    }
  );

  it('defaults onNavigateToMapPage to a no-op so selection works without the prop', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(() => fireEvent.click(screen.getByTestId('my-places-option-country'))).not.toThrow();
    expect(screen.getByTestId('my-places-control')).toHaveTextContent('My Places');

    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-option-country')).toHaveAttribute('aria-checked', 'true');
  });

  it('closes the dropdown without selecting when clicking outside it, leaving the selection unchanged', () => {
    setUpSharedState({ selectedPlaceCategory: 'us-state' });
    const onNavigateToMapPage = jest.fn();
    render(
      <div>
        <div data-testid="outside">outside</div>
        <MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />
      </div>
    );

    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('outside'));

    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
    expect(onNavigateToMapPage).not.toHaveBeenCalled();

    // Selection unchanged: reopening still shows "us-state" as checked.
    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-option-us-state')).toHaveAttribute('aria-checked', 'true');
  });

  it('closes the dropdown without selecting when pressing Escape, leaving the selection unchanged', () => {
    setUpSharedState({ selectedPlaceCategory: 'canada-state' });
    const onNavigateToMapPage = jest.fn();
    render(<MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />);

    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
    expect(onNavigateToMapPage).not.toHaveBeenCalled();

    // Selection unchanged: reopening still shows "canada-state" as checked.
    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-option-canada-state')).toHaveAttribute('aria-checked', 'true');
  });

  it('does not close or fire callbacks when clicking inside the control without hitting an option', () => {
    setUpSharedState({ selectedPlaceCategory: 'us-state' });
    const onNavigateToMapPage = jest.fn();
    render(<MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />);

    fireEvent.click(screen.getByTestId('my-places-control'));
    fireEvent.mouseDown(screen.getByTestId('my-places-dropdown'));

    expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();
    expect(onNavigateToMapPage).not.toHaveBeenCalled();
  });
});
