import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

let mockSession = null;

// The shared visited store. 'CA' is an old-style state ID that is not in the
// catalog, so it is not counted.
jest.mock('../state/sharedState', () => ({
  useSession: () => [mockSession],
  useSignOutReason: () => [null],
  useVisitedPlaceIdsByCategory: () => [
    {
      'us-state': { '06': true, CA: true },
      'us-county': { '06075': true },
      country: {},
    },
  ],
}));

const mockLoaderStatus = jest.fn(() => 'ready');
jest.mock('../state/visitedPlaces', () => ({
  useVisitedPlacesLoaders: (placeCategories) => ({
    statusByCategory: Object.fromEntries(
      placeCategories.map((placeCategory) => [placeCategory, mockLoaderStatus(placeCategory)])
    ),
    retry: jest.fn(),
  }),
}));

import { MyPage } from './MyPage';

const originalFetch = global.fetch;

beforeEach(() => {
  mockLoaderStatus.mockImplementation(() => 'ready');
  global.fetch = jest.fn();
});

afterEach(() => {
  delete navigator.clipboard;
  global.fetch = originalFetch;
});

describe('MyPage for a signed-out visitor', () => {
  beforeEach(() => {
    mockSession = null;
  });

  it('shows a prompt to log in or sign up to save, and wires its links', () => {
    const onRequestLogin = jest.fn();
    const onRequestSignUp = jest.fn();
    render(<MyPage onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />);

    expect(screen.getByTestId('login-prompt-banner')).toHaveTextContent(
      'to save your visited states, counties, and countries'
    );
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });

  it.each(['us-state', 'us-county', 'country'])(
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
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<MyPage />);

    fireEvent.click(screen.getByTestId('my-page-share-us-state'));

    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('MyPage for a signed-in user', () => {
  beforeEach(() => {
    mockSession = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };
  });

  it('does not show the signed-out prompt', () => {
    render(<MyPage />);

    expect(screen.queryByTestId('login-prompt-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it.each(['us-state', 'us-county', 'country'])(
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

  it.each(['us-state', 'us-county', 'country'])(
    'copies the public %s URL and confirms the copy',
    async (placeCategory) => {
      const writeText = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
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
});

describe('MyPage counts', () => {
  beforeEach(() => {
    mockSession = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };
  });

  it.each([
    ['us-state', '2', '51', '3.9%'],
    ['us-county', '1', '3144', '<0.1%'],
    ['country', '0', '245', '0.0%'],
  ])(
    'shows visited, catalog total and percent for the %s row without fetching boundaries',
    (placeCategory, visited, total, percent) => {
      render(<MyPage />);

      const cells = within(screen.getByTestId(`my-page-row-${placeCategory}`))
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
      expect(cells.slice(0, 3)).toEqual([visited, total, percent]);
      expect(mockLoaderStatus).toHaveBeenCalledWith(placeCategory);
      expect(global.fetch).not.toHaveBeenCalled();
    }
  );

  it('shows a dash while a category loads and "Unavailable" when it fails', () => {
    mockLoaderStatus.mockImplementation((placeCategory) =>
      placeCategory === 'country' ? 'error' : 'loading'
    );

    render(<MyPage />);

    expect(screen.getByTestId('my-page-visited-count-us-state')).toHaveTextContent(/^—$/);
    expect(screen.getByTestId('my-page-percent-visited-us-state')).toHaveTextContent(/^—$/);
    expect(screen.getByTestId('my-page-visited-count-country')).toHaveTextContent(/^Unavailable$/);
    expect(screen.getByTestId('my-page-county-states-loading')).toBeInTheDocument();
  });

  it('breaks county totals down by state', () => {
    render(<MyPage />);

    const california = screen.getByTestId('my-page-county-state-row-06');
    const cellTexts = (row) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
    expect(california).toHaveTextContent('California');
    expect(cellTexts(california)).toEqual(['1', '58', '1.7%']);

    const texas = screen.getByTestId('my-page-county-state-row-48');
    expect(cellTexts(texas)).toEqual(['0', '254', '0.0%']);
  });
});
