import { render, screen } from '@testing-library/react';

import { GoogleMapCanvas, INITIAL_MAP_CENTER, INITIAL_MAP_ZOOM } from './GoogleMapCanvas';

// Feature: state-visit-tracker, Task 12.4: fixed initial viewport (Requirement 3.1)
describe('GoogleMapCanvas - fixed initial viewport', () => {
  afterEach(() => {
    delete window.google;
  });

  test('constructs the map exactly once on the canvas element with the fixed INITIAL_MAP_CENTER/INITIAL_MAP_ZOOM, and calls onMapReady with the instance', () => {
    const mapConstructor = jest.fn().mockImplementation(function Map(element, options) {
      this.element = element;
      this.options = options;
    });

    window.google = {
      maps: {
        Map: mapConstructor,
      },
    };

    const onMapReadyMock = jest.fn();

    render(<GoogleMapCanvas onMapReady={onMapReadyMock} />);

    const canvas = screen.getByTestId('google-map-canvas');
    expect(canvas).toHaveClass('google-map-canvas');
    expect(mapConstructor).toHaveBeenCalledTimes(1);

    const [element, options] = mapConstructor.mock.calls[0];
    expect(element).toBe(canvas);
    expect(options.center).toEqual(INITIAL_MAP_CENTER);
    expect(options.zoom).toBe(INITIAL_MAP_ZOOM);

    expect(onMapReadyMock).toHaveBeenCalledTimes(1);
    const constructedInstance = mapConstructor.mock.instances[0];
    expect(onMapReadyMock).toHaveBeenCalledWith(constructedInstance);
  });

  test('does not construct a second map when re-rendered', () => {
    const mapConstructor = jest.fn();
    window.google = { maps: { Map: mapConstructor } };
    const onMapReadyMock = jest.fn();

    const { rerender } = render(<GoogleMapCanvas onMapReady={onMapReadyMock} />);
    rerender(<GoogleMapCanvas onMapReady={onMapReadyMock} />);

    expect(mapConstructor).toHaveBeenCalledTimes(1);
    expect(onMapReadyMock).toHaveBeenCalledTimes(1);
  });

  test('renders its container without calling onMapReady when window.google is not present', () => {
    delete window.google;
    const onMapReadyMock = jest.fn();

    render(<GoogleMapCanvas onMapReady={onMapReadyMock} />);

    expect(screen.getByTestId('google-map-canvas')).toBeInTheDocument();
    expect(onMapReadyMock).not.toHaveBeenCalled();
  });

  test('does not throw when onMapReady is omitted', () => {
    const mapConstructor = jest.fn();
    window.google = { maps: { Map: mapConstructor } };

    expect(() => render(<GoogleMapCanvas />)).not.toThrow();
    expect(mapConstructor).toHaveBeenCalledTimes(1);
  });
});
