// Tests for GoogleMapCanvas: one map per page session, created on an inner
// element that later canvases reuse.
import { render, screen } from '@testing-library/react';

import {
  GoogleMapCanvas,
  INITIAL_MAP_CENTER,
  INITIAL_MAP_ZOOM,
  MAP_HOLDER_ID,
} from './GoogleMapCanvas';

function installGoogleMaps() {
  const Map = jest.fn(function FakeMap(element, options) {
    this.element = element;
    this.options = options;
    this.setOptions = jest.fn();
  });
  window.google = { maps: { Map } };
  return Map;
}

afterEach(() => {
  delete window.google;
});

describe('GoogleMapCanvas', () => {
  it('creates the map once at the initial view on an element inside the container', () => {
    const Map = installGoogleMaps();
    const onMapReady = jest.fn();

    render(<GoogleMapCanvas onMapReady={onMapReady} />);

    const container = screen.getByTestId('google-map-canvas');
    expect(container).toHaveClass('google-map-canvas');
    expect(Map).toHaveBeenCalledTimes(1);
    const [element, options] = Map.mock.calls[0];
    expect(element.parentNode).toBe(container);
    expect(element.style.position).toBe('absolute');
    expect(options).toEqual({
      center: INITIAL_MAP_CENTER,
      zoom: INITIAL_MAP_ZOOM,
      zoomControl: true,
    });
    expect(onMapReady).toHaveBeenCalledTimes(1);
    expect(onMapReady).toHaveBeenCalledWith(Map.mock.instances[0]);
  });

  it('reuses the same map and element, back at the initial view, when a canvas mounts again', () => {
    const Map = installGoogleMaps();
    const firstMount = render(<GoogleMapCanvas />);
    const element = Map.mock.calls[0][0];
    firstMount.unmount();
    // Parked off-screen, so it keeps a size instead of shrinking to 0x0.
    expect(element.parentNode).toBe(document.getElementById(MAP_HOLDER_ID));

    const onMapReady = jest.fn();
    render(<GoogleMapCanvas onMapReady={onMapReady} />);

    expect(Map).toHaveBeenCalledTimes(1);
    expect(element.parentNode).toBe(screen.getByTestId('google-map-canvas'));
    expect(onMapReady).toHaveBeenCalledWith(Map.mock.instances[0]);
    expect(Map.mock.instances[0].setOptions.mock.calls).toEqual([
      [{ minZoom: null }],
      [{ center: INITIAL_MAP_CENTER, zoom: INITIAL_MAP_ZOOM }],
    ]);
  });

  it('creates a new map for a different google.maps object', () => {
    const FirstMap = installGoogleMaps();
    render(<GoogleMapCanvas />).unmount();
    const SecondMap = installGoogleMaps();
    const onMapReady = jest.fn();

    render(<GoogleMapCanvas onMapReady={onMapReady} />);

    expect(FirstMap).toHaveBeenCalledTimes(1);
    expect(SecondMap).toHaveBeenCalledTimes(1);
    expect(onMapReady).toHaveBeenCalledWith(SecondMap.mock.instances[0]);
  });

  it('renders only the empty container when the Maps API is missing', () => {
    const onMapReady = jest.fn();

    render(<GoogleMapCanvas onMapReady={onMapReady} />);

    expect(screen.getByTestId('google-map-canvas')).toBeEmptyDOMElement();
    expect(onMapReady).not.toHaveBeenCalled();
  });
});
