// Helpers for driving and verifying the real boundary maps in e2e specs:
// tracking the real place-boundaries API responses, waiting until a
// category's boundaries are loaded, panning/zooming the real Google map, and
// checking the painted border lines against the API geometry by reading
// canvas pixels.

const { expect } = require('@playwright/test');
const { latLngToContainerPixel, readMapView, waitForMapView } = require('./mapHelpers');
const countyCatalog = require('../src/data/catalogs/us-county.json');
const stateCatalog = require('../src/data/catalogs/us-state.json');

// Duplicated from src/components/BoundaryLineOverlay.js: borders between
// states on the county map are drawn 3px wide, other borders 1px wide. MUST
// stay in sync with that file.
const PARENT_BORDER_STROKE_WEIGHT = 3;
const BORDER_STROKE_WEIGHT = 1;

const STATE_ABBREVIATIONS = new Map(
  stateCatalog.places.map(({ placeId, abbreviation }) => [placeId, abbreviation])
);
const COUNTIES_BY_ID = new Map(countyCatalog.places.map((county) => [county.placeId, county]));

/** A county's name as the app shows it, e.g. "Smith County, KS". */
function countyDisplayName(placeId) {
  const county = COUNTIES_BY_ID.get(placeId);
  return `${county.name}, ${STATE_ABBREVIATIONS.get(county.parentId)}`;
}

/**
 * Starts recording every response from the real place-boundaries API. The
 * tracker's `entries` are `{ pageLoad, placeCategory, query, status, body }`,
 * where `body` is a promise of the parsed JSON (or `null` for a failed
 * response). `pageLoad` counts full page loads, because the app's boundary
 * cache starts empty on each one.
 *
 * @param {import('@playwright/test').Page} page
 */
function trackBoundaryResponses(page) {
  const tracker = { entries: [], pageLoad: 0 };
  page.on('domcontentloaded', () => {
    tracker.pageLoad += 1;
  });
  page.on('response', (response) => {
    const match = /\/place-boundaries\/([^/?]+)\?/.exec(response.url());
    if (!match) {
      return;
    }
    tracker.entries.push({
      pageLoad: tracker.pageLoad,
      placeCategory: match[1],
      query: Object.fromEntries(new URL(response.url()).searchParams),
      status: response.status(),
      body: response.json().catch(() => null),
    });
  });
  return tracker;
}

/**
 * The successful responses of the current page load for `placeCategory`
 * whose zoom range includes `zoom`, parsed. Responses at the same zoom range
 * hold the same geometry, so their union is a sound reference for what must
 * be painted wherever the map shows.
 */
async function loadedResponses(tracker, placeCategory, zoom) {
  const bodies = await Promise.all(
    tracker.entries
      .filter(
        (entry) =>
          entry.status === 200 &&
          entry.pageLoad === tracker.pageLoad &&
          entry.placeCategory === placeCategory
      )
      .map((entry) => entry.body)
  );
  return bodies.filter(
    (body) => body && body.metadata.minimumZoom <= zoom && zoom <= body.metadata.maximumZoom
  );
}

/**
 * Waits until the app has loaded `placeCategory`'s boundaries for the map's
 * current zoom in this page load, and shows neither the loading indicator nor
 * a load error.
 *
 * @param {import('@playwright/test').Page} page
 */
async function waitForBoundaries(page, tracker, placeCategory) {
  await expect
    .poll(
      async () => {
        const view = await readMapView(page);
        return view ? (await loadedResponses(tracker, placeCategory, view.zoom)).length : 0;
      },
      { timeout: 20_000, message: `${placeCategory} boundaries for the current map zoom` }
    )
    .toBeGreaterThan(0);
  await expect(page.getByTestId('boundaries-loading')).not.toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('boundaries-load-error')).not.toBeVisible();
}

/** Ray-casting point-in-ring test in `[lng, lat]` coordinates. */
function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if `[lng, lat]` is inside the MultiPolygon `geometry`. */
function geometryContains(geometry, lng, lat) {
  return geometry.coordinates.some(
    ([outer, ...holes]) =>
      pointInRing(lng, lat, outer) && !holes.some((hole) => pointInRing(lng, lat, hole))
  );
}

/** The fill feature (from `responses`) containing `latLng`, or `undefined`. */
function findPlaceAt(responses, latLng) {
  for (const response of responses) {
    const feature = response.features.find((candidate) =>
      geometryContains(candidate.geometry, latLng.lng, latLng.lat)
    );
    if (feature) {
      return feature;
    }
  }
  return undefined;
}

/**
 * Drags the map by `(dx, dy)` page pixels, starting from the map's center.
 * Dragging moves the map content with the pointer, so dragging left shows
 * territory further east.
 *
 * The pointer rests briefly before release: Google Maps throws the map with
 * inertia when a drag ends while the pointer is still moving, which would
 * make the distance travelled unpredictable.
 */
async function dragMap(page, dx, dy) {
  const box = await page.getByTestId('google-map-canvas').boundingBox();
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
}

/**
 * Zooms the real map with Ctrl+wheel (without Ctrl the page scrolls instead,
 * since the Maps API uses cooperative gesture handling on a scrollable
 * page), one notch at a time with the cursor held at `(x, y)`, until the map
 * reports `targetZoom`. Zoom is toward the cursor, so a feature under it
 * stays under it.
 */
async function zoomMapTo(page, targetZoom, { x, y }) {
  await page.mouse.move(x, y);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const view = await readMapView(page);
    if (view && view.zoom === targetZoom) {
      return view;
    }
    const zoomIn = !view || view.zoom < targetZoom;
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, zoomIn ? -120 : 120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(700);
  }
  return waitForMapView(page, (view) => view.zoom === targetZoom, `zoom ${targetZoom}`);
}

/**
 * Projects `[lng, lat]` to page coordinates for the map's current `view`.
 * Reads the map canvas's bounding box once; call again after layout changes.
 */
async function makePageProjector(page, view) {
  const box = await page.getByTestId('google-map-canvas').boundingBox();
  const project = (lng, lat) => {
    const pixel = latLngToContainerPixel(lat, lng, view, box.width, box.height);
    return { x: box.x + pixel.x, y: box.y + pixel.y };
  };
  return { box, project };
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

const SAMPLE_EDGE_MARGIN_PX = 14;
const SAMPLE_MIN_SEGMENT_PX = 16;
const SAMPLE_MAX_SEGMENT_PX = 600;

/** Every straight stretch of a border line feature, as `[lng, lat]` pairs. */
function borderSegments(feature) {
  const segments = [];
  for (const line of feature.geometry.coordinates) {
    for (let i = 0; i + 1 < line.length; i += 1) {
      segments.push([line[i], line[i + 1]]);
    }
  }
  return segments;
}

/**
 * Picks straight stretches of the API's border lines that are fully on
 * screen, as page-pixel sample points with the unit normal to the line:
 * `parent` samples from borders between states, `other` samples from the
 * rest. Samples are spread evenly rather than clustered.
 *
 * Thin borders that lie on, or very near, a state border are excluded: the
 * thick line is drawn over them, so they cannot show their own width.
 */
function pickBorderSamples(responses, projectionContext, { maxPerKind = 40 } = {}) {
  const { box, project } = projectionContext;
  const isOnScreen = (p) =>
    p.x >= box.x + SAMPLE_EDGE_MARGIN_PX &&
    p.x <= box.x + box.width - SAMPLE_EDGE_MARGIN_PX &&
    p.y >= box.y + SAMPLE_EDGE_MARGIN_PX &&
    p.y <= box.y + box.height - SAMPLE_EDGE_MARGIN_PX;

  const toSample = ([a, b]) => {
    const pa = project(a[0], a[1]);
    const pb = project(b[0], b[1]);
    const length = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (length < SAMPLE_MIN_SEGMENT_PX || length > SAMPLE_MAX_SEGMENT_PX) {
      return null;
    }
    const midpoint = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    if (!isOnScreen(midpoint)) {
      return null;
    }
    return { x: midpoint.x, y: midpoint.y, nx: -(pb.y - pa.y) / length, ny: (pb.x - pa.x) / length };
  };

  // One copy of each border, keyed as the API joins them.
  const bordersByKey = new Map();
  for (const response of responses) {
    for (const feature of response.borders.features) {
      const key = `${feature.properties.placeIds.join(',')}|${feature.properties.parentBorder}`;
      if (!bordersByKey.has(key)) bordersByKey.set(key, feature);
    }
  }
  const borders = [...bordersByKey.values()];
  const parentSegments = borders
    .filter((feature) => feature.properties.parentBorder)
    .flatMap(borderSegments);
  // Every state-border stretch, on screen or not, for the exclusion test.
  const projectedParentSegments = parentSegments.map(([a, b]) => [
    project(a[0], a[1]),
    project(b[0], b[1]),
  ]);

  const parentSamples = parentSegments.map(toSample).filter(Boolean);
  const otherSamples = borders
    .filter((feature) => !feature.properties.parentBorder)
    .flatMap(borderSegments)
    .map(toSample)
    .filter(
      (sample) =>
        sample && !projectedParentSegments.some(([a, b]) => distanceToSegment(sample, a, b) < 8)
    );

  const spread = (items) => {
    if (items.length <= maxPerKind) return items;
    const step = items.length / maxPerKind;
    return Array.from({ length: maxPerKind }, (_, index) => items[Math.floor(index * step)]);
  };
  return { parent: spread(parentSamples), other: spread(otherSamples) };
}

/**
 * For each sample, counts the dark, opaque canvas pixels along the 11 pixels
 * centered on the sample, perpendicular to its line: the painted width of
 * the border there. A 3px state border reads 3 or more; a 1px border reads 1
 * or 2 (antialiasing can add a partial pixel).
 *
 * @returns {Promise<number[]>}
 */
async function measureBorderWidths(page, samples) {
  return page.evaluate((points) => {
    // eslint-disable-next-line no-undef
    const canvases = Array.from(document.querySelectorAll('canvas')).map((canvas) => ({
      canvas,
      rect: canvas.getBoundingClientRect(),
      ctx: canvas.getContext('2d', { willReadFrequently: true }),
    }));
    const isDark = (px, py) => {
      for (const { canvas, rect, ctx } of canvases) {
        if (!ctx || px < rect.left || px >= rect.right || py < rect.top || py >= rect.bottom) {
          continue;
        }
        const lx = Math.floor(((px - rect.left) / rect.width) * canvas.width);
        const ly = Math.floor(((py - rect.top) / rect.height) * canvas.height);
        const data = ctx.getImageData(lx, ly, 1, 1).data;
        if (data[3] > 128 && (data[0] + data[1] + data[2]) / 3 < 110) {
          return true;
        }
      }
      return false;
    };
    return points.map((point) => {
      let width = 0;
      for (let offset = -5; offset <= 5; offset += 1) {
        if (isDark(Math.round(point.x + point.nx * offset), Math.round(point.y + point.ny * offset))) {
          width += 1;
        }
      }
      return width;
    });
  }, samples.map(({ x, y, nx, ny }) => ({ x, y, nx, ny })));
}

function fractionMatching(values, predicate) {
  return values.length === 0 ? 0 : values.filter(predicate).length / values.length;
}

/**
 * Asserts the border lines painted on the real county map match the API
 * geometry for the map's current view: the thick state borders lie along the
 * API's parent borders, and the thin county borders along the other borders.
 * Polls, because the Data layers repaint shortly after a response arrives.
 *
 * Requires enough samples of each kind that the check cannot pass
 * vacuously; pass `expectStateLines: false` for views that contain no state
 * border at all.
 *
 * @param {import('@playwright/test').Page} page
 * @param {Object} tracker - from `trackBoundaryResponses`
 * @param {{ expectStateLines?: boolean, minStateSamples?: number, label?: string }} [options]
 */
async function expectCountyBordersPainted(
  page,
  tracker,
  { expectStateLines = true, minStateSamples = 5, label = '' } = {}
) {
  await expect
    .poll(
      async () => {
        const view = await readMapView(page);
        if (!view) return 'map view unavailable';
        const responses = await loadedResponses(tracker, 'us-county', view.zoom);
        if (responses.length === 0) return `no county response for zoom ${view.zoom} yet`;

        const projection = await makePageProjector(page, view);
        const samples = pickBorderSamples(responses, projection);
        const stateWidths = await measureBorderWidths(page, samples.parent);
        const countyWidths = await measureBorderWidths(page, samples.other);

        if (samples.other.length < 10) return `only ${samples.other.length} county samples`;
        if (expectStateLines && samples.parent.length < minStateSamples) {
          return `only ${samples.parent.length} state samples`;
        }

        const countyPainted = fractionMatching(
          countyWidths,
          (width) => width >= BORDER_STROKE_WEIGHT && width < PARENT_BORDER_STROKE_WEIGHT
        );
        if (countyPainted < 0.85) {
          return `county borders thin-and-painted at ${(countyPainted * 100).toFixed(0)}% of ${countyWidths.length} samples`;
        }
        if (expectStateLines) {
          const statePainted = fractionMatching(stateWidths, (width) => width >= PARENT_BORDER_STROKE_WEIGHT);
          if (statePainted < 0.85) {
            return `state borders thick-and-painted at ${(statePainted * 100).toFixed(0)}% of ${stateWidths.length} samples`;
          }
        }
        return 'ok';
      },
      { timeout: 20_000, intervals: [500, 1000, 1500], message: `county borders painted correctly ${label}` }
    )
    .toBe('ok');
}

module.exports = {
  countyDisplayName,
  trackBoundaryResponses,
  loadedResponses,
  waitForBoundaries,
  findPlaceAt,
  dragMap,
  zoomMapTo,
  expectCountyBordersPainted,
};
