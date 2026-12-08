import React from 'react';
import { useSession, useVisitedPlaceIdsByCategory } from '../state/sharedState';
import { useVisitedPlacesLoader } from '../state/visitedPlaces';
import { PLACE_CATEGORY_DEFINITIONS, countVisitedPlaces } from '../data/placeCategories';
import { computeCountyStateBreakdown, formatPercentVisited } from './computeCountyStateBreakdown';
import { pathForRoute } from '../routing/routes';
import { LoginPromptBanner } from './LoginPromptBanner';

const SHARE_REQUIRES_ACCOUNT_MESSAGE = 'You must log in or create an account to share.';

/**
 * Stand-in for the Share Link action when nobody is signed in. It is greyed
 * out and is not a link, but stays focusable so keyboard and screen reader
 * users can reach the explanation. The explanation appears on hover or focus
 * and is dismissed with Escape.
 */
function DisabledShareLink({ placeCategory }) {
  const [showMessage, setShowMessage] = React.useState(false);
  const messageId = `my-page-share-disabled-message-${placeCategory}`;

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setShowMessage(false);
    }
  }

  return (
    <span
      className="disabled-share-link-wrapper"
      onMouseEnter={() => setShowMessage(true)}
      onMouseLeave={() => setShowMessage(false)}
      onFocus={() => setShowMessage(true)}
      onBlur={() => setShowMessage(false)}
      onKeyDown={handleKeyDown}
    >
      <span
        role="link"
        aria-disabled="true"
        aria-describedby={showMessage ? messageId : undefined}
        tabIndex={0}
        className="disabled-share-link"
        data-testid={`my-page-share-${placeCategory}`}
      >
        Share Link
      </span>
      {showMessage ? (
        <span
          role="tooltip"
          id={messageId}
          className="disabled-share-link-message"
          data-testid={`my-page-share-disabled-message-${placeCategory}`}
        >
          {SHARE_REQUIRES_ACCOUNT_MESSAGE}
        </span>
      ) : null}
    </span>
  );
}

/**
 * One category's row. Totals are static (see placeCategories.js), so only
 * the visited places are loaded.
 */
function CategorySummary({
  definition,
  username,
  onNavigateToEditor,
  status,
  visitedPlaceIds,
}) {
  const [copied, setCopied] = React.useState(false);
  const isReady = status === 'ready';
  const hasError = status === 'error';
  const visitedCount = countVisitedPlaces(definition.placeCategory, visitedPlaceIds);

  function handleEditClick(event) {
    event.preventDefault();
    onNavigateToEditor(definition.placeCategory);
  }

  const publicPlacePath = username
    ? pathForRoute({
        page: 'shared',
        username,
        placeCategory: definition.placeCategory,
      })
    : null;

  async function handleShareLinkClick(event) {
    event.preventDefault();

    try {
      const shareUrl = new URL(publicPlacePath, window.location.origin).href;
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <tr data-testid={`my-page-row-${definition.placeCategory}`}>
      <th scope="row">{definition.label}</th>
      <td data-testid={`my-page-visited-count-${definition.placeCategory}`}>
        {hasError ? 'Unavailable' : isReady ? visitedCount : '—'}
      </td>
      <td>{definition.totalCount}</td>
      <td data-testid={`my-page-percent-visited-${definition.placeCategory}`}>
        {isReady ? formatPercentVisited(visitedCount, definition.totalCount) : '—'}
      </td>
      <td>
        <a
          href={pathForRoute({ page: 'editor', placeCategory: definition.placeCategory })}
          onClick={handleEditClick}
          data-testid={`my-page-edit-${definition.placeCategory}`}
        >
          Edit
        </a>
        {publicPlacePath ? (
          <>
            {' · '}
            <a
              href={publicPlacePath}
              data-testid={`my-page-view-${definition.placeCategory}`}
            >
              View
            </a>
            {' · '}
            <a
              href={publicPlacePath}
              onClick={handleShareLinkClick}
              data-testid={`my-page-share-${definition.placeCategory}`}
            >
              {copied ? (
                <span
                  data-testid={`my-page-share-copied-${definition.placeCategory}`}
                  role="status"
                  style={{ color: 'green' }}
                >
                  <span aria-hidden="true">✓ </span>
                  Copied to clipboard
                </span>
              ) : (
                'Share Link'
              )}
            </a>
          </>
        ) : (
          <>
            {' · '}
            <DisabledShareLink placeCategory={definition.placeCategory} />
          </>
        )}
      </td>
    </tr>
  );
}

const MemoizedCategorySummary = React.memo(CategorySummary);

/**
 * Visited counties by state. A county ID's first two digits identify its
 * state and the per-state totals are static, so no county geometry is loaded.
 */
function CountyStateBreakdown({ status, visitedPlaceIds }) {
  if (status === 'loading') {
    return <p role="status" data-testid="my-page-county-states-loading">Loading counties by state&hellip;</p>;
  }
  if (status === 'error') {
    return <p role="alert" data-testid="my-page-county-states-error">Counties by state are unavailable.</p>;
  }

  const rows = computeCountyStateBreakdown(visitedPlaceIds);

  return (
    <table className="sticky-header-table" data-testid="my-page-county-states">
      <caption>US counties visited by state</caption>
      <thead>
        <tr>
          <th scope="col">State</th>
          <th scope="col">Visited</th>
          <th scope="col">Total counties</th>
          <th scope="col">Percent visited</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.stateId} data-testid={`my-page-county-state-row-${row.stateId}`}>
            <th scope="row">{row.name}</th>
            <td>{row.visitedCount}</td>
            <td>{row.totalCount}</td>
            <td>{formatPercentVisited(row.visitedCount, row.totalCount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Visited-place totals for every category. Signed-out visitors see the marks
 * saved in this browser.
 *
 * @param {Object} props
 * @param {(placeCategory: string) => void} [props.onNavigateToEditor]
 * @param {() => void} [props.onRequestLogin]
 * @param {() => void} [props.onRequestSignUp]
 */
export function MyPage({
  onNavigateToEditor = () => {},
  onRequestLogin = () => {},
  onRequestSignUp = () => {},
}) {
  const [session] = useSession();
  const [visitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
  const usStateLoader = useVisitedPlacesLoader('us-state');
  const usCountyLoader = useVisitedPlacesLoader('us-county');
  const canadaStateLoader = useVisitedPlacesLoader('canada-state');
  const countryLoader = useVisitedPlacesLoader('country');
  const loadStatusByCategory = {
    'us-state': usStateLoader.status,
    'us-county': usCountyLoader.status,
    'canada-state': canadaStateLoader.status,
    country: countryLoader.status,
  };

  return (
    <section data-testid="my-page">
      <h1>My Page</h1>
      {session ? null : (
        <LoginPromptBanner onRequestLogin={onRequestLogin} onRequestSignUp={onRequestSignUp} />
      )}
      <table>
        <caption>Visited places</caption>
        <thead>
          <tr>
            <th scope="col">Place category</th>
            <th scope="col">Visited</th>
            <th scope="col">Total places</th>
            <th scope="col">Percent visited</th>
            <th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {PLACE_CATEGORY_DEFINITIONS.map((definition) => (
            <MemoizedCategorySummary
              key={definition.placeCategory}
              definition={definition}
              username={session && session.username}
              onNavigateToEditor={onNavigateToEditor}
              status={loadStatusByCategory[definition.placeCategory]}
              visitedPlaceIds={visitedPlaceIdsByCategory[definition.placeCategory]}
            />
          ))}
        </tbody>
      </table>
      <CountyStateBreakdown
        status={loadStatusByCategory['us-county']}
        visitedPlaceIds={visitedPlaceIdsByCategory['us-county']}
      />
    </section>
  );
}
