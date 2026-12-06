// Bugfix regression tests for useGoogleMapsLoader.js's script.onload
// bootstrap-readiness check.
//
// Background: with `loading=async` on the Maps JS API script URL,
// `script.onload` firing does not guarantee `window.google.maps
// .importLibrary` is attached in that exact synchronous tick -- it can
// land a handful of milliseconds later. The original code treated a
// false `isBootstrapLoaded()` check at that instant as a hard failure,
// which produced a silent "map failed to load" on a real first page load
// even though nothing had actually errored (confirmed by no console
// output). The fix polls briefly for `isBootstrapLoaded()` to become true
// before giving up.
//
// These tests use the same singleton-reset pattern as MapView.test.js
// (see the comment there for why): `useGoogleMapsLoader`'s state lives at
// module scope, so each test resets it via the hook's own public `retry()`
// API in `beforeEach`.

import React from 'react';
import { render, screen, act } from '@testing-library/react';

import { useGoogleMapsLoader, GOOGLE_MAPS_SCRIPT_ID } from './useGoogleMapsLoader';

jest.mock('../config', () => ({
  config: { googleMaps: { apiKey: 'test-maps-api-key' } },
}));

function Harness() {
  const { status } = useGoogleMapsLoader();
  return <div data-testid="status">{status}</div>;
}

function RetryHarness() {
  const { status, retry } = useGoogleMapsLoader();
  return (
    <div>
      <div data-testid="status">{status}</div>
      <button type="button" onClick={retry}>
        retry
      </button>
    </div>
  );
}

function resetGoogleMapsLoaderSingleton() {
  function ResetHarness() {
    const { retry } = useGoogleMapsLoader();
    React.useEffect(() => {
      retry();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  const { unmount } = render(<ResetHarness />);
  unmount();
}

beforeEach(() => {
  resetGoogleMapsLoaderSingleton();
});

afterEach(() => {
  delete window.google;
  document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`).forEach((scriptTag) => scriptTag.remove());
  jest.useRealTimers();
});

function getMapScriptTag() {
  const scriptTag = document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
  expect(scriptTag).not.toBeNull();
  return scriptTag;
}

function getStatus() {
  return screen.getByTestId('status').textContent;
}

function installBootstrap(importLibrary) {
  window.google = { maps: { importLibrary } };
  return importLibrary;
}

// Lets already-resolved promise callbacks (the loader's `.then`/`.catch`)
// run inside act() without advancing any timers.
async function flushMicrotasks() {
  await act(async () => {});
}

describe('useGoogleMapsLoader - script.onload bootstrap-readiness race', () => {
  it('reaches status "ready" when importLibrary attaches shortly after onload fires, instead of failing immediately', async () => {
    jest.useFakeTimers();

    render(<Harness />);
    const scriptTag = getMapScriptTag();

    // window.google is NOT yet defined when onload fires -- this is the
    // race: the bootstrap stub hasn't landed on window.google.maps at the
    // exact instant onload fires, even though the script did load fine.
    expect(window.google).toBeUndefined();

    act(() => {
      scriptTag.onload();
    });

    // Must not have jumped straight to 'error' just because the bootstrap
    // wasn't attached on the very first synchronous check.
    expect(getStatus()).toBe('loading');

    // Shortly after (but before the first 50ms poll), the bootstrap lands,
    // well within the loader's polling window.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    const importLibrary = installBootstrap(jest.fn().mockResolvedValue({}));
    expect(getStatus()).toBe('loading');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(50);
    });

    expect(importLibrary).toHaveBeenCalledWith('maps');
    expect(getStatus()).toBe('ready');
  });

  it('becomes ready after microtasks alone (no timers advanced) when importLibrary is already attached before onload fires', async () => {
    jest.useFakeTimers();
    const importLibrary = installBootstrap(jest.fn().mockResolvedValue({}));

    render(<Harness />);
    const scriptTag = getMapScriptTag();

    act(() => {
      scriptTag.onload();
    });
    expect(importLibrary).toHaveBeenCalledWith('maps');

    await flushMicrotasks();

    expect(getStatus()).toBe('ready');
  });

  it('falls back to status "error" if the bootstrap never attaches within the polling window (genuine failure)', async () => {
    jest.useFakeTimers();

    render(<Harness />);
    const scriptTag = getMapScriptTag();

    // window.google is never populated in this test -- a genuine failure,
    // not just a timing race.
    act(() => {
      scriptTag.onload();
    });

    expect(getStatus()).toBe('loading');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(getStatus()).toBe('error');
  });
});

describe('useGoogleMapsLoader - script tag', () => {
  it('injects one async script whose src carries the configured API key and loading=async', () => {
    render(<Harness />);

    const scriptTag = getMapScriptTag();
    expect(scriptTag.tagName).toBe('SCRIPT');
    expect(scriptTag.parentElement).toBe(document.head);
    expect(scriptTag.async).toBe(true);

    const url = new URL(scriptTag.src);
    expect(url.origin + url.pathname).toBe('https://maps.googleapis.com/maps/api/js');
    expect(url.searchParams.get('key')).toBe('test-maps-api-key');
    expect(url.searchParams.get('loading')).toBe('async');
  });

  it('shares a single script tag and one status across multiple hook instances', async () => {
    const importLibrary = installBootstrap(jest.fn().mockResolvedValue({}));

    render(
      <>
        <Harness />
        <Harness />
      </>,
    );

    expect(document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`)).toHaveLength(1);
    expect(screen.getAllByTestId('status').map((el) => el.textContent)).toEqual([
      'loading',
      'loading',
    ]);

    act(() => {
      getMapScriptTag().onload();
    });
    await flushMicrotasks();

    expect(importLibrary).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('status').map((el) => el.textContent)).toEqual([
      'ready',
      'ready',
    ]);
  });
});

describe('useGoogleMapsLoader - failures and retry', () => {
  it('reports status "error" when the script tag fails to load', () => {
    render(<Harness />);
    const scriptTag = getMapScriptTag();

    act(() => {
      scriptTag.onerror();
    });

    expect(getStatus()).toBe('error');
  });

  it('reports status "error" when importLibrary("maps") rejects', async () => {
    const importLibrary = installBootstrap(jest.fn().mockRejectedValue(new Error('blocked')));

    render(<Harness />);
    act(() => {
      getMapScriptTag().onload();
    });
    await flushMicrotasks();

    expect(importLibrary).toHaveBeenCalledWith('maps');
    expect(getStatus()).toBe('error');
  });

  it('retry after a script load failure replaces the script tag, goes back to loading, and can then succeed', async () => {
    render(<RetryHarness />);
    const failedScriptTag = getMapScriptTag();
    act(() => {
      failedScriptTag.onerror();
    });
    expect(getStatus()).toBe('error');

    act(() => {
      screen.getByRole('button', { name: 'retry' }).click();
    });

    expect(getStatus()).toBe('loading');
    const newScriptTag = getMapScriptTag();
    expect(newScriptTag).not.toBe(failedScriptTag);
    expect(failedScriptTag.isConnected).toBe(false);
    expect(document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`)).toHaveLength(1);

    installBootstrap(jest.fn().mockResolvedValue({}));
    act(() => {
      newScriptTag.onload();
    });
    await flushMicrotasks();

    expect(getStatus()).toBe('ready');
  });

  it('retry after importLibrary rejects re-imports the library without injecting a second script tag', async () => {
    const importLibrary = installBootstrap(
      jest.fn().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue({}),
    );

    render(<RetryHarness />);
    const scriptTag = getMapScriptTag();
    act(() => {
      scriptTag.onload();
    });
    await flushMicrotasks();
    expect(getStatus()).toBe('error');

    act(() => {
      screen.getByRole('button', { name: 'retry' }).click();
    });
    expect(getStatus()).toBe('loading');

    await flushMicrotasks();

    expect(importLibrary).toHaveBeenCalledTimes(2);
    expect(importLibrary).toHaveBeenNthCalledWith(2, 'maps');
    expect(getStatus()).toBe('ready');
    expect(document.querySelectorAll(`#${GOOGLE_MAPS_SCRIPT_ID}`)).toHaveLength(1);
    expect(getMapScriptTag()).toBe(scriptTag);
  });
});