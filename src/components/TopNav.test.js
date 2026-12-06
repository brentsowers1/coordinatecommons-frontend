import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { TopNav } from './TopNav';
import { emptyVisitedPlaceIds, setGuestPlaceVisited } from '../state/guestVisitedPlacesStorage';
import {
  clearVisitedPlacesCache,
  updateVisitedPlacesCache,
  useVisitedPlacesLoader,
} from '../state/useVisitedPlacesLoader';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useSignOutReason,
  useGuestTransferNotice,
} from '../state/sharedState';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  signOutCurrentUser: jest.fn(),
}));

import { signOutCurrentUser } from '../services/authenticationService';

function Setter({
  session,
  visitedStateIds = {},
  pendingStateIds = {},
  signOutReason = null,
  guestTransferNotice = null,
}) {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setSignOutReason] = useSignOutReason();
  const [, setGuestTransferNotice] = useGuestTransferNotice();

  React.useEffect(() => {
    setSession(session);
    setVisitedPlaceIdsByCategory({ ...emptyVisitedPlaceIds(), 'us-state': visitedStateIds });
    setPendingPlaceIds({ ...emptyVisitedPlaceIds(), 'us-state': pendingStateIds });
    setSignOutReason(signOutReason);
    setGuestTransferNotice(guestTransferNotice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function setUpSharedState({
  session = null,
  visitedStateIds = {},
  pendingStateIds = {},
  signOutReason = null,
  guestTransferNotice = null,
} = {}) {
  render(
    <Setter
      session={session}
      visitedStateIds={visitedStateIds}
      pendingStateIds={pendingStateIds}
      signOutReason={signOutReason}
      guestTransferNotice={guestTransferNotice}
    />
  );
}

const SESSION = { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 };

function SessionProbe() {
  const [session] = useSession();
  return <div data-testid="session-probe">{JSON.stringify(session)}</div>;
}

function VisitedStateIdsProbe() {
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  return (
    <div data-testid="visited-state-ids-probe">
      {JSON.stringify(visitedPlaceIdsByCategory['us-state'])}
    </div>
  );
}

function PendingPlaceIdsProbe() {
  const [pendingPlaceIds] = usePendingPlaceIds();
  return <div data-testid="pending-place-ids-probe">{JSON.stringify(pendingPlaceIds)}</div>;
}

function SignOutReasonProbe() {
  const [signOutReason] = useSignOutReason();
  return <div data-testid="sign-out-reason-probe">{JSON.stringify(signOutReason)}</div>;
}

function GuestTransferNoticeProbe() {
  const [guestTransferNotice] = useGuestTransferNotice();
  return (
    <div data-testid="guest-transfer-notice-probe">{JSON.stringify(guestTransferNotice)}</div>
  );
}

// Shows what the visited-place loader would hand a newly mounted map for
// 'us-state': the cached result if one exists, otherwise nothing.
function LoaderCacheProbe() {
  const { visitedPlaceIds } = useVisitedPlacesLoader(null, 'us-state');
  return <div data-testid="loader-cache-probe">{JSON.stringify(visitedPlaceIds)}</div>;
}

beforeEach(() => {
  window.localStorage.clear();
  clearVisitedPlacesCache();
  signOutCurrentUser.mockReset();
});

afterEach(() => {
  window.localStorage.clear();
  clearVisitedPlacesCache();
});

describe('TopNav', () => {
  it('renders Coordinate Commons as a non-clickable wordmark and calls the My Page navigation callback', () => {
    setUpSharedState();
    const onNavigateToMyPage = jest.fn();
    render(
      <TopNav
        onNavigateToMyPage={onNavigateToMyPage}
        onRequestLogin={jest.fn()}
      />
    );

    const wordmark = screen.getByTestId('site-wordmark');
    expect(wordmark.tagName).toBe('STRONG');
    expect(wordmark).toHaveTextContent('Coordinate Commons');
    expect(screen.queryByTestId('nav-home-link')).not.toBeInTheDocument();

    // fireEvent returns false when preventDefault() was called, so the browser
    // does not follow the link's href.
    expect(fireEvent.click(screen.getByTestId('nav-my-page-link'))).toBe(false);

    expect(onNavigateToMyPage).toHaveBeenCalledTimes(1);
  });

  it('links My Page to /mypage so it stays bookmarkable', () => {
    setUpSharedState();
    render(<TopNav onRequestLogin={jest.fn()} />);

    expect(screen.getByTestId('nav-my-page-link')).toHaveAttribute('href', '/mypage');
    expect(screen.getByTestId('nav-my-page-link')).toHaveTextContent('My Page');
  });

  it('does not throw, and still cancels the link, when My Page is clicked without a callback', () => {
    setUpSharedState();
    render(<TopNav onRequestLogin={jest.fn()} />);

    expect(fireEvent.click(screen.getByTestId('nav-my-page-link'))).toBe(false);
  });

  it('renders Counties, States, and Countries as direct map links, but no Canadian Provinces link', () => {
    setUpSharedState();
    render(<TopNav onRequestLogin={jest.fn()} />);

    expect(screen.getByTestId('nav-us-county-link')).toHaveAttribute('href', '/counties');
    expect(screen.getByTestId('nav-us-county-link')).toHaveTextContent('Counties');
    expect(screen.getByTestId('nav-us-state-link')).toHaveAttribute('href', '/states');
    expect(screen.getByTestId('nav-us-state-link')).toHaveTextContent('States');
    expect(screen.getByTestId('nav-country-link')).toHaveAttribute('href', '/countries');
    expect(screen.getByTestId('nav-country-link')).toHaveTextContent('Countries');
    expect(screen.queryByText('Canadian Provinces')).not.toBeInTheDocument();
    expect(screen.queryByText('My Places')).not.toBeInTheDocument();
  });

  it.each([
    ['us-county', 'nav-us-county-link'],
    ['us-state', 'nav-us-state-link'],
    ['country', 'nav-country-link'],
  ])('marks %s as the current category only when it is selected', (activePlaceCategory, activeTestId) => {
    setUpSharedState();
    render(
      <TopNav
        onRequestLogin={jest.fn()}
        activePlaceCategory={activePlaceCategory}
      />
    );

    ['nav-us-county-link', 'nav-us-state-link', 'nav-country-link'].forEach((testId) => {
      if (testId === activeTestId) {
        expect(screen.getByTestId(testId)).toHaveAttribute('aria-current', 'page');
      } else {
        expect(screen.getByTestId(testId)).not.toHaveAttribute('aria-current');
      }
    });
  });

  it.each([
    ['null', null],
    ['canada-state, which has no navigation link', 'canada-state'],
  ])('marks no category as current when activePlaceCategory is %s', (_label, activePlaceCategory) => {
    setUpSharedState();
    render(<TopNav onRequestLogin={jest.fn()} activePlaceCategory={activePlaceCategory} />);

    ['nav-us-county-link', 'nav-us-state-link', 'nav-country-link'].forEach((testId) => {
      expect(screen.getByTestId(testId)).not.toHaveAttribute('aria-current');
    });
  });

  it('marks no category as current when activePlaceCategory is omitted', () => {
    setUpSharedState();
    render(<TopNav onRequestLogin={jest.fn()} />);

    ['nav-us-county-link', 'nav-us-state-link', 'nav-country-link'].forEach((testId) => {
      expect(screen.getByTestId(testId)).not.toHaveAttribute('aria-current');
    });
  });

  it('requests the selected category without following the browser link', () => {
    setUpSharedState();
    const onNavigateToPlaceCategory = jest.fn();
    render(
      <TopNav
        onRequestLogin={jest.fn()}
        onNavigateToPlaceCategory={onNavigateToPlaceCategory}
      />
    );

    expect(fireEvent.click(screen.getByTestId('nav-country-link'))).toBe(false);

    expect(onNavigateToPlaceCategory).toHaveBeenCalledTimes(1);
    expect(onNavigateToPlaceCategory).toHaveBeenCalledWith('country');
  });

  it('shows Log in and calls onRequestLogin when there is no session', () => {
    setUpSharedState({ session: null });
    const onRequestLogin = jest.fn();
    render(<TopNav onRequestLogin={onRequestLogin} />);

    expect(fireEvent.click(screen.getByTestId('nav-login-link'))).toBe(false);

    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('nav-logout-link')).not.toBeInTheDocument();
  });

  it('shows Log out for a session and clears its data when clicked', () => {
    setUpSharedState({
      session: SESSION,
      visitedStateIds: { CA: true },
      pendingStateIds: { NV: true },
      guestTransferNotice: { transferred: 2, failed: 1 },
    });
    updateVisitedPlacesCache('us-state', { CA: true });
    render(
      <>
        <TopNav onRequestLogin={jest.fn()} />
        <SessionProbe />
        <VisitedStateIdsProbe />
        <PendingPlaceIdsProbe />
        <SignOutReasonProbe />
        <GuestTransferNoticeProbe />
      </>
    );
    expect(screen.queryByTestId('nav-login-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('pending-place-ids-probe').textContent).toBe(
      JSON.stringify({ ...emptyVisitedPlaceIds(), 'us-state': { NV: true } })
    );

    // Log out is a link too, so the browser must not follow its href.
    expect(fireEvent.click(screen.getByTestId('nav-logout-link'))).toBe(false);

    // The Cognito session is ended along with the app session.
    expect(signOutCurrentUser).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('session-probe').textContent).toBe('null');
    expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe('{}');
    expect(screen.getByTestId('pending-place-ids-probe').textContent).toBe(
      JSON.stringify(emptyVisitedPlaceIds())
    );
    expect(screen.getByTestId('sign-out-reason-probe').textContent).toBe(JSON.stringify('LOGOUT'));
    expect(screen.getByTestId('guest-transfer-notice-probe').textContent).toBe('null');
    // The Log in link replaces Log out.
    expect(screen.getByTestId('nav-login-link')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-logout-link')).not.toBeInTheDocument();
  });

  it('clears the visited-place cache on logout so the next user does not see this one\'s records', () => {
    setUpSharedState({ session: SESSION, visitedStateIds: { CA: true } });
    updateVisitedPlacesCache('us-state', { CA: true });
    render(<TopNav onRequestLogin={jest.fn()} />);

    fireEvent.click(screen.getByTestId('nav-logout-link'));

    // A map mounted after logout finds no cached result.
    render(<LoaderCacheProbe />);
    expect(screen.getByTestId('loader-cache-probe').textContent).toBe('{}');
  });

  it('shows the visitor\'s locally saved marks again after logging out', () => {
    setGuestPlaceVisited('us-state', 'NV', true);
    setUpSharedState({
      session: SESSION,
      visitedStateIds: { CA: true },
    });
    render(
      <>
        <TopNav onRequestLogin={jest.fn()} />
        <VisitedStateIdsProbe />
      </>
    );

    fireEvent.click(screen.getByTestId('nav-logout-link'));

    expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe(
      JSON.stringify({ NV: true })
    );
  });
});
