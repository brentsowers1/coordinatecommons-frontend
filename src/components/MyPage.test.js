import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';

// What the shared store (the signed-out visitor's local marks) holds. Mutable
// so a test can change it, but reset before each test.
let mockSession = null;
let mockSharedVisitedPlaceIds = {};

jest.mock('../state/sharedState', () => ({
  useSession: () => [mockSession],
  useSignOutReason: () => [null],
  useVisitedPlaceIdsByCategory: () => [mockSharedVisitedPlaceIds],
}));

jest.mock('../data/placeBoundaries', () => ({
  usePlaceBoundariesLoader: jest.fn(),
}));

jest.mock('../state/useVisitedPlacesLoader', () => ({
  useVisitedPlacesLoader: jest.fn(),
}));

import { MyPage } from './MyPage';
import { usePlaceBoundariesLoader } from '../data/placeBoundaries';
import { useVisitedPlacesLoader } from '../state/useVisitedPlacesLoader';

const SESSION = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

// The places each category can display (counties are counted against a static
// catalog total instead, so they have no boundary list).
const BOUNDARY_PLACE_IDS = {
  'us-state': ['CA', 'NV', 'NY'],
  'canada-state': ['ON', 'BC'],
  country: ['FR', 'DE', 'JP', 'US'],
};

// A signed-out visitor's marks, as held in the shared store.
const GUEST_VISITED_PLACE_IDS = {
  ...emptyVisitedPlaceIds(),
  'us-state': { NY: true },
  'us-county': { '06075': true },
  country: { JP: true },
};

// The signed-in user's records, as returned by the visited-places loader. They
// differ from the guest marks in every category, so a test can tell which
// source a number came from. 'XX' is not a displayed country.
const SERVER_VISITED_PLACE_IDS = {
  ...emptyVisitedPlaceIds(),
  'us-state': { CA: true, NV: true },
  'us-county': { '06075': true, '06001': true, '48201': true },
  'canada-state': { ON: true },
  country: { FR: true, DE: true, XX: true },
};

// Per-test status overrides for the two loaders, by place category.
let boundaryStatuses;
let visitedStatuses;

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function getRowCells(placeCategory) {
  return within(screen.getByTestId(`my-page-row-${placeCategory}`)).getAllByRole('cell');
}

// Cells are: visited, total, percent visited, actions.
function expectRow(placeCategory, { visited, total, percent }) {
  const cells = getRowCells(placeCategory);
  expect(cells[0].textContent).toBe(visited);
  expect(cells[1].textContent).toBe(total);
  expect(cells[2].textContent).toBe(percent);
}

beforeEach(() => {
  mockSession = null;
  mockSharedVisitedPlaceIds = GUEST_VISITED_PLACE_IDS;
  boundaryStatuses = {};
  visitedStatuses = {};

  usePlaceBoundariesLoader.mockReset();
  usePlaceBoundariesLoader.mockImplementation((placeCategory) => ({
    status: boundaryStatuses[placeCategory] || 'ready',
    placeBoundaries: (BOUNDARY_PLACE_IDS[placeCategory] || []).map((placeId) => ({
      placeId,
      name: placeId,
      polygons: [],
    })),
  }));

  useVisitedPlacesLoader.mockReset();
  // Like the real loader, a guest gets an empty private result and a signed-in
  // user gets their own records.
  useVisitedPlacesLoader.mockImplementation((session, placeCategory) => ({
    status: visitedStatuses[placeCategory] || 'ready',
    visitedPlaceIds: session ? SERVER_VISITED_PLACE_IDS[placeCategory] : {},
    retry: jest.fn(),
  }));
});

afterEach(() => {
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
  } else {
    delete navigator.clipboard;
  }
});

function mockClipboard(writeText) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
}

describe('MyPage for a signed-out visitor', () => {
  it('shows a prompt to log in or sign up to save, and wires its links', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();
    render(<MyPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />);

    expect(screen.getByTestId('login-prompt-banner')).toHaveTextContent(
      'to save your visited states, counties, provinces, and countries'
    );
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });

  it('counts the marks in the shared store, not the loader\'s private empty result', () => {
    render(<MyPage />);

    expectRow('us-state', { visited: '1', total: '3', percent: '33.3%' });
    expectRow('us-county', { visited: '1', total: '3144', percent: '<0.1%' });
    expectRow('canada-state', { visited: '0', total: '2', percent: '0.0%' });
    expectRow('country', { visited: '1', total: '4', percent: '25.0%' });
  });

  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'shows a greyed-out, non-clickable Share Link for the %s row',
    (placeCategory) => {
      render(<MyPage />);

      const shareLink = screen.getByTestId(`my-page-share-${placeCategory}`);
      expect(shareLink).toHaveTextContent('Share Link');
      expect(shareLink).toHaveAttribute('aria-disabled', 'true');
      expect(shareLink).not.toHaveAttribute('href');
      expect(shareLink).toHaveClass('disabled-share-link');
      expect(screen.queryByTestId(`my-page-view-${placeCategory}`)).not.toBeInTheDocument();
    }
  );

  it('explains on hover and focus that logging in is required to share, and hides it afterwards', () => {
    render(<MyPage />);
    const shareLink = screen.getByTestId('my-page-share-country');
    const messageTestId = 'my-page-share-disabled-message-country';

    expect(screen.queryByTestId(messageTestId)).not.toBeInTheDocument();

    fireEvent.mouseEnter(shareLink.parentElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'You must log in or create an account to share.'
    );
    expect(shareLink).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);

    fireEvent.mouseLeave(shareLink.parentElement);
    expect(screen.queryByTestId(messageTestId)).not.toBeInTheDocument();

    fireEvent.focus(shareLink);
    expect(screen.getByTestId(messageTestId)).toBeInTheDocument();
    fireEvent.keyDown(shareLink, { key: 'Escape' });
    expect(screen.queryByTestId(messageTestId)).not.toBeInTheDocument();
  });

  it('does not copy anything when the disabled Share Link is clicked', () => {
    const writeText = jest.fn();
    mockClipboard(writeText);
    render(<MyPage />);

    fireEvent.click(screen.getByTestId('my-page-share-us-state'));

    expect(writeText).not.toHaveBeenCalled();
  });

  it('breaks the guest\'s county marks down by state', () => {
    render(<MyPage />);

    const california = screen.getByTestId('my-page-county-state-row-CA');
    expect(within(california).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '1',
      '58',
      '1.7%',
    ]);
    const texas = screen.getByTestId('my-page-county-state-row-TX');
    expect(within(texas).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '0',
      '254',
      '0.0%',
    ]);
  });
});

describe('MyPage for a signed-in user', () => {
  beforeEach(() => {
    mockSession = SESSION;
  });

  it('counts the loader\'s records for the session, not the marks left in the shared store', () => {
    render(<MyPage />);

    // 'XX' is returned for countries but is not a displayed country, so it is
    // not counted. Counties are counted without a boundary list.
    expectRow('us-state', { visited: '2', total: '3', percent: '66.7%' });
    expectRow('us-county', { visited: '3', total: '3144', percent: '0.1%' });
    expectRow('canada-state', { visited: '1', total: '2', percent: '50.0%' });
    expectRow('country', { visited: '2', total: '4', percent: '50.0%' });
    expect(useVisitedPlacesLoader).toHaveBeenCalledWith(SESSION, 'us-county');
  });

  it('does not show the signed-out prompt to a signed-in user', () => {
    render(<MyPage />);

    expect(screen.queryByTestId('login-prompt-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'shows separate View and Share Link controls for the %s row',
    (placeCategory) => {
      render(<MyPage />);

      const expectedPath = `/places/alice/${placeCategory}`;
      const viewLink = screen.getByTestId(`my-page-view-${placeCategory}`);
      const shareLink = screen.getByTestId(`my-page-share-${placeCategory}`);

      expect(viewLink).toHaveTextContent('View');
      expect(viewLink).toHaveAttribute('href', expectedPath);
      expect(shareLink).toHaveTextContent('Share Link');
      expect(shareLink).toHaveAttribute('href', expectedPath);
    }
  );

  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'copies the public %s URL and confirms the copy',
    async (placeCategory) => {
      const writeText = jest.fn().mockResolvedValue(undefined);
      mockClipboard(writeText);
      render(<MyPage />);

      const shareLink = screen.getByTestId(`my-page-share-${placeCategory}`);
      expect(fireEvent.click(shareLink)).toBe(false);

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          `${window.location.origin}/places/alice/${placeCategory}`
        )
      );

      const confirmation = await screen.findByTestId(
        `my-page-share-copied-${placeCategory}`
      );
      expect(confirmation).toHaveTextContent('✓ Copied to clipboard');
      expect(confirmation).toHaveStyle('color: rgb(0, 128, 0)');
    }
  );

  it('keeps the Share Link label and shows no confirmation when the clipboard write fails', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    mockClipboard(writeText);
    render(<MyPage />);

    const shareLink = screen.getByTestId('my-page-share-country');
    expect(fireEvent.click(shareLink)).toBe(false);

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    // Let the rejected promise settle before asserting nothing changed.
    await waitFor(() => expect(shareLink).toHaveTextContent('Share Link'));
    expect(screen.queryByTestId('my-page-share-copied-country')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the Share Link label when the browser has no clipboard API', async () => {
    delete navigator.clipboard;
    render(<MyPage />);

    const shareLink = screen.getByTestId('my-page-share-us-state');
    expect(fireEvent.click(shareLink)).toBe(false);

    expect(shareLink).toHaveTextContent('Share Link');
    expect(screen.queryByTestId('my-page-share-copied-us-state')).not.toBeInTheDocument();
  });

  it('uses the county catalog total without loading county geometry', () => {
    render(<MyPage />);

    expect(usePlaceBoundariesLoader).not.toHaveBeenCalledWith('us-county');
    ['us-state', 'canada-state', 'country'].forEach((placeCategory) => {
      expect(usePlaceBoundariesLoader).toHaveBeenCalledWith(placeCategory);
    });
    expect(getRowCells('us-county')[1].textContent).toBe('3144');
  });

  it.each([
    ['us-state', '66.7%'],
    ['canada-state', '50.0%'],
    ['country', '50.0%'],
    ['us-county', '0.1%'],
  ])('shows a percent visited for the %s row', (placeCategory, expected) => {
    render(<MyPage />);

    expect(screen.getByTestId(`my-page-percent-visited-${placeCategory}`).textContent).toBe(
      expected
    );
  });

  it('breaks county totals down by state', () => {
    render(<MyPage />);

    const california = screen.getByTestId('my-page-county-state-row-CA');
    expect(within(california).getByRole('rowheader').textContent).toBe('California');
    expect(within(california).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '2',
      '58',
      '3.4%',
    ]);

    const texas = screen.getByTestId('my-page-county-state-row-TX');
    expect(within(texas).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '1',
      '254',
      '0.4%',
    ]);
    expect(screen.queryByTestId('my-page-county-state-row-total')).not.toBeInTheDocument();
  });
});

describe('MyPage Edit links', () => {
  it.each(['us-state', 'us-county', 'canada-state', 'country'])(
    'opens the %s editor without following the link',
    (placeCategory) => {
      const onNavigateToEditor = jest.fn();
      render(<MyPage onNavigateToEditor={onNavigateToEditor} />);

      const editLink = screen.getByTestId(`my-page-edit-${placeCategory}`);
      expect(editLink).toHaveAttribute('href', `/places/my/${placeCategory}`);
      expect(fireEvent.click(editLink)).toBe(false);

      expect(onNavigateToEditor).toHaveBeenCalledTimes(1);
      expect(onNavigateToEditor).toHaveBeenCalledWith(placeCategory);
    }
  );

  it('does not throw when no editor callback is provided', () => {
    render(<MyPage />);

    expect(() => fireEvent.click(screen.getByTestId('my-page-edit-us-state'))).not.toThrow();
  });
});

describe('MyPage loading and error states', () => {
  beforeEach(() => {
    mockSession = SESSION;
  });

  it('shows placeholders for a category whose boundaries are still loading, leaving the others alone', () => {
    boundaryStatuses = { 'canada-state': 'loading' };
    render(<MyPage />);

    expectRow('canada-state', { visited: '—', total: '—', percent: '—' });
    expectRow('us-state', { visited: '2', total: '3', percent: '66.7%' });
    expectRow('country', { visited: '2', total: '4', percent: '50.0%' });
  });

  it('shows placeholders for a category whose visited places are still loading', () => {
    visitedStatuses = { 'us-state': 'loading' };
    render(<MyPage />);

    expectRow('us-state', { visited: '—', total: '—', percent: '—' });
    expectRow('country', { visited: '2', total: '4', percent: '50.0%' });
  });

  it('shows Unavailable when a category\'s boundaries fail to load', () => {
    boundaryStatuses = { country: 'error' };
    render(<MyPage />);

    expectRow('country', { visited: 'Unavailable', total: '—', percent: '—' });
    expectRow('us-state', { visited: '2', total: '3', percent: '66.7%' });
  });

  it('shows Unavailable when a category\'s visited places fail to load', () => {
    visitedStatuses = { 'us-state': 'error' };
    render(<MyPage />);

    expectRow('us-state', { visited: 'Unavailable', total: '—', percent: '—' });
    expectRow('canada-state', { visited: '1', total: '2', percent: '50.0%' });
  });

  it('shows a loading message instead of the county breakdown while counties load', () => {
    visitedStatuses = { 'us-county': 'loading' };
    render(<MyPage />);

    expect(screen.getByTestId('my-page-county-states-loading')).toHaveTextContent(
      'Loading counties by state'
    );
    expect(screen.queryByTestId('my-page-county-states')).not.toBeInTheDocument();
    expectRow('us-county', { visited: '—', total: '—', percent: '—' });
  });

  it('shows an alert instead of the county breakdown when counties fail to load', () => {
    visitedStatuses = { 'us-county': 'error' };
    render(<MyPage />);

    expect(screen.getByTestId('my-page-county-states-error')).toHaveTextContent(
      'Counties by state are unavailable.'
    );
    expect(screen.getByRole('alert')).toBe(screen.getByTestId('my-page-county-states-error'));
    expect(screen.queryByTestId('my-page-county-states')).not.toBeInTheDocument();
    expectRow('us-county', { visited: 'Unavailable', total: '—', percent: '—' });
  });
});
