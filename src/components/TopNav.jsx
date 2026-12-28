// The top navigation, shown on every page whether or not anyone is signed in.
// Links have real URLs so they can be bookmarked or opened in a new tab; a
// normal click navigates within the app instead.
import { useSession } from '../state/sharedState';
import { NAVIGATION_PLACE_CATEGORIES, getPlaceCategory } from '../data/placeCategories';
import { useSessionActionCommand } from '../state/session';

const NAVIGATION_LINKS = NAVIGATION_PLACE_CATEGORIES.map(getPlaceCategory);

/**
 * @param {Object} props
 * @param {() => void} [props.onNavigateToMyPage]
 * @param {boolean} [props.isMyPageActive] - whether My Page is the current page.
 * @param {(placeCategory: string) => void} [props.onNavigateToPlaceCategory]
 * @param {string | null} [props.activePlaceCategory] - the category of the
 *   map being shown, highlighted in the links.
 * @param {() => void} props.onRequestLogin
 */
export function TopNav({
  onNavigateToMyPage,
  isMyPageActive = false,
  onNavigateToPlaceCategory = () => {},
  activePlaceCategory = null,
  onRequestLogin,
}) {
  const [session] = useSession();
  const { endSession } = useSessionActionCommand();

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
    endSession('LOGOUT');
  }

  return (
    <nav
      aria-label="Main"
      data-testid="top-nav"
      style={{ '--pico-nav-element-spacing-vertical': '0.25rem' }}
    >
      <ul>
        <li>
          <strong className="site-wordmark" data-testid="site-wordmark">
            <a href="/" data-testid="nav-home-link">
              Coordinate Commons
            </a>
          </strong>
        </li>
      </ul>
      <ul>
        <li>
          <a
            href="/mypage"
            onClick={handleMyPageClick}
            aria-current={isMyPageActive ? 'page' : undefined}
            className="place-type-nav-link"
            data-testid="nav-my-page-link"
          >
            My Page
          </a>
        </li>
        <li>
          <a href="/about/" data-testid="nav-about-link">
            About
          </a>
        </li>
        {NAVIGATION_LINKS.map(({ placeCategory, navigationLabel, mapPath }) => (
          <li key={placeCategory}>
            <a
              href={mapPath}
              onClick={handlePlaceCategoryClick(placeCategory)}
              aria-current={activePlaceCategory === placeCategory ? 'page' : undefined}
              className="place-type-nav-link"
              data-testid={`nav-${placeCategory}-link`}
            >
              {navigationLabel}
            </a>
          </li>
        ))}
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
