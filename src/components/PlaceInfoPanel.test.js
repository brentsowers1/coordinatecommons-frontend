import { render, renderHook, screen, act } from '@testing-library/react';

import { PlaceInfoPanel } from './PlaceInfoPanel';
import { emptyPlaceIdsByCategory } from '../data/placeCategories';
import {
  useSelectedPlaceCategory,
  useInfoPanelPlaceId,
  usePendingPlaceIds,
  useLocalSaveNotice,
} from '../state/sharedState';

const PLACES = [
  { placeId: '06', name: 'California' },
  { placeId: '32', name: 'Nevada' },
];

// The shared stores the panel reads. They live at module scope, so every test
// starts by resetting them.
function renderStores() {
  return renderHook(() => ({
    setSelectedPlaceCategory: useSelectedPlaceCategory()[1],
    setInfoPanelPlaceId: useInfoPanelPlaceId()[1],
    setPendingPlaceIds: usePendingPlaceIds()[1],
    setLocalSaveNotice: useLocalSaveNotice()[1],
  })).result;
}

let stores;

beforeEach(() => {
  stores = renderStores();
  act(() => {
    stores.current.setSelectedPlaceCategory('us-state');
    stores.current.setInfoPanelPlaceId(null);
    stores.current.setPendingPlaceIds(emptyPlaceIdsByCategory());
    stores.current.setLocalSaveNotice(null);
  });
});

afterEach(() => {
  jest.useRealTimers();
});

// The panel clears the info panel place when it mounts, so the place is
// targeted after rendering, as the map overlay does on hover.
function renderPanel(props, infoPanelPlaceId = '06') {
  const view = render(<PlaceInfoPanel places={PLACES} {...props} />);
  act(() => stores.current.setInfoPanelPlaceId(infoPanelPlaceId));
  return view;
}

describe('PlaceInfoPanel', () => {
  it('names the category noun in the hover hint', () => {
    act(() => stores.current.setSelectedPlaceCategory('country'));

    render(<PlaceInfoPanel places={[]} />);

    expect(screen.getByTestId('state-info-panel-placeholder')).toHaveTextContent(
      'Hover over a country to see its name and visited status.'
    );
  });

  describe('on a touch-only device', () => {
    beforeEach(() => {
      window.matchMedia = jest.fn(() => ({ matches: false }));
    });

    afterEach(() => {
      delete window.matchMedia;
    });

    it('shows no hint, only the tapped place', () => {
      renderPanel({ visitedPlaceIds: { '06': true } }, null);
      expect(window.matchMedia).toHaveBeenCalledWith('(hover: hover) and (pointer: fine)');
      expect(screen.getByTestId('state-info-panel')).toBeEmptyDOMElement();

      act(() => stores.current.setInfoPanelPlaceId('06'));

      expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent('California \u2014 Visited');
    });
  });

  it('shows the targeted place and its visited status from the props', () => {
    const { rerender } = renderPanel({ visitedPlaceIds: {} });
    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent(
      'California \u2014 Not visited'
    );

    rerender(<PlaceInfoPanel places={PLACES} visitedPlaceIds={{ '06': true }} />);

    expect(screen.getByTestId('state-info-panel-content')).toHaveTextContent(
      'California \u2014 Visited'
    );
  });

  it('clears the targeted place when the selected category changes', () => {
    renderPanel({});
    expect(screen.getByTestId('state-info-panel-content')).toBeInTheDocument();

    act(() => stores.current.setSelectedPlaceCategory('country'));

    expect(screen.getByTestId('state-info-panel-placeholder')).toBeInTheDocument();
  });
});

describe('PlaceInfoPanel - "Saving…" indicator', () => {
  function setPending(byCategory) {
    act(() => stores.current.setPendingPlaceIds({ ...emptyPlaceIdsByCategory(), ...byCategory }));
  }

  it('shows while the targeted place has a save in flight', () => {
    setPending({ 'us-state': { '06': true } });

    renderPanel({});

    expect(screen.getByTestId('state-info-panel-saving')).toBeInTheDocument();
  });

  it('does not show for another place, another category or a read-only view', () => {
    setPending({ 'us-state': { '32': true }, 'country': { '06': true } });
    const { unmount } = renderPanel({});
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
    unmount();

    setPending({ 'us-state': { '06': true } });
    renderPanel({ readOnly: true });
    expect(screen.queryByTestId('state-info-panel-saving')).not.toBeInTheDocument();
  });
});

describe('PlaceInfoPanel - "Saved locally" notice', () => {
  function setNotice(placeId, placeCategory = 'us-state') {
    act(() => stores.current.setLocalSaveNotice({ placeCategory, placeId }));
  }

  it('shows for the place just saved and disappears after 3 seconds', () => {
    jest.useFakeTimers();
    renderPanel({});
    setNotice('06');

    expect(screen.getByTestId('state-info-panel-saved-locally')).toHaveTextContent(
      /^Saved locally$/
    );

    act(() => {
      jest.advanceTimersByTime(2999);
    });
    expect(screen.getByTestId('state-info-panel-saved-locally')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });

  it('does not show for another place, another category or a read-only view', () => {
    const { unmount } = renderPanel({}, '32');
    setNotice('06');
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();

    setNotice('06', 'country');
    act(() => stores.current.setInfoPanelPlaceId('06'));
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
    unmount();

    renderPanel({ readOnly: true });
    setNotice('06');
    expect(screen.queryByTestId('state-info-panel-saved-locally')).not.toBeInTheDocument();
  });
});
