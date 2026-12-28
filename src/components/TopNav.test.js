import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { TopNav } from './TopNav';
import { signOutCurrentUser } from '../services/authenticationService';
import { setGuestPlaceVisited } from '../state/guestVisitedPlacesStorage';
import { SessionActionsProvider } from '../state/session';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useSignOutReason,
} from '../state/sharedState';

jest.mock('../services/authenticationService', () => ({ signOutCurrentUser: jest.fn() }));

function Setter({ session, visitedStateIds = {}, signOutReason = null }) {
  const [, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setSignOutReason] = useSignOutReason();

  React.useEffect(() => {
    setSession(session);
    setVisitedPlaceIdsByCategory({ ...emptyPlaceIdsByCategory(), 'us-state': visitedStateIds });
    setPendingPlaceIds(emptyPlaceIdsByCategory());
    setSignOutReason(signOutReason);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function setUpSharedState({ session = null, visitedStateIds = {}, signOutReason = null } = {}) {
  render(
    <Setter
      session={session}
      visitedStateIds={visitedStateIds}
      signOutReason={signOutReason}
    />
  );
}

function renderTopNav(element) {
  return render(<SessionActionsProvider>{element}</SessionActionsProvider>);
}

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

function SignOutReasonProbe() {
  const [signOutReason] = useSignOutReason();
  return <div data-testid="sign-out-reason-probe">{JSON.stringify(signOutReason)}</div>;
}

afterEach(() => {
  window.localStorage.clear();
  jest.clearAllMocks();
});

describe('TopNav', () => {
  it('renders Coordinate Commons as a home link and calls the My Page navigation callback', () => {
    setUpSharedState();
    const onNavigateToMyPage = jest.fn();
    renderTopNav(
      <TopNav
        onNavigateToMyPage={onNavigateToMyPage}
        onRequestLogin={jest.fn()}
      />
    );

    const wordmark = screen.getByTestId('site-wordmark');
    expect(wordmark.tagName).toBe('STRONG');
    expect(wordmark).toHaveTextContent('Coordinate Commons');
    expect(screen.getByTestId('nav-home-link')).toHaveAttribute('href', '/');

    fireEvent.click(screen.getByTestId('nav-my-page-link'));

    expect(onNavigateToMyPage).toHaveBeenCalledTimes(1);
  });

  it('renders About, Counties, States, and Countries as direct links', () => {
    setUpSharedState();
    renderTopNav(<TopNav onRequestLogin={jest.fn()} />);

    expect(screen.getByTestId('nav-about-link')).toHaveAttribute('href', '/about/');
    expect(screen.getByTestId('nav-about-link')).toHaveTextContent('About');
    expect(screen.getByTestId('nav-us-county-link')).toHaveAttribute('href', '/counties');
    expect(screen.getByTestId('nav-us-county-link')).toHaveTextContent('Counties');
    expect(screen.getByTestId('nav-us-state-link')).toHaveAttribute('href', '/states');
    expect(screen.getByTestId('nav-us-state-link')).toHaveTextContent('States');
    expect(screen.getByTestId('nav-country-link')).toHaveAttribute('href', '/countries');
    expect(screen.getByTestId('nav-country-link')).toHaveTextContent('Countries');
    expect(screen.queryByText('My Places')).not.toBeInTheDocument();
  });

  it('marks My Page as current only when it is active', () => {
    setUpSharedState();
    const { rerender } = renderTopNav(<TopNav isMyPageActive onRequestLogin={jest.fn()} />);

    expect(screen.getByTestId('nav-my-page-link')).toHaveAttribute('aria-current', 'page');

    rerender(
      <SessionActionsProvider>
        <TopNav onRequestLogin={jest.fn()} />
      </SessionActionsProvider>
    );

    expect(screen.getByTestId('nav-my-page-link')).not.toHaveAttribute('aria-current');
  });

  it.each([
    ['us-county', 'nav-us-county-link'],
    ['us-state', 'nav-us-state-link'],
    ['country', 'nav-country-link'],
  ])('marks %s as the current category only when it is selected', (activePlaceCategory, activeTestId) => {
    setUpSharedState();
    renderTopNav(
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

  it('requests the selected category without following the browser link', () => {
    setUpSharedState();
    const onNavigateToPlaceCategory = jest.fn();
    renderTopNav(
      <TopNav
        onRequestLogin={jest.fn()}
        onNavigateToPlaceCategory={onNavigateToPlaceCategory}
      />
    );

    // fireEvent returns false when preventDefault() was called.
    expect(fireEvent.click(screen.getByTestId('nav-country-link'))).toBe(false);

    expect(onNavigateToPlaceCategory).toHaveBeenCalledWith('country');
  });

  it('shows Log in and calls onRequestLogin when there is no session', () => {
    setUpSharedState({ session: null });
    const onRequestLogin = jest.fn();
    renderTopNav(<TopNav onRequestLogin={onRequestLogin} />);

    fireEvent.click(screen.getByTestId('nav-login-link'));

    expect(onRequestLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('nav-logout-link')).not.toBeInTheDocument();
  });

  it('shows Log out for a session and clears its data when clicked', async () => {
    setUpSharedState({
      session: { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 },
      visitedStateIds: { '06': true },
    });
    renderTopNav(
      <>
        <TopNav onRequestLogin={jest.fn()} />
        <SessionProbe />
        <VisitedStateIdsProbe />
        <SignOutReasonProbe />
      </>
    );

    fireEvent.click(screen.getByTestId('nav-logout-link'));

    await waitFor(() => expect(signOutCurrentUser).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('session-probe').textContent).toBe('null');
    expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe('{}');
    expect(screen.getByTestId('sign-out-reason-probe').textContent).toBe(JSON.stringify('LOGOUT'));
  });

  it('shows the visitor\'s locally saved marks again after logging out', () => {
    setGuestPlaceVisited('us-state', '32', true);
    setUpSharedState({
      session: { username: 'alice', accessToken: 'token', expiresAt: Date.now() + 100000 },
      visitedStateIds: { '06': true },
    });
    renderTopNav(
      <>
        <TopNav onRequestLogin={jest.fn()} />
        <VisitedStateIdsProbe />
      </>
    );

    fireEvent.click(screen.getByTestId('nav-logout-link'));

    expect(screen.getByTestId('visited-state-ids-probe').textContent).toBe(
      JSON.stringify({ '32': true })
    );
  });
});
