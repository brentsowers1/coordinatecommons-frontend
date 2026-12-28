export const SESSION_HINT_STORAGE_KEY = 'coordinatecommons.sessionHint.v1';

function getSessionStorage() {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage || null;
  } catch {
    return null;
  }
}

/** The hint avoids loading Cognito for visitors who have not logged in. */
export function hasStoredSessionHint() {
  try {
    return getSessionStorage()?.getItem(SESSION_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function storeSessionHint() {
  try {
    getSessionStorage()?.setItem(SESSION_HINT_STORAGE_KEY, '1');
  } catch {
    // Cognito may still be able to persist its own session.
  }
}

export function clearSessionHint() {
  try {
    getSessionStorage()?.removeItem(SESSION_HINT_STORAGE_KEY);
  } catch {
    // A blocked storage area cannot keep the hint.
  }
}
