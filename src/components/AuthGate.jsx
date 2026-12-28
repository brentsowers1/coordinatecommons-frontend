// The app shell: owns the current route, keeps it in sync with the URL, and
// renders the header and the page for the route.
//
// Login and sign-up have routes too, but are not pushed to the browser
// history. After a login the app returns to the map; after a confirmed
// sign-up it shows the login page with a success message.
//
// The header and main content both use Pico's `container` class so they line
// up. Without it on the header, the nav's negative margins overflowed the
// viewport and caused a horizontal scroll.
import React from 'react';
import { useSelectedPlaceCategory, useSession } from '../state/sharedState';
import {
  getSessionGeneration,
  SessionActionsProvider,
  useSessionActionCommand,
} from '../state/session';
import { hasStoredSessionHint } from '../state/sessionPersistence';
import { parsePath, pathForRoute } from '../routing/routes';
import { TopNav } from './TopNav';
import { GuestTransferNotice } from './GuestTransferNotice';
import { ToastErrorBanner } from './ToastErrorBanner';

const MapView = React.lazy(() =>
  import('./MapView').then(({ MapView: component }) => ({ default: component }))
);
const MyPage = React.lazy(() =>
  import('./MyPage').then(({ MyPage: component }) => ({ default: component }))
);
const PublicPlacesPage = React.lazy(() =>
  import('./PublicPlacesPage').then(({ PublicPlacesPage: component }) => ({ default: component }))
);
const LoginPage = React.lazy(() =>
  import('./LoginPage').then(({ LoginPage: component }) => ({ default: component }))
);
const SignUpPage = React.lazy(() =>
  import('./SignUpPage').then(({ SignUpPage: component }) => ({ default: component }))
);

const URL_ROUTE_PAGES = ['map', 'mypage', 'editor', 'shared'];

/**
 * Restores the session Cognito kept for this tab after a reload, unless a
 * login finished first. A separate component, because starting a session
 * subscribes to the place state, and AuthGate should not re-render on every
 * map click.
 */
function SessionRestore({ onRestore }) {
  const [session] = useSession();
  const sessionRef = React.useRef(session);
  sessionRef.current = session;
  const { startSession } = useSessionActionCommand();
  const startSessionRef = React.useRef(startSession);
  startSessionRef.current = startSession;
  const onRestoreRef = React.useRef(onRestore);
  onRestoreRef.current = onRestore;

  React.useEffect(() => {
    let active = true;
    const generation = getSessionGeneration();
    if (!hasStoredSessionHint()) {
      return () => {
        active = false;
      };
    }
    import('../services/authenticationService')
      .then(({ restoreSession }) => restoreSession())
      .then((restoredSession) => {
        if (
          active &&
          restoredSession &&
          !sessionRef.current &&
          getSessionGeneration() === generation
        ) {
          onRestoreRef.current(restoredSession);
          startSessionRef.current(restoredSession);
        }
      })
      .catch(() => {
        // A failed restore leaves the visitor signed out.
      });
    return () => {
      active = false;
    };
  }, []);

  return null;
}

export function AuthGate() {
  const [session] = useSession();
  const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
  const [route, setRoute] = React.useState(() => {
    const pathname = typeof window === 'undefined' ? '/' : window.location.pathname;
    return parsePath(pathname);
  });
  const [loginPageMessage, setLoginPageMessage] = React.useState(null);
  // The session of the previous render, to tell a new login from a restore.
  const previousSessionRef = React.useRef(session);
  const headerRef = React.useRef(null);

  // The header is sticky, so anything else that sticks to the top of the page
  // (such as a long table's column headings) must sit below it. Publish its
  // current height, which changes when the links wrap on a narrow screen.
  React.useEffect(() => {
    const root = document.documentElement;
    const header = headerRef.current;
    if (!header) {
      root.style.removeProperty('--site-header-height');
      return undefined;
    }
    const publishHeight = () => {
      root.style.setProperty('--site-header-height', `${header.offsetHeight}px`);
    };
    publishHeight();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publishHeight);
    if (observer) {
      observer.observe(header);
    }
    return () => {
      if (observer) {
        observer.disconnect();
      }
      root.style.removeProperty('--site-header-height');
    };
  }, []);

  React.useEffect(() => {
    function handlePopState() {
      setRoute(parsePath(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // A restore keeps the requested route (such as /mypage), unlike a login,
  // which returns to the map.
  const handleSessionRestored = React.useCallback((restoredSession) => {
    previousSessionRef.current = restoredSession;
  }, []);

  const navigate = React.useCallback((nextRoute) => {
    const nextPath = pathForRoute(nextRoute);
    if (URL_ROUTE_PAGES.includes(nextRoute.page) && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute({ ...nextRoute, pathname: nextPath });
  }, []);

  // A category in the URL selects that category, including after Back/Forward.
  React.useEffect(() => {
    if (
      route.page === 'editor' ||
      route.page === 'shared' ||
      (route.page === 'map' && route.placeCategory)
    ) {
      setSelectedPlaceCategory(route.placeCategory);
    }
  }, [route.page, route.placeCategory, setSelectedPlaceCategory]);

  React.useEffect(() => {
    const signedInNow = session && !previousSessionRef.current;
    const signedOutNow = !session && previousSessionRef.current;
    previousSessionRef.current = session;
    if (signedInNow) {
      navigate({ page: 'map' });
      setSelectedPlaceCategory('us-state');
      setLoginPageMessage(null);
    } else if (signedOutNow && route.page !== 'shared') {
      navigate({ page: 'map' });
      setSelectedPlaceCategory('us-state');
    } else if (!session && route.page === 'map' && !route.placeCategory) {
      // The root URL always shows US states. Category URLs keep their category.
      setSelectedPlaceCategory('us-state');
    }
  }, [navigate, route.page, route.placeCategory, session, setSelectedPlaceCategory]);

  function handleSignUpComplete(message) {
    setLoginPageMessage(message);
    navigate({ page: 'login' });
  }

  const requestLogin = () => navigate({ page: 'login' });
  const requestSignUp = () => navigate({ page: 'signup' });

  let page;
  if (route.page === 'login') {
    page = <LoginPage onRequestSignUp={requestSignUp} successMessage={loginPageMessage} />;
  } else if (route.page === 'signup') {
    page = <SignUpPage onSignUpComplete={handleSignUpComplete} />;
  } else if (route.page === 'mypage') {
    page = (
      <MyPage
        onNavigateToEditor={(placeCategory) => navigate({ page: 'editor', placeCategory })}
        onRequestLogin={requestLogin}
        onRequestSignUp={requestSignUp}
      />
    );
  } else if (route.page === 'editor') {
    page = (
      <MapView
        onRequestLogin={requestLogin}
        onRequestSignUp={requestSignUp}
      />
    );
  } else if (route.page === 'shared') {
    page = (
      <PublicPlacesPage
        key={`${route.username}:${route.placeCategory}`}
        username={route.username}
        placeCategory={route.placeCategory}
        showSignUpPrompt={!session}
        onRequestLogin={requestLogin}
        onRequestSignUp={requestSignUp}
      />
    );
  } else {
    page = <MapView onRequestLogin={requestLogin} onRequestSignUp={requestSignUp} />;
  }

  return (
    <SessionActionsProvider>
      <SessionRestore onRestore={handleSessionRestored} />
      <header className="container site-header" ref={headerRef}>
        <TopNav
          onNavigateToMyPage={() => navigate({ page: 'mypage' })}
          isMyPageActive={route.page === 'mypage'}
          onNavigateToPlaceCategory={(placeCategory) => navigate({ page: 'map', placeCategory })}
          activePlaceCategory={route.page === 'map' ? route.placeCategory || 'us-state' : null}
          onRequestLogin={requestLogin}
        />
      </header>
      <main className="container">
        <GuestTransferNotice />
        <ToastErrorBanner />
        <React.Suspense fallback={<p role="status">Loading page&hellip;</p>}>
          {page}
        </React.Suspense>
      </main>
    </SessionActionsProvider>
  );
}
