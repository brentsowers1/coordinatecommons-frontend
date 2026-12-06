// Tests for MyPlacesControl: the closed-state label, opening and dismissing
// the dropdown, indicating the current selection, and selecting an option.
//
// Closed-state label note: the closed-state control always renders the
// fixed label "My Places", regardless of the Selected_Place_Category
// (Requirement 13.4). Tests that need to observe a selection's effect do
// so by reopening the dropdown and checking `aria-checked` on the
// matching option, rather than by reading the closed-state label.
//
// Shared state (which lives at module scope, persisting across tests in
// this file) is reset to its defaults before and after every test.

import React from 'react';
import fc from 'fast-check';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { MyPlacesControl, PLACE_CATEGORY_OPTIONS } from './MyPlacesControl';
import { useSelectedPlaceCategory, useSession } from '../state/sharedState';

function Setter({ selectedPlaceCategory, session = null }) {
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const [, setSession] = useSession();
  React.useEffect(() => {
    setSelectedPlaceCategory(selectedPlaceCategory);
    setSession(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function setUpSharedState({ selectedPlaceCategory = 'us-state', session = null } = {}) {
  render(<Setter selectedPlaceCategory={selectedPlaceCategory} session={session} />);
}

// Puts the module-scoped shared state back to its defaults; the harness is
// unmounted straight away so it does not linger in the tree.
function resetSharedState() {
  const { unmount } = render(<Setter selectedPlaceCategory="us-state" session={null} />);
  unmount();
}

beforeEach(() => {
  resetSharedState();
});

afterEach(() => {
  jest.restoreAllMocks();
  resetSharedState();
});

describe('MyPlacesControl', () => {
  it('shows the fixed "My Places" label as the closed-state button text by default', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    const control = screen.getByTestId('my-places-control');
    expect(control).toHaveTextContent('My Places');
    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
  });

  it('opens the dropdown when clicked and closes it again when the control is clicked a second time', () => {
    setUpSharedState();
    render(<MyPlacesControl />);
    const control = screen.getByTestId('my-places-control');

    fireEvent.click(control);
    expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();

    fireEvent.click(control);
    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
  });

  it('reflects the open state in aria-expanded', () => {
    setUpSharedState();
    render(<MyPlacesControl />);
    const control = screen.getByTestId('my-places-control');
    expect(control).toHaveAttribute('aria-haspopup', 'true');
    expect(control).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(control);
    expect(control).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(control);
    expect(control).toHaveAttribute('aria-expanded', 'false');
  });

  it('prevents the default navigation of the "#" links for the control and for each option', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    // fireEvent returns false when a handler called preventDefault().
    expect(fireEvent.click(screen.getByTestId('my-places-control'))).toBe(false);
    PLACE_CATEGORY_OPTIONS.forEach((option) => {
      expect(fireEvent.click(screen.getByTestId(`my-places-option-${option.placeCategory}`))).toBe(false);
      // Selecting closes the dropdown, so reopen it for the next option.
      fireEvent.click(screen.getByTestId('my-places-control'));
    });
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

// Each describe block below is labeled with the specific Requirement(s) it
// targets.

// Feature: state-visit-tracker, Requirements: 13.2
describe('MyPlacesControl dropdown option count and literal labels (Requirement 13.2)', () => {
  it('offers four options, including US Counties', () => {
    setUpSharedState();
    render(<MyPlacesControl />);

    fireEvent.click(screen.getByTestId('my-places-control'));

    // Hardcoded literal assertions (not derived from PLACE_CATEGORY_OPTIONS)
    // so a typo/regression in the constant itself would be caught.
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

  // Covers every option, including the default ("us-state") and "us-county":
  // exactly the selected one is checked and all the others are unchecked.
  it.each(PLACE_CATEGORY_OPTIONS)(
    'indicates "$placeCategory" as checked (and every other option as unchecked) while open, for every possible selection',
    ({ placeCategory }) => {
      setUpSharedState({ selectedPlaceCategory: placeCategory });
      render(<MyPlacesControl />);

      fireEvent.click(screen.getByTestId('my-places-control'));

      expect(screen.getAllByRole('menuitemradio')).toHaveLength(PLACE_CATEGORY_OPTIONS.length);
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
  // Renders MyPlacesControl with a real, non-null session in shared state
  // and confirms the closed label, dropdown options, open-state indication
  // and selection all behave as they do for a signed-out visitor.
  it('shows the closed-state label, options and selection, and supports selecting an option, when an authenticated session is present', () => {
    setUpSharedState({
      selectedPlaceCategory: 'canada-state',
      session: { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 },
    });
    const onNavigateToMapPage = jest.fn();
    render(<MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />);

    expect(screen.getByTestId('my-places-control')).toHaveTextContent('My Places');

    fireEvent.click(screen.getByTestId('my-places-control'));

    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
    expect(screen.getByTestId('my-places-option-canada-state')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('my-places-option-us-state')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('my-places-option-us-county')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('my-places-option-country')).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByTestId('my-places-option-country'));

    expect(onNavigateToMapPage).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('my-places-control'));
    expect(screen.getByTestId('my-places-option-country')).toHaveAttribute('aria-checked', 'true');
  });
});

// Selection (Requirement 13.5) and dismiss-without-selecting (Requirement
// 13.7) behavior. The it.each below covers every option, including
// re-selecting the already-active one; the click-outside/Escape tests cover
// the dismiss half. Property 26 further down checks arbitrary interleavings.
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

  it.each(['Enter', 'Tab', 'ArrowDown', 'a', 'Backspace'])(
    'keeps the dropdown open when the "%s" key is pressed',
    (key) => {
      setUpSharedState();
      render(<MyPlacesControl />);

      fireEvent.click(screen.getByTestId('my-places-control'));
      fireEvent.keyDown(document, { key });

      expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();
    }
  );
});

describe('MyPlacesControl document listeners', () => {
  function documentCalls(spy, eventName) {
    return spy.mock.calls.filter(([type]) => type === eventName);
  }

  it('registers the mousedown and keydown listeners only while the dropdown is open and removes the same handlers when it closes', () => {
    setUpSharedState();
    const addSpy = jest.spyOn(document, 'addEventListener');
    const removeSpy = jest.spyOn(document, 'removeEventListener');
    render(<MyPlacesControl />);

    expect(documentCalls(addSpy, 'mousedown')).toHaveLength(0);
    expect(documentCalls(addSpy, 'keydown')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('my-places-control'));

    expect(documentCalls(addSpy, 'mousedown')).toHaveLength(1);
    expect(documentCalls(addSpy, 'keydown')).toHaveLength(1);
    const [, mouseDownHandler] = documentCalls(addSpy, 'mousedown')[0];
    const [, keyDownHandler] = documentCalls(addSpy, 'keydown')[0];
    expect(documentCalls(removeSpy, 'mousedown')).toHaveLength(0);
    expect(documentCalls(removeSpy, 'keydown')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('my-places-control'));

    expect(removeSpy).toHaveBeenCalledWith('mousedown', mouseDownHandler);
    expect(removeSpy).toHaveBeenCalledWith('keydown', keyDownHandler);
  });

  it('removes both listeners when unmounted while open', () => {
    setUpSharedState();
    const addSpy = jest.spyOn(document, 'addEventListener');
    const removeSpy = jest.spyOn(document, 'removeEventListener');
    const { unmount } = render(<MyPlacesControl />);

    fireEvent.click(screen.getByTestId('my-places-control'));
    const [, mouseDownHandler] = documentCalls(addSpy, 'mousedown')[0];
    const [, keyDownHandler] = documentCalls(addSpy, 'keydown')[0];

    unmount();

    expect(removeSpy).toHaveBeenCalledWith('mousedown', mouseDownHandler);
    expect(removeSpy).toHaveBeenCalledWith('keydown', keyDownHandler);
  });
});

// The dedicated fast-check property test for Property 26, covering the full
// claim over arbitrary interleavings of selections and dismissals --
// stronger than the fixed-scenario unit tests above, which only exercise a
// handful of hand-picked sequences.
describe('MyPlacesControl - Property 26', () => {
  // Each action either selects one of the options, or dismisses the
  // open dropdown via click-outside or Escape. The dropdown is (re)opened
  // before every action if it isn't already open, since dismissing
  // requires it to be open first.
  const actionArbitrary = fc.oneof(
    ...PLACE_CATEGORY_OPTIONS.map((option) =>
      fc.constant({ type: 'select', placeCategory: option.placeCategory })
    ),
    fc.constant({ type: 'dismiss-outside' }),
    fc.constant({ type: 'dismiss-escape' })
  );

  // Feature: state-visit-tracker, Property 26: Selecting a My_Places_Control option always sets the Selected_Place_Category to a defined value, and dismissing never changes it
  it('after every action, the selection equals the just-selected option, or is unchanged from before a dismissal', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PLACE_CATEGORY_OPTIONS.map((o) => o.placeCategory)),
        fc.array(actionArbitrary, { minLength: 0, maxLength: 8 }),
        (initialPlaceCategory, actions) => {
          setUpSharedState({ selectedPlaceCategory: initialPlaceCategory });
          const onNavigateToMapPage = jest.fn();
          render(
            <div>
              <div data-testid="outside">outside</div>
              <MyPlacesControl onNavigateToMapPage={onNavigateToMapPage} />
            </div>
          );

          // Tracks the expected Selected_Place_Category as the sequence is
          // driven, starting from the generated initial value. The
          // closed-state label is now fixed ("My Places") regardless of
          // selection, so the property is instead verified by checking
          // which option is marked aria-checked="true" once the dropdown
          // is (re)opened.
          let expectedPlaceCategory = initialPlaceCategory;

          function expectCheckedOptionToBe(placeCategory) {
            PLACE_CATEGORY_OPTIONS.forEach((option) => {
              expect(screen.getByTestId(`my-places-option-${option.placeCategory}`)).toHaveAttribute(
                'aria-checked',
                option.placeCategory === placeCategory ? 'true' : 'false'
              );
            });
          }

          // Sanity check: opening the dropdown before any action runs
          // shows expectedPlaceCategory as checked.
          fireEvent.click(screen.getByTestId('my-places-control'));
          expectCheckedOptionToBe(expectedPlaceCategory);
          fireEvent.click(screen.getByTestId('my-places-control'));
          expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();

          actions.forEach((action) => {
            // Open the dropdown if it isn't already (idempotent: clicking
            // the toggle while closed opens it; every action below leaves
            // it closed afterwards, so it is always closed here).
            fireEvent.click(screen.getByTestId('my-places-control'));
            expect(screen.getByTestId('my-places-dropdown')).toBeInTheDocument();

            if (action.type === 'select') {
              fireEvent.click(screen.getByTestId(`my-places-option-${action.placeCategory}`));
              // Selecting always sets a defined value: exactly the option
              // clicked, regardless of what it was before.
              expectedPlaceCategory = action.placeCategory;
            } else if (action.type === 'dismiss-outside') {
              fireEvent.mouseDown(screen.getByTestId('outside'));
              // Dismissing never changes the selection: expectedPlaceCategory
              // is intentionally left untouched.
            } else if (action.type === 'dismiss-escape') {
              fireEvent.keyDown(document, { key: 'Escape' });
              // Same as above: no change expected.
            }

            // The dropdown is always closed again after any of the three
            // action kinds.
            expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();

            // Reopen to verify the tracked expectation -- this is the
            // property's core assertion, checked after every single
            // action in the sequence.
            fireEvent.click(screen.getByTestId('my-places-control'));
            expectCheckedOptionToBe(expectedPlaceCategory);
            fireEvent.click(screen.getByTestId('my-places-control'));
            expect(screen.queryByTestId('my-places-dropdown')).not.toBeInTheDocument();
          });
        }
      ).afterEach(() => {
        // fast-check runs many iterations inside this one test, so each
        // iteration's tree is unmounted here, even when an iteration fails.
        cleanup();
      }),
      { numRuns: 100 }
    );
  });
});
