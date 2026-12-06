// Tests for StateBoundaryOverlay against a stubbed Maps API: polygon
// construction, the map's click/mousemove/mouseout hit-testing, hover styling,
// fill-color updates, and teardown of the polygons and map listeners when the
// overlay unmounts or its map/regions change.

import React from 'react';
import fc from 'fast-check';
import { render, act, cleanup } from '@testing-library/react';

import {
  StateBoundaryOverlay,
  DEFAULT_STROKE_WEIGHT,
  HOVERED_STROKE_WEIGHT,
  DEFAULT_FILL_OPACITY,
  HOVERED_FILL_OPACITY,
} from './StateBoundaryOverlay';
import {
  useInfoPanelPlaceId,
  useVisitedPlaceIdsByCategory,
  useSelectedPlaceCategory,
} from '../state/sharedState';
import { emptyVisitedPlaceIds } from '../state/guestVisitedPlacesStorage';
import { VISITED_FILL_COLOR, NOT_VISITED_FILL_COLOR } from './resolveFillColor';

const REGIONS = [
  {
    placeId: 'CA',
    name: 'California',
    polygons: [
      [
        [-10, -10],
        [10, -10],
        [10, 10],
        [-10, 10],
      ],
    ],
  },
  {
    placeId: 'NV',
    name: 'Nevada',
    polygons: [
      [
        [20, 20],
        [30, 20],
        [30, 30],
        [20, 30],
      ],
    ],
  },
];

const OTHER_REGIONS = [
  {
    placeId: 'OR',
    name: 'Oregon',
    polygons: [
      [
        [40, 40],
        [50, 40],
        [50, 50],
        [40, 50],
      ],
    ],
  },
];

function makeFakeMap() {
  const listeners = {};
  const listenerHandles = [];
  return {
    addListener: jest.fn((eventName, handler) => {
      listeners[eventName] = handler;
      const handle = { eventName, remove: jest.fn() };
      listenerHandles.push(handle);
      return handle;
    }),
    listenerHandles,
    trigger(eventName, event) {
      listeners[eventName](event);
    },
  };
}

// The initial fill-color effect calls setOptions once per polygon on mount;
// tests about hover styling start counting after that.
function clearSetOptionsCalls(polygons) {
  polygons.forEach((polygon) => polygon.setOptions.mockClear());
}

function makeFakePolygon() {
  return {
    setMap: jest.fn(),
    setOptions: jest.fn(),
  };
}

function setUpFakeGoogleMaps() {
  const polygons = [];
  window.google = {
    maps: {
      Polygon: jest.fn().mockImplementation(function Polygon(options) {
        Object.assign(this, makeFakePolygon());
        this.options = options;
        polygons.push(this);
      }),
    },
  };
  return polygons;
}

// The shared-state hooks are module-scoped, so seed them before rendering
// (a harness that is mounted and unmounted first) and put them back to their
// defaults around every test.
function seedSharedState({
  selectedPlaceCategory = 'us-state',
  visitedPlaceIdsByCategory = emptyVisitedPlaceIds(),
} = {}) {
  function Harness() {
    const [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
    const [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
    const [, setInfoPanelPlaceId] = useInfoPanelPlaceId();
    React.useEffect(() => {
      setSelectedPlaceCategory(selectedPlaceCategory);
      setVisitedPlaceIdsByCategory(visitedPlaceIdsByCategory);
      setInfoPanelPlaceId(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  const { unmount } = render(<Harness />);
  unmount();
}

beforeEach(() => {
  seedSharedState();
});

afterEach(() => {
  delete window.google;
  seedSharedState();
});

describe('StateBoundaryOverlay - smoke test', () => {
  it('constructs one polygon per region and registers exactly one click/mousemove/mouseout listener', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);

    expect(polygons).toHaveLength(REGIONS.length);
    expect(map.addListener).toHaveBeenCalledTimes(3);
    const registeredEvents = map.addListener.mock.calls.map(([eventName]) => eventName);
    expect(registeredEvents).toEqual(
      expect.arrayContaining(['click', 'mousemove', 'mouseout'])
    );
  });

  it('does not construct polygons or register listeners when window.google.maps is unavailable', () => {
    const map = makeFakeMap();

    expect(() => render(<StateBoundaryOverlay map={map} regions={REGIONS} />)).not.toThrow();
    expect(map.addListener).not.toHaveBeenCalled();
  });

  it.each([
    ['null regions', makeFakeMap(), null],
    ['an empty region list', makeFakeMap(), []],
    ['no map', null, REGIONS],
  ])('constructs nothing and registers no listeners with %s', (_label, map, regions) => {
    const polygons = setUpFakeGoogleMaps();

    render(<StateBoundaryOverlay map={map} regions={regions} />);

    expect(polygons).toHaveLength(0);
    expect(window.google.maps.Polygon).not.toHaveBeenCalled();
    if (map) {
      expect(map.addListener).not.toHaveBeenCalled();
    }
  });

  it('updates useInfoPanelPlaceId on mousemove hit and clears it on mouseout, on hover-capable devices', () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();

    let infoPanelStateId;
    function Harness() {
      [infoPanelStateId] = useInfoPanelPlaceId();
      return <StateBoundaryOverlay map={map} regions={REGIONS} />;
    }

    render(<Harness />);

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 0, lng: 0 } });
    });
    expect(infoPanelStateId).toBe('CA');

    act(() => {
      map.trigger('mouseout', {});
    });
    expect(infoPanelStateId).toBeNull();
  });

  it('invokes onStateBoundaryClick with the hit stateId, and does nothing when no region is hit', () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const onStateBoundaryClick = jest.fn();

    render(
      <StateBoundaryOverlay map={map} regions={REGIONS} onStateBoundaryClick={onStateBoundaryClick} />
    );

    act(() => {
      map.trigger('click', { latLng: { lat: 0, lng: 0 } });
    });
    expect(onStateBoundaryClick).toHaveBeenCalledWith('CA');

    onStateBoundaryClick.mockClear();
    act(() => {
      map.trigger('click', { latLng: { lat: 100, lng: 100 } });
    });
    expect(onStateBoundaryClick).not.toHaveBeenCalled();
  });

  it('never invokes the mutation callback when the map is read-only', () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const onStateBoundaryClick = jest.fn();

    render(
      <StateBoundaryOverlay
        map={map}
        regions={REGIONS}
        onStateBoundaryClick={onStateBoundaryClick}
        readOnly
      />
    );

    act(() => {
      map.trigger('click', { latLng: { lat: 0, lng: 0 } });
    });

    expect(onStateBoundaryClick).not.toHaveBeenCalled();
  });

  it('colors a read-only map from its override instead of the viewer shared store', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(
      <StateBoundaryOverlay
        map={map}
        regions={REGIONS}
        readOnly
        visitedPlaceIdsOverride={{ NV: true }}
      />
    );

    expect(polygons[0].options.fillColor).toBe(NOT_VISITED_FILL_COLOR);
    expect(polygons[1].options.fillColor).toBe(VISITED_FILL_COLOR);
  });
});

describe('StateBoundaryOverlay - polygon construction', () => {
  it('builds each polygon from its ring as {lat, lng} paths on the map, non-clickable', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);

    const [caPolygon, nvPolygon] = polygons;
    // Region rings are [lng, lat] pairs; the Maps API wants {lat, lng}.
    expect(nvPolygon.options.paths).toEqual([
      [
        { lat: 20, lng: 20 },
        { lat: 20, lng: 30 },
        { lat: 30, lng: 30 },
        { lat: 30, lng: 20 },
      ],
    ]);
    expect(caPolygon.options.paths).toEqual([
      [
        { lat: -10, lng: -10 },
        { lat: -10, lng: 10 },
        { lat: 10, lng: 10 },
        { lat: 10, lng: -10 },
      ],
    ]);
    polygons.forEach((polygon) => {
      expect(polygon.options.map).toBe(map);
      // A clickable polygon would swallow the click before it reached the
      // map-level click listener that does the hit-testing.
      expect(polygon.options.clickable).toBe(false);
      expect(polygon.options.strokeWeight).toBe(DEFAULT_STROKE_WEIGHT);
      expect(polygon.options.fillOpacity).toBe(DEFAULT_FILL_OPACITY);
    });
  });
});

describe('StateBoundaryOverlay - fill colors', () => {
  it("updates the affected region's fill color synchronously (well within 1 second) via setOptions, without recreating any polygon, when visitedStateIds changes", () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    let setVisitedPlaceIdsByCategory;
    function Harness() {
      [, setVisitedPlaceIdsByCategory] = useVisitedPlaceIdsByCategory();
      return <StateBoundaryOverlay map={map} regions={REGIONS} />;
    }

    render(<Harness />);

    // Immediately after initial construction, nothing is visited yet.
    const [caPolygon, nvPolygon] = polygons;
    expect(caPolygon.options.fillColor).toBe(NOT_VISITED_FILL_COLOR);
    expect(nvPolygon.options.fillColor).toBe(NOT_VISITED_FILL_COLOR);

    const constructedCountBeforeUpdate = window.google.maps.Polygon.mock.calls.length;

    // Trigger a visitedStateIds change and assert the color update is
    // observable synchronously within the same act() block -- no
    // waitFor/timers needed, demonstrating the update happens well within
    // the 1-second bound of Requirement 6.2.
    act(() => {
      setVisitedPlaceIdsByCategory((previous) => ({ ...previous, 'us-state': { CA: true } }));
    });

    expect(caPolygon.setOptions).toHaveBeenCalledWith({ fillColor: VISITED_FILL_COLOR });

    // No polygon recreation: the constructor's call count is unchanged,
    // confirming the update went through setOptions, not a
    // page-reload-style rebuild.
    expect(window.google.maps.Polygon.mock.calls.length).toBe(constructedCountBeforeUpdate);
    expect(window.google.maps.Polygon.mock.calls.length).toBe(REGIONS.length);

    // The unaffected region's color is untouched: setOptions was never
    // called with a different fillColor for it.
    const nvFillColorCalls = nvPolygon.setOptions.mock.calls
      .map(([options]) => options.fillColor)
      .filter((fillColor) => fillColor !== NOT_VISITED_FILL_COLOR);
    expect(nvFillColorCalls).toHaveLength(0);
  });
});

describe('StateBoundaryOverlay - hover', () => {
  it('thickens the hovered region border on mousemove and restores it on mouseout (Requirement 10.9)', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);

    const [caPolygon, nvPolygon] = polygons;
    clearSetOptionsCalls(polygons);

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 0, lng: 0 } });
    });
    expect(caPolygon.setOptions).toHaveBeenCalledWith({ strokeWeight: HOVERED_STROKE_WEIGHT, fillOpacity: HOVERED_FILL_OPACITY });
    // The region that is not hovered is never touched.
    expect(nvPolygon.setOptions).not.toHaveBeenCalled();

    act(() => {
      map.trigger('mouseout', {});
    });
    expect(caPolygon.setOptions).toHaveBeenLastCalledWith({ strokeWeight: DEFAULT_STROKE_WEIGHT, fillOpacity: DEFAULT_FILL_OPACITY });
    expect(nvPolygon.setOptions).not.toHaveBeenCalled();
  });

  it('makes the hovered region less transparent than the others', () => {
    expect(HOVERED_FILL_OPACITY).toBeGreaterThan(DEFAULT_FILL_OPACITY);
  });

  it('un-thickens the previous region and thickens the new region when the mouse moves directly between regions', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);

    const [caPolygon, nvPolygon] = polygons;

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 0, lng: 0 } }); // hits CA
    });
    expect(caPolygon.setOptions).toHaveBeenCalledWith({ strokeWeight: HOVERED_STROKE_WEIGHT, fillOpacity: HOVERED_FILL_OPACITY });

    caPolygon.setOptions.mockClear();
    nvPolygon.setOptions.mockClear();

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 25, lng: 25 } }); // hits NV directly
    });

    expect(caPolygon.setOptions).toHaveBeenCalledWith({ strokeWeight: DEFAULT_STROKE_WEIGHT, fillOpacity: DEFAULT_FILL_OPACITY });
    expect(nvPolygon.setOptions).toHaveBeenCalledWith({ strokeWeight: HOVERED_STROKE_WEIGHT, fillOpacity: HOVERED_FILL_OPACITY });
  });

  it('un-thickens the previous region and clears the info panel when the mouse moves to an area outside every region', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    let infoPanelStateId;
    function Harness() {
      [infoPanelStateId] = useInfoPanelPlaceId();
      return <StateBoundaryOverlay map={map} regions={REGIONS} />;
    }

    render(<Harness />);
    const [caPolygon, nvPolygon] = polygons;
    clearSetOptionsCalls(polygons);

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 0, lng: 0 } }); // hits CA
    });
    expect(infoPanelStateId).toBe('CA');
    caPolygon.setOptions.mockClear();

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 100, lng: 100 } }); // hits nothing
    });

    expect(caPolygon.setOptions).toHaveBeenCalledWith({ strokeWeight: DEFAULT_STROKE_WEIGHT, fillOpacity: DEFAULT_FILL_OPACITY });
    expect(nvPolygon.setOptions).not.toHaveBeenCalled();
    expect(infoPanelStateId).toBeNull();
  });

  it('does not restyle any polygon again while the mouse stays within the same region', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);
    const [caPolygon] = polygons;
    clearSetOptionsCalls(polygons);

    act(() => {
      map.trigger('mousemove', { latLng: { lat: 0, lng: 0 } });
      map.trigger('mousemove', { latLng: { lat: 1, lng: 1 } });
      map.trigger('mousemove', { latLng: { lat: -2, lng: 3 } });
    });

    expect(caPolygon.setOptions).toHaveBeenCalledTimes(1);
  });
});

describe('StateBoundaryOverlay - teardown and re-runs', () => {
  it('removes every polygon from the map and every map listener on unmount', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    const { unmount } = render(<StateBoundaryOverlay map={map} regions={REGIONS} />);
    expect(polygons).toHaveLength(2);
    expect(map.listenerHandles).toHaveLength(3);
    polygons.forEach((polygon) => expect(polygon.setMap).not.toHaveBeenCalled());

    unmount();

    polygons.forEach((polygon) => expect(polygon.setMap).toHaveBeenCalledWith(null));
    map.listenerHandles.forEach((handle) => expect(handle.remove).toHaveBeenCalledTimes(1));
  });

  it('tears down and rebuilds the polygons and listeners when the regions change', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    const { rerender } = render(<StateBoundaryOverlay map={map} regions={REGIONS} />);
    const firstPolygons = [...polygons];
    const firstHandles = [...map.listenerHandles];

    rerender(<StateBoundaryOverlay map={map} regions={OTHER_REGIONS} />);

    firstPolygons.forEach((polygon) => expect(polygon.setMap).toHaveBeenCalledWith(null));
    firstHandles.forEach((handle) => expect(handle.remove).toHaveBeenCalledTimes(1));
    expect(polygons).toHaveLength(3);
    expect(polygons[2].options.map).toBe(map);
    expect(map.listenerHandles).toHaveLength(6);
    expect(polygons[2].setMap).not.toHaveBeenCalled();
  });

  it('moves to the new map when the map changes, detaching from the old one', () => {
    const polygons = setUpFakeGoogleMaps();
    const firstMap = makeFakeMap();
    const secondMap = makeFakeMap();

    const { rerender } = render(<StateBoundaryOverlay map={firstMap} regions={REGIONS} />);
    const firstPolygons = [...polygons];

    rerender(<StateBoundaryOverlay map={secondMap} regions={REGIONS} />);

    firstPolygons.forEach((polygon) => expect(polygon.setMap).toHaveBeenCalledWith(null));
    firstMap.listenerHandles.forEach((handle) => expect(handle.remove).toHaveBeenCalledTimes(1));
    expect(polygons).toHaveLength(4);
    polygons.slice(2).forEach((polygon) => expect(polygon.options.map).toBe(secondMap));
    expect(secondMap.listenerHandles).toHaveLength(3);
  });

  it('does not rebuild the polygons or listeners when only the visited places change', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    const { rerender } = render(
      <StateBoundaryOverlay map={map} regions={REGIONS} visitedPlaceIdsOverride={{}} />
    );
    rerender(
      <StateBoundaryOverlay map={map} regions={REGIONS} visitedPlaceIdsOverride={{ CA: true }} />
    );

    expect(polygons).toHaveLength(2);
    expect(map.listenerHandles).toHaveLength(3);
    polygons.forEach((polygon) => expect(polygon.setMap).not.toHaveBeenCalled());
    expect(polygons[0].setOptions).toHaveBeenCalledWith({ fillColor: VISITED_FILL_COLOR });
  });
});

describe('StateBoundaryOverlay - reads the visited-id slice for the Selected_Place_Category (task 29.1, Requirement 15.3)', () => {
  it("re-colors using the newly Selected_Place_Category's slice when useSelectedPlaceCategory changes, ignoring another category's slice with the same placeId marked visited", () => {
    // 'CA' marked visited under 'canada-state' only -- must NOT affect the
    // 'us-state' rendering below (Requirement 15.1/15.3).
    seedSharedState({
      selectedPlaceCategory: 'us-state',
      visitedPlaceIdsByCategory: {
        ...emptyVisitedPlaceIds(),
        'canada-state': { CA: true },
      },
    });

    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    let setSelectedPlaceCategory;
    function Harness() {
      [, setSelectedPlaceCategory] = useSelectedPlaceCategory();
      return <StateBoundaryOverlay map={map} regions={REGIONS} />;
    }

    render(<Harness />);

    const [caPolygon] = polygons;
    expect(caPolygon.options.fillColor).toBe(NOT_VISITED_FILL_COLOR);

    act(() => {
      setSelectedPlaceCategory('canada-state');
    });

    expect(caPolygon.setOptions).toHaveBeenCalledWith({ fillColor: VISITED_FILL_COLOR });
  });
});

describe('StateBoundaryOverlay - Property 21 (touch-only devices)', () => {
  // Fixture points known (from the REGIONS fixture above) to fall inside
  // each region's polygon.
  const REGION_POINTS = {
    CA: { lat: 0, lng: 0 },
    NV: { lat: 25, lng: 25 },
  };

  beforeEach(() => {
    // Simulates a touch-only device: useIsHoverCapable() reads
    // window.matchMedia('(hover: hover) and (pointer: fine)').matches.
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
  });

  afterEach(() => {
    delete window.matchMedia;
  });

  // Feature: state-visit-tracker, Property 21: On hover-incapable devices, the info panel always reflects the most recent click
  it('always reflects the last clicked stateId in the sequence, regardless of interleaved hover-like events', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('CA', 'NV'), { minLength: 1 }), (clickSequence) => {
        setUpFakeGoogleMaps();
        const map = makeFakeMap();

        let infoPanelStateId;
        function Harness() {
          [infoPanelStateId] = useInfoPanelPlaceId();
          return <StateBoundaryOverlay map={map} regions={REGIONS} />;
        }

        render(<Harness />);

        act(() => {
          clickSequence.forEach((stateId) => {
            map.trigger('click', { latLng: REGION_POINTS[stateId] });
            // Interleaved hover-like events: on a touch-only device these
            // must be no-ops (StateBoundaryOverlay's handleMouseMove /
            // handleMouseOut both bail out when isHoverCapable is false),
            // so they must never change infoPanelStateId away from what
            // the most recent click set it to.
            const otherStateId = stateId === 'CA' ? 'NV' : 'CA';
            map.trigger('mousemove', { latLng: REGION_POINTS[otherStateId] });
            map.trigger('mouseout', {});
          });
        });

        expect(infoPanelStateId).toBe(clickSequence[clickSequence.length - 1]);

        cleanup();
      }),
      { numRuns: 100 }
    );
  });

  it('never changes any polygon strokeWeight or fillOpacity on mousemove/mouseout, on hover-incapable devices (Requirement 10.9)', () => {
    const polygons = setUpFakeGoogleMaps();
    const map = makeFakeMap();

    render(<StateBoundaryOverlay map={map} regions={REGIONS} />);

    act(() => {
      map.trigger('mousemove', { latLng: REGION_POINTS.CA });
      map.trigger('mousemove', { latLng: REGION_POINTS.NV });
      map.trigger('mouseout', {});
    });

    expect(polygons).toHaveLength(2);
    polygons.forEach((polygon) => {
      const strokeWeightCalls = polygon.setOptions.mock.calls.filter(
        ([options]) =>
          Object.prototype.hasOwnProperty.call(options, 'strokeWeight') ||
          Object.prototype.hasOwnProperty.call(options, 'fillOpacity')
      );
      expect(strokeWeightCalls).toHaveLength(0);
    });
  });

  it('sets the info panel from a click and still reports the click to the callback', () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const onStateBoundaryClick = jest.fn();

    let infoPanelStateId;
    function Harness() {
      [infoPanelStateId] = useInfoPanelPlaceId();
      return (
        <StateBoundaryOverlay
          map={map}
          regions={REGIONS}
          onStateBoundaryClick={onStateBoundaryClick}
        />
      );
    }

    render(<Harness />);

    act(() => {
      map.trigger('click', { latLng: REGION_POINTS.NV });
    });

    expect(infoPanelStateId).toBe('NV');
    expect(onStateBoundaryClick).toHaveBeenCalledWith('NV');
  });

  it('sets the info panel from a click on a read-only map without invoking the mutation callback', () => {
    setUpFakeGoogleMaps();
    const map = makeFakeMap();
    const onStateBoundaryClick = jest.fn();

    let infoPanelStateId;
    function Harness() {
      [infoPanelStateId] = useInfoPanelPlaceId();
      return (
        <StateBoundaryOverlay
          map={map}
          regions={REGIONS}
          onStateBoundaryClick={onStateBoundaryClick}
          readOnly
        />
      );
    }

    render(<Harness />);

    act(() => {
      map.trigger('click', { latLng: REGION_POINTS.CA });
    });

    expect(infoPanelStateId).toBe('CA');
    expect(onStateBoundaryClick).not.toHaveBeenCalled();
  });
});
