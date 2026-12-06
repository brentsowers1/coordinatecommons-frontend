import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

let mockSession = null;

// The local (guest) marks differ from the records loaded for a signed-in user,
// so a test can tell which of the two MyPage shows.
jest.mock('../state/sharedState', () => ({
  useSession: () => [mockSession],
  useSignOutReason: () => [null],
  useVisitedPlaceIdsByCategory: () => [
    { 'us-state': {}, 'us-county': { '06075': true, '48201': true }, 'canada-state': {}, country: {} },
  ],
}));

const mockLoadPlaceBoundaries = jest.fn((placeCategory) => ({
  status: 'ready',
  placeBoundaries: [{ placeId: `${placeCategory}-1`, name: placeCategory, polygons: [] }],
}));
jest.mock('../data/placeBoundaries', () => ({
  usePlaceBoundariesLoader: (placeCategory) => mockLoadPlaceBoundaries(placeCategory),
}));

jest.mock('../state/useVisitedPlacesLoader', () => ({
  useVisitedPlacesLoader: (_session, placeCategory) => ({
    status: 'ready',
    visitedPlaceIds: placeCategory === 'us-county' ? { '06075': true } : {},
    retry: jest.fn(),
  }),
}));

import { MyPage } from './MyPage';

afterEach(() => {
  delete navigator.clipboard;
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
      'to save your visited states, counties, provinces, and countries'
    );
    fireEvent.click(screen.getByTestId('login-prompt-login-link'));
    fireEvent.click(screen.getByTestId('login-prompt-signup-link'));
    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(onRequestSignUp).toHaveBeenCalledTimes(1);
  });

  it('counts the visitor\'s local marks rather than loaded records', () => {
    render(<MyPage />);

    expect(screen.getByTestId('my-page-visited-count-us-county')).toHaveTextContent(/^2$/);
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
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<MyPage />);

    fireEvent.click(screen.getByTestId('my-page-share-us-state'));

    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('MyPage public place links', () => {
  beforeEach(() => {
    mockSession = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };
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

  it('uses the county catalog total without loading county geometry', () => {
    render(<MyPage />);

    expect(screen.getByTestId('my-page-visited-count-us-county')).toHaveTextContent(/^1$/);
    expect(screen.getByTestId('my-page-row-us-county')).toHaveTextContent('3144');
    expect(mockLoadPlaceBoundaries).not.toHaveBeenCalledWith('us-county');
  });

  it.each([
    // placeBoundaries mock yields 1 region per category and visited ids are
    // only set for counties, so percentages are deterministic.
    ['us-state', '0.0%'],
    ['canada-state', '0.0%'],
    ['country', '0.0%'],
    ['us-county', '<0.1%'],
  ])('shows a percent visited for the %s row', (placeCategory, expected) => {
    render(<MyPage />);

    expect(screen.getByTestId(`my-page-percent-visited-${placeCategory}`)).toHaveTextContent(
      expected
    );
  });

  it('breaks county totals down by state', () => {
    render(<MyPage />);

    const california = screen.getByTestId('my-page-county-state-row-CA');
    const cellTexts = (row) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
    expect(california).toHaveTextContent('California');
    expect(cellTexts(california)).toEqual(['1', '58', '1.7%']);

    const texas = screen.getByTestId('my-page-county-state-row-TX');
    expect(cellTexts(texas)).toEqual(['0', '254', '0.0%']);
    expect(screen.queryByTestId('my-page-county-state-row-total')).not.toBeInTheDocument();
  });
});
