// Cognito sign-in, sign-up and session handling. Every function rejects with
// an app-level `{ kind }` object instead of a raw Cognito error, so no Cognito
// details reach the UI.
import {
  CognitoUser,
  CognitoUserPool,
  AuthenticationDetails,
  CognitoUserAttribute,
} from 'amazon-cognito-identity-js';
import { config } from '../config';

const MAX_USERNAME_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 256;
// 254 is the practical maximum length of an email address. The location limit
// is this app's own choice.
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCATION_LENGTH = 128;

// Each Cognito round trip is abandoned after this long.
const COGNITO_TIMEOUT_MS = 10000;

// A token this close to expiring is refreshed before an API call uses it.
const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

// Catches obviously wrong input only. Cognito decides what it accepts.
const SIMPLE_EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

let cachedUserPool = null;

// Created on first use, so importing this module never fails when the
// Cognito settings are placeholders.
function getUserPool() {
  if (!cachedUserPool) {
    const poolOptions = {
      UserPoolId: config.cognito.userPoolId,
      ClientId: config.cognito.clientId,
    };
    // sessionStorage keeps the tokens across reloads in this tab, but
    // normally not after the browser session ends. Cognito's default is
    // localStorage.
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        poolOptions.Storage = window.sessionStorage;
      }
    } catch {
      // The SDK falls back to its own storage when sessionStorage is blocked.
    }
    cachedUserPool = new CognitoUserPool(poolOptions);
  }
  return cachedUserPool;
}

function createCognitoUser(username) {
  const userPool = getUserPool();
  return new CognitoUser({ Username: username, Pool: userPool, Storage: userPool.storage });
}

/**
 * Builds the app's session from a Cognito session. The API authorizer checks
 * Cognito's ID token, so that is the token stored as `accessToken`.
 */
function toAppSession(username, cognitoSession) {
  const idToken = cognitoSession.getIdToken();
  return {
    username,
    accessToken: idToken.getJwtToken(),
    expiresAt: idToken.getExpiration() * 1000,
  };
}

/** Rejects with `{ kind: 'TIMEOUT_OR_UNREACHABLE' }` if `promise` takes too long. */
async function withCognitoTimeout(promise) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject({ kind: 'TIMEOUT_OR_UNREACHABLE' }), COGNITO_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Checks login fields without calling Cognito. Both values are trimmed first.
 *
 * @returns {{ valid: true } | { valid: false, reason: 'REQUIRED' | 'TOO_LONG' }}
 */
export function validateCredentials(username, password) {
  const trimmedUsername = typeof username === 'string' ? username.trim() : '';
  const trimmedPassword = typeof password === 'string' ? password.trim() : '';
  if (trimmedUsername.length === 0 || trimmedPassword.length === 0) {
    return { valid: false, reason: 'REQUIRED' };
  }
  if (
    trimmedUsername.length > MAX_USERNAME_LENGTH ||
    trimmedPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return { valid: false, reason: 'TOO_LONG' };
  }
  return { valid: true };
}

/**
 * Signs in with Cognito.
 *
 * LoginForm validates before calling this. Input that still fails validation
 * is rejected as INVALID_CREDENTIALS without calling Cognito.
 *
 * @returns {Promise<{ username: string, accessToken: string, expiresAt: number }>}
 *   Rejects with `{ kind: 'INVALID_CREDENTIALS' | 'TIMEOUT_OR_UNREACHABLE' }`.
 */
export async function login(username, password) {
  if (!validateCredentials(username, password).valid) {
    throw { kind: 'INVALID_CREDENTIALS' };
  }
  const trimmedUsername = username.trim();
  const cognitoUser = createCognitoUser(trimmedUsername);
  const authenticationDetails = new AuthenticationDetails({
    Username: trimmedUsername,
    Password: password.trim(),
  });
  return withCognitoTimeout(
    new Promise((resolve, reject) => {
      cognitoUser.authenticateUser(authenticationDetails, {
        onSuccess: (session) => resolve(toAppSession(trimmedUsername, session)),
        onFailure: (err) => {
          const code = err && err.code;
          if (code === 'NotAuthorizedException' || code === 'UserNotFoundException') {
            reject({ kind: 'INVALID_CREDENTIALS' });
          } else {
            reject({ kind: 'TIMEOUT_OR_UNREACHABLE' });
          }
        },
      });
    })
  );
}

/**
 * Returns the session Cognito has stored for this tab, or null. Cognito
 * refreshes an expired ID token with its stored refresh token. A session that
 * cannot be refreshed is signed out. Storage or configuration errors also
 * resolve to null, so startup never waits on authentication.
 *
 * @returns {Promise<{ username: string, accessToken: string, expiresAt: number } | null>}
 */
export function restoreSession() {
  let cognitoUser;
  try {
    cognitoUser = getUserPool().getCurrentUser();
  } catch {
    return Promise.resolve(null);
  }
  if (!cognitoUser) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      cognitoUser.getSession((error, session) => {
        if (error || !session || !session.isValid()) {
          cognitoUser.signOut();
          resolve(null);
          return;
        }
        const username =
          typeof cognitoUser.getUsername === 'function'
            ? cognitoUser.getUsername()
            : cognitoUser.username;
        resolve(toAppSession(username, session));
      });
    } catch {
      resolve(null);
    }
  });
}

/**
 * Returns the token to send with an API request for `session`.
 *
 * ID tokens expire (after 1 hour with Cognito's default settings). A token
 * that has expired or is about to is replaced with a refreshed one from
 * Cognito. Rejects with `{ kind: 'AUTH_ERROR' }` when the session can no
 * longer be refreshed.
 *
 * @param {{ accessToken: string, expiresAt?: number }} session
 * @returns {Promise<string>}
 */
export async function getAuthorizationToken(session) {
  if (
    typeof session.expiresAt !== 'number' ||
    session.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS
  ) {
    return session.accessToken;
  }
  const refreshedSession = await restoreSession();
  if (!refreshedSession) {
    throw { kind: 'AUTH_ERROR' };
  }
  return refreshedSession.accessToken;
}

/**
 * Removes Cognito's stored user and tokens. Failures are ignored so the app's
 * own logout always completes.
 */
export function signOutCurrentUser() {
  try {
    const cognitoUser = getUserPool().getCurrentUser();
    if (cognitoUser) {
      cognitoUser.signOut();
    }
  } catch {
    // Nothing more can be done when Cognito's storage is unavailable.
  }
}

/**
 * Checks sign-up fields without calling Cognito. All values are trimmed first,
 * and the first failing check is reported, in this order: REQUIRED, TOO_LONG,
 * INVALID_EMAIL, PASSWORD_MISMATCH. The optional location is not checked.
 *
 * @returns {{ valid: true } | { valid: false, reason: 'REQUIRED' | 'TOO_LONG' | 'INVALID_EMAIL' | 'PASSWORD_MISMATCH' }}
 */
export function validateSignUpFields(username, email, password, confirmPassword) {
  const trimmedUsername = typeof username === 'string' ? username.trim() : '';
  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  const trimmedPassword = typeof password === 'string' ? password.trim() : '';
  const trimmedConfirmPassword =
    typeof confirmPassword === 'string' ? confirmPassword.trim() : '';
  if (
    trimmedUsername.length === 0 ||
    trimmedEmail.length === 0 ||
    trimmedPassword.length === 0 ||
    trimmedConfirmPassword.length === 0
  ) {
    return { valid: false, reason: 'REQUIRED' };
  }
  if (
    trimmedUsername.length > MAX_USERNAME_LENGTH ||
    trimmedEmail.length > MAX_EMAIL_LENGTH ||
    trimmedPassword.length > MAX_PASSWORD_LENGTH ||
    trimmedConfirmPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return { valid: false, reason: 'TOO_LONG' };
  }
  if (!SIMPLE_EMAIL_PATTERN.test(trimmedEmail)) {
    return { valid: false, reason: 'INVALID_EMAIL' };
  }
  if (trimmedPassword !== trimmedConfirmPassword) {
    return { valid: false, reason: 'PASSWORD_MISMATCH' };
  }
  return { valid: true };
}

/**
 * Creates a Cognito account. The location is sent as `custom:location` only
 * when it is not blank. SignUpForm validates before calling this; input that
 * still fails validation is rejected as INVALID_PASSWORD.
 *
 * @returns {Promise<{ username: string }>} Rejects with
 *   `{ kind: 'USERNAME_EXISTS' | 'INVALID_PASSWORD' | 'TIMEOUT_OR_UNREACHABLE' }`.
 */
export async function signUp(username, email, password, location) {
  if (!validateSignUpFields(username, email, password, password).valid) {
    throw { kind: 'INVALID_PASSWORD' };
  }
  const trimmedUsername = username.trim();
  const trimmedLocation = typeof location === 'string' ? location.trim() : '';
  const attributeList = [new CognitoUserAttribute({ Name: 'email', Value: email.trim() })];
  if (trimmedLocation.length > 0) {
    attributeList.push(
      new CognitoUserAttribute({ Name: 'custom:location', Value: trimmedLocation })
    );
  }
  return withCognitoTimeout(
    new Promise((resolve, reject) => {
      getUserPool().signUp(trimmedUsername, password.trim(), attributeList, null, (err) => {
        if (err) {
          const code = err && err.code;
          if (code === 'UsernameExistsException') {
            reject({ kind: 'USERNAME_EXISTS' });
          } else if (code === 'InvalidPasswordException') {
            reject({ kind: 'INVALID_PASSWORD' });
          } else {
            reject({ kind: 'TIMEOUT_OR_UNREACHABLE' });
          }
          return;
        }
        resolve({ username: trimmedUsername });
      });
    })
  );
}

/**
 * Confirms a new account with the code Cognito emailed to the user.
 *
 * @returns {Promise<true>} Rejects with
 *   `{ kind: 'INVALID_CODE' | 'TIMEOUT_OR_UNREACHABLE' }`.
 */
export async function confirmSignUp(username, confirmationCode) {
  const trimmedUsername = typeof username === 'string' ? username.trim() : '';
  const trimmedCode = typeof confirmationCode === 'string' ? confirmationCode.trim() : '';
  const cognitoUser = createCognitoUser(trimmedUsername);
  return withCognitoTimeout(
    new Promise((resolve, reject) => {
      cognitoUser.confirmRegistration(trimmedCode, true, (err) => {
        if (err) {
          const code = err && err.code;
          if (code === 'CodeMismatchException' || code === 'ExpiredCodeException') {
            reject({ kind: 'INVALID_CODE' });
          } else {
            reject({ kind: 'TIMEOUT_OR_UNREACHABLE' });
          }
          return;
        }
        resolve(true);
      });
    })
  );
}

export {
  MAX_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_LOCATION_LENGTH,
};
