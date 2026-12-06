// Top-level navigation for authenticated users. Map category links use real
// URLs so they remain bookmarkable while their click handlers preserve SPA
// navigation.

import {
  useSession,
  useVisitedPlaceIdsByCategory,
  usePendingPlaceIds,
  useSignOutReason,
} from '../state/sharedState';
import { PLACE_CATEGORY_MAP_ROUTES } from '../routing/routes';
import { handleLogout } from '../services/sessionHandlers';
import { clearVisitedPlacesCache } from '../state/useVisitedPlacesLoader';
import { signOutCurrentUser } from '../services/authenticationService';

/**
 * @param {Object} props
 * @param {() => void} props.onNavigateHome - Called when Coordinate Commons is clicked.
 * @param {() => void} [props.onNavigateToMyPage] - Called when My Page is clicked.
 * @param {(placeCategory: string) => void} [props.onNavigateToPlaceCategory] - Called
 *   when a visible map category is selected.
 * @param {string | null} [props.activePlaceCategory] - Category selected by the
 *   current map URL.
 * @param {() => void} props.onRequestLogin - Called when Log in is clicked.
 */
export function TopNav({
  onNavigateHome,
  onNavigateToMyPage,
  onNavigateToPlaceCategory = () => {},
  activePlaceCategory = null,
  onRequestLogin,
}) {
  const [session, setSession] = useSession();
  const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const [, setPendingPlaceIds] = usePendingPlaceIds();
  const [, setSignOutReason] = useSignOutReason();

  function handleHomeClick(event) {
    event.preventDefault();
    onNavigateHome();
  }

  function handleLoginClick(event) {
    event.preventDefault();
    onRequestLogin();
  }

  function handleMyPageClick(event) {
    event.preventDefault();
    if (onNavigateToMyPage) {
      onNavigateToMyPage();
    }
  }

  function handlePlaceCategoryClick(placeCategory) {
    return (event) => {
      event.preventDefault();
      onNavigateToPlaceCategory(placeCategory);
    };
  }

  function handleLogoutClick(event) {
    event.preventDefault();
    const result = handleLogout();
    signOutCurrentUser();
    setSession(result.session);
    setVisitedPlaceIdsByCategory({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    setPendingPlaceIds({
      'us-state': {},
      'us-county': {},
      'canada-state': {},
      country: {},
    });
    clearVisitedPlacesCache();
    setSignOutReason(result.signOutReason);
  }

  return (
    <nav
      aria-label="Main"
      data-testid="top-nav"
      style={{ '--pico-nav-element-spacing-vertical': '0.25rem' }}
    >
      <ul>
        <li>
          <a href="#" onClick={handleHomeClick} data-testid="nav-home-link">
            Coordinate Commons
          </a>
        </li>
      </ul>
      <ul>
        <li>
          <a href="/mypage" onClick={handleMyPageClick} data-testid="nav-my-page-link">
            My Page
          </a>
        </li>
        {PLACE_CATEGORY_MAP_ROUTES.filter(({ showInNavigation }) => showInNavigation).map(
          ({ placeCategory, label, pathname }) => {
            const isActive = activePlaceCategory === placeCategory;
            return (
              <li key={placeCategory}>
                <a
                  href={pathname}
                  onClick={handlePlaceCategoryClick(placeCategory)}
                  aria-current={isActive ? 'page' : undefined}
                  className="place-type-nav-link"
                  data-testid={`nav-${placeCategory}-link`}
                >
                  {label}
                </a>
              </li>
            );
          }
        )}
        <li>
          {session ? (
            <a href="#" onClick={handleLogoutClick} data-testid="nav-logout-link">
              Log out
            </a>
          ) : (
            <a href="#" onClick={handleLoginClick} data-testid="nav-login-link">
              Log in
            </a>
          )}
        </li>
      </ul>
    </nav>
  );
}
