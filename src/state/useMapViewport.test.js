import { act, renderHook } from '@testing-library/react';

import { useMapViewport } from './useMapViewport';

function createMap(bounds) {
  let current = bounds;
  let idle = null;
  const listener = { remove: jest.fn() };
  return {
    listener,
    getBounds: () => ({
      getNorthEast: () => ({ lat: () => current.north, lng: () => current.east }),
      getSouthWest: () => ({ lat: () => current.south, lng: () => current.west }),
    }),
    getZoom: () => current.zoom,
    addListener: jest.fn((eventName, handler) => {
      if (eventName === 'idle') {
        idle = handler;
      }
      return listener;
    }),
    moveTo: (next) => {
      current = next;
      act(() => idle());
    },
  };
}

const START = { west: -10, south: 0, east: 10, north: 20, zoom: 4 };

describe('useMapViewport', () => {
  it('returns null without a map', () => {
    expect(renderHook(() => useMapViewport(null)).result.current).toBeNull();
  });

  it('reads the bounds at once and again each time the map is idle', () => {
    const map = createMap(START);
    const { result, unmount } = renderHook(() => useMapViewport(map));
    expect(result.current).toEqual(START);

    const first = result.current;
    map.moveTo({ ...START });
    expect(result.current).toBe(first);

    map.moveTo({ ...START, east: 12, zoom: 5 });
    expect(result.current).toEqual({ ...START, east: 12, zoom: 5 });

    unmount();
    expect(map.listener.remove).toHaveBeenCalledTimes(1);
  });
});
