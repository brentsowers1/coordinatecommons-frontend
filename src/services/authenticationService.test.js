import fc from 'fast-check';

// login() calls the real amazon-cognito-identity-js SDK, so we mock the SDK
// to control CognitoUser.prototype.authenticateUser's callback behavior
// without a live Cognito pool. `mockAuthBehavior` is set by each property
// run before calling login(), and is only read once authenticateUser() is
// actually invoked. Jest permits `mock`-prefixed names inside jest.mock()'s
// factory despite the usual out-of-scope-variable restriction.
let mockAuthBehavior = null;

// signUp()/confirmSignUp() calls are controlled the same way, via their own
// settable behavior variables, read only once the corresponding SDK method
// is actually invoked.
let mockSignUpBehavior = null;
let mockConfirmRegistrationBehavior = null;

// restoreSession()/signOutCurrentUser() go through
// `userPool.getCurrentUser()`; the returned fake user is supplied per test.
let mockGetCurrentUser = () => null;

jest.mock('amazon-cognito-identity-js', () => ({
  CognitoUserPool: jest.fn().mockImplementation(function CognitoUserPool() {
    return {
      getCurrentUser: () => mockGetCurrentUser(),
      signUp: (username, password, attributeList, validationData, callback) => {
        if (typeof mockSignUpBehavior === 'function') {
          mockSignUpBehavior(username, password, attributeList, callback);
        }
      },
    };
  }),
  AuthenticationDetails: jest.fn().mockImplementation(function AuthenticationDetails(opts) {
    return opts;
  }),
  CognitoUser: jest.fn().mockImplementation(function CognitoUser() {
    return {
      authenticateUser: (details, callbacks) => {
        if (typeof mockAuthBehavior === 'function') {
          mockAuthBehavior(callbacks);
        }
      },
      confirmRegistration: (code, forceAliasCreation, callback) => {
        if (typeof mockConfirmRegistrationBehavior === 'function') {
          mockConfirmRegistrationBehavior(code, callback);
        }
      },
    };
  }),
  CognitoUserAttribute: jest.fn().mockImplementation(function CognitoUserAttribute(opts) {
    return opts;
  }),
}));

import { AuthenticationDetails, CognitoUser } from 'amazon-cognito-identity-js';
import { config } from '../config';
import {
  validateCredentials,
  login,
  restoreSession,
  signOutCurrentUser,
  validateSignUpFields,
  signUp,
  confirmSignUp,
  MAX_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_LOCATION_LENGTH,
} from './authenticationService';

// An arbitrary string made only of whitespace characters, of a given max length.
function whitespace(maxLength) {
  return fc
    .array(fc.constantFrom(' ', '\t', '\n'), { maxLength })
    .map((chars) => chars.join(''));
}

// Arbitrary for a string that trims down to a non-empty value within a given
// max length, optionally padded with leading/trailing whitespace.
function nonEmptyWithinLimit(maxLength) {
  return fc
    .string({ minLength: 1, maxLength })
    .filter((s) => s.trim().length > 0 && s.trim().length <= maxLength)
    .chain((core) =>
      fc
        .tuple(whitespace(5), whitespace(5))
        .map(([lead, trail]) => `${lead}${core}${trail}`)
    );
}

// Arbitrary for a string that trims down to empty (only whitespace, or truly empty).
const trimsToEmpty = whitespace(10);

// Arbitrary for a string that trims to a non-empty value exceeding maxLength.
function nonEmptyExceedingLimit(maxLength) {
  return fc
    .string({ minLength: maxLength + 1, maxLength: maxLength + 50 })
    .filter((s) => s.trim().length > maxLength);
}

describe('validateCredentials', () => {
  // Feature: state-visit-tracker, Property 1: Credential validation accepts only well-formed, non-empty input
  test('property: accepts exactly when both fields are non-empty after trimming and within length limits', () => {
    fc.assert(
      fc.property(
        nonEmptyWithinLimit(MAX_USERNAME_LENGTH),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        (username, password) => {
          const result = validateCredentials(username, password);
          expect(result).toEqual({ valid: true });
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: state-visit-tracker, Property 1: Credential validation accepts only well-formed, non-empty input
  test('property: rejects with REQUIRED whenever either field trims to empty', () => {
    fc.assert(
      fc.property(
        fc.oneof(trimsToEmpty, nonEmptyWithinLimit(MAX_USERNAME_LENGTH), nonEmptyExceedingLimit(MAX_USERNAME_LENGTH)),
        fc.oneof(trimsToEmpty, nonEmptyWithinLimit(MAX_PASSWORD_LENGTH), nonEmptyExceedingLimit(MAX_PASSWORD_LENGTH)),
        (username, password) => {
          fc.pre(username.trim().length === 0 || password.trim().length === 0);
          const result = validateCredentials(username, password);
          expect(result).toEqual({ valid: false, reason: 'REQUIRED' });
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: state-visit-tracker, Property 1: Credential validation accepts only well-formed, non-empty input
  test('property: rejects with TOO_LONG when both fields are non-empty after trimming but one exceeds its length limit', () => {
    fc.assert(
      fc.property(
        fc.oneof(nonEmptyWithinLimit(MAX_USERNAME_LENGTH), nonEmptyExceedingLimit(MAX_USERNAME_LENGTH)),
        fc.oneof(nonEmptyWithinLimit(MAX_PASSWORD_LENGTH), nonEmptyExceedingLimit(MAX_PASSWORD_LENGTH)),
        (username, password) => {
          const trimmedUsername = username.trim();
          const trimmedPassword = password.trim();
          fc.pre(trimmedUsername.length > 0 && trimmedPassword.length > 0);
          fc.pre(
            trimmedUsername.length > MAX_USERNAME_LENGTH ||
              trimmedPassword.length > MAX_PASSWORD_LENGTH
          );
          const result = validateCredentials(username, password);
          expect(result).toEqual({ valid: false, reason: 'TOO_LONG' });
        }
      ),
      { numRuns: 100 }
    );
  });

  test('treats non-string input as empty (REQUIRED)', () => {
    expect(validateCredentials(undefined, 'pw')).toEqual({ valid: false, reason: 'REQUIRED' });
    expect(validateCredentials('user', null)).toEqual({ valid: false, reason: 'REQUIRED' });
  });

  test('accepts values exactly at the length limits and rejects one character over', () => {
    expect(
      validateCredentials('u'.repeat(MAX_USERNAME_LENGTH), 'p'.repeat(MAX_PASSWORD_LENGTH))
    ).toEqual({ valid: true });
    expect(validateCredentials('u'.repeat(MAX_USERNAME_LENGTH + 1), 'pw')).toEqual({
      valid: false,
      reason: 'TOO_LONG',
    });
    expect(validateCredentials('user', 'p'.repeat(MAX_PASSWORD_LENGTH + 1))).toEqual({
      valid: false,
      reason: 'TOO_LONG',
    });
  });
});

describe('login', () => {
  beforeEach(() => {
    mockAuthBehavior = null;
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const KNOWN_CREDENTIAL_ERROR_CODES = ['NotAuthorizedException', 'UserNotFoundException'];

  // Feature: state-visit-tracker, Property 3: A failed or unreachable authentication attempt never creates a Session
  test('property: a Cognito failure or timeout rejects with the exact kind for its cause and never resolves with a Session', async () => {
    await fc.assert(
      fc.asyncProperty(
        nonEmptyWithinLimit(MAX_USERNAME_LENGTH),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        fc.oneof(
          // Known Cognito credential-rejection codes map to INVALID_CREDENTIALS...
          fc.record({
            kind: fc.constant('failure'),
            code: fc.constantFrom(...KNOWN_CREDENTIAL_ERROR_CODES),
            expectedKind: fc.constant('INVALID_CREDENTIALS'),
          }),
          // ...and any other code maps to TIMEOUT_OR_UNREACHABLE.
          fc.record({
            kind: fc.constant('failure'),
            code: fc.string().filter((code) => !KNOWN_CREDENTIAL_ERROR_CODES.includes(code)),
            expectedKind: fc.constant('TIMEOUT_OR_UNREACHABLE'),
          }),
          // The SDK never invokes any callback at all (network unreachable),
          // which must be caught by the internal 10s timeout.
          fc.record({
            kind: fc.constant('timeout'),
            expectedKind: fc.constant('TIMEOUT_OR_UNREACHABLE'),
          })
        ),
        async (username, password, outcome) => {
          if (outcome.kind === 'timeout') {
            jest.useFakeTimers();
            mockAuthBehavior = () => {
              /* never calls onSuccess or onFailure */
            };
            const assertion = expect(login(username, password)).rejects.toEqual({
              kind: outcome.expectedKind,
            });
            jest.advanceTimersByTime(10000);
            await assertion;
            jest.useRealTimers();
          } else {
            mockAuthBehavior = (callbacks) => {
              callbacks.onFailure({ code: outcome.code });
            };
            await expect(login(username, password)).rejects.toEqual({
              kind: outcome.expectedKind,
            });
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  test('rejects with TIMEOUT_OR_UNREACHABLE when Cognito fails without an error object', async () => {
    mockAuthBehavior = (callbacks) => {
      callbacks.onFailure(undefined);
    };

    await expect(login('someuser', 'somepassword')).rejects.toEqual({
      kind: 'TIMEOUT_OR_UNREACHABLE',
    });
  });

  // Defensive validation: login() rejects blank input with INVALID_CREDENTIALS
  // before touching Cognito at all.
  test('property: a username or password that trims to empty rejects with INVALID_CREDENTIALS without contacting Cognito', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(trimsToEmpty, nonEmptyWithinLimit(MAX_USERNAME_LENGTH)),
        fc.oneof(trimsToEmpty, nonEmptyWithinLimit(MAX_PASSWORD_LENGTH)),
        async (username, password) => {
          fc.pre(username.trim().length === 0 || password.trim().length === 0);
          const authenticateSpy = jest.fn();
          mockAuthBehavior = authenticateSpy;

          await expect(login(username, password)).rejects.toEqual({ kind: 'INVALID_CREDENTIALS' });

          expect(authenticateSpy).not.toHaveBeenCalled();
        }
      ),
      { numRuns: 100 }
    );
    expect(CognitoUser).not.toHaveBeenCalled();
    expect(AuthenticationDetails).not.toHaveBeenCalled();
  });

  test('passes the trimmed username and password to Cognito and resolves with the trimmed username', async () => {
    mockAuthBehavior = (callbacks) => {
      callbacks.onSuccess({
        getIdToken: () => ({ getJwtToken: () => 'id-jwt', getExpiration: () => 1700000000 }),
      });
    };

    const result = await login('  alice \t', '\n secret  ');

    expect(AuthenticationDetails).toHaveBeenCalledWith({ Username: 'alice', Password: 'secret' });
    expect(CognitoUser).toHaveBeenCalledWith(expect.objectContaining({ Username: 'alice' }));
    expect(result).toEqual({
      username: 'alice',
      accessToken: 'id-jwt',
      expiresAt: 1700000000 * 1000,
    });
  });

  // Bug fix: the Visit_Record_API's Lambda authorizer validates Cognito's ID
  // token, not the access token, so login() must resolve the Session's
  // `accessToken` field from `session.getIdToken()`, not
  // `session.getAccessToken()`.
  test('resolves the Session accessToken field from the Cognito ID token, not the access token', async () => {
    const fakeSession = {
      getIdToken: () => ({
        getJwtToken: () => 'fake-id-jwt',
        getExpiration: () => 1700000000,
      }),
      getAccessToken: () => ({
        getJwtToken: () => 'fake-access-jwt',
        getExpiration: () => 1600000000,
      }),
    };
    mockAuthBehavior = (callbacks) => {
      callbacks.onSuccess(fakeSession);
    };

    const result = await login('someuser', 'somepassword');

    expect(result.accessToken).toBe('fake-id-jwt');
    expect(result.accessToken).not.toBe('fake-access-jwt');
    expect(result.expiresAt).toBe(1700000000 * 1000);
  });
});

// Arbitrary for a string that trims down to a valid-looking email address
// (local@domain.tld) within MAX_EMAIL_LENGTH, optionally padded with
// leading/trailing whitespace.
function validEmailWithinLimit() {
  return fc
    .tuple(
      fc.stringMatching(/^[a-zA-Z0-9]{1,20}$/),
      fc.stringMatching(/^[a-zA-Z0-9]{1,20}$/),
      fc.constantFrom('com', 'org', 'net', 'io')
    )
    .map(([local, domain, tld]) => `${local}@${domain}.${tld}`)
    .filter((email) => email.length <= MAX_EMAIL_LENGTH)
    .chain((core) =>
      fc
        .tuple(whitespace(5), whitespace(5))
        .map(([lead, trail]) => `${lead}${core}${trail}`)
    );
}

describe('MAX_LOCATION_LENGTH', () => {
  // MAX_LOCATION_LENGTH bounds the optional `location` field (Requirement
  // 12.3) that SignUpForm enforces via its input's `maxLength` attribute;
  // validateSignUpFields itself doesn't check location length since
  // location has no required/format validation. This just pins the
  // exported constant's value so a future accidental change is caught.
  test('is 128, the same bound as the username', () => {
    expect(MAX_LOCATION_LENGTH).toBe(128);
    expect(MAX_LOCATION_LENGTH).toBe(MAX_USERNAME_LENGTH);
  });
});

describe('validateSignUpFields', () => {
  // Feature: state-visit-tracker, Property 24: Sign-up field validation accepts only well-formed, non-empty input
  test('property: accepts exactly when username/email/password/confirmPassword are all non-empty after trimming, within length limits, email looks valid, and passwords match', () => {
    fc.assert(
      fc.property(
        nonEmptyWithinLimit(MAX_USERNAME_LENGTH),
        validEmailWithinLimit(),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        (username, email, password) => {
          const result = validateSignUpFields(username, email, password, password);
          expect(result).toEqual({ valid: true });
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: state-visit-tracker, Property 24: Sign-up field validation accepts only well-formed, non-empty input
  test('property: rejects with REQUIRED when any one of the four fields (including confirmPassword) trims to empty', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3 }),
        trimsToEmpty,
        nonEmptyWithinLimit(MAX_USERNAME_LENGTH),
        validEmailWithinLimit(),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        (emptyFieldIndex, blank, username, email, password) => {
          // Fields are [username, email, password, confirmPassword]; exactly
          // one is blanked, and the others stay valid (confirmPassword
          // matches password unless it is the blanked field).
          const fields = [username, email, password, password];
          fields[emptyFieldIndex] = blank;
          const result = validateSignUpFields(...fields);
          expect(result).toEqual({ valid: false, reason: 'REQUIRED' });
        }
      ),
      { numRuns: 100 }
    );
  });

  test('treats non-string fields as empty (REQUIRED)', () => {
    expect(validateSignUpFields('alice', 'a@b.co', 'pw', undefined)).toEqual({
      valid: false,
      reason: 'REQUIRED',
    });
    expect(validateSignUpFields(null, 'a@b.co', 'pw', 'pw')).toEqual({
      valid: false,
      reason: 'REQUIRED',
    });
  });

  // Feature: state-visit-tracker, Property 24: Sign-up field validation accepts only well-formed, non-empty input
  test('property: rejects with TOO_LONG when all fields are non-empty after trimming but one exceeds its length limit', () => {
    fc.assert(
      fc.property(
        fc.oneof(nonEmptyWithinLimit(MAX_USERNAME_LENGTH), nonEmptyExceedingLimit(MAX_USERNAME_LENGTH)),
        fc.oneof(validEmailWithinLimit(), nonEmptyExceedingLimit(MAX_EMAIL_LENGTH)),
        fc.oneof(nonEmptyWithinLimit(MAX_PASSWORD_LENGTH), nonEmptyExceedingLimit(MAX_PASSWORD_LENGTH)),
        (username, email, password) => {
          const trimmedUsername = username.trim();
          const trimmedEmail = email.trim();
          const trimmedPassword = password.trim();
          fc.pre(
            trimmedUsername.length > 0 && trimmedEmail.length > 0 && trimmedPassword.length > 0
          );
          fc.pre(
            trimmedUsername.length > MAX_USERNAME_LENGTH ||
              trimmedEmail.length > MAX_EMAIL_LENGTH ||
              trimmedPassword.length > MAX_PASSWORD_LENGTH
          );
          const result = validateSignUpFields(username, email, password, password);
          expect(result).toEqual({ valid: false, reason: 'TOO_LONG' });
        }
      ),
      { numRuns: 100 }
    );
  });

  test('rejects with TOO_LONG when only confirmPassword exceeds the password limit', () => {
    const password = 'p'.repeat(MAX_PASSWORD_LENGTH);
    const result = validateSignUpFields(
      'alice',
      'alice@example.com',
      password,
      `${password}x`
    );
    expect(result).toEqual({ valid: false, reason: 'TOO_LONG' });
  });

  test('accepts an email of exactly MAX_EMAIL_LENGTH characters and rejects one more', () => {
    const domainSuffix = '@example.com';
    const atLimit = `${'a'.repeat(MAX_EMAIL_LENGTH - domainSuffix.length)}${domainSuffix}`;
    expect(atLimit).toHaveLength(MAX_EMAIL_LENGTH);
    expect(validateSignUpFields('alice', atLimit, 'pw', 'pw')).toEqual({ valid: true });
    expect(validateSignUpFields('alice', `a${atLimit}`, 'pw', 'pw')).toEqual({
      valid: false,
      reason: 'TOO_LONG',
    });
  });

  // Feature: state-visit-tracker, Property 24: Sign-up field validation accepts only well-formed, non-empty input
  test.each([
    ['no dot in the domain', 'a@b'],
    ['no @ at all', 'plainaddress'],
    ['whitespace inside the local part', 'a b@c.d'],
    ['empty local part', '@x.y'],
    ['empty top-level label', 'a@b.'],
    ['empty domain label before the dot', 'a@.b'],
    ['two @ separators with no dot after the last', 'a@b@c'],
  ])('rejects with INVALID_EMAIL when the email has %s (%j)', (_description, email) => {
    expect(validateSignUpFields('alice', email, 'pw', 'pw')).toEqual({
      valid: false,
      reason: 'INVALID_EMAIL',
    });
  });

  test('trims the email before checking its shape', () => {
    expect(validateSignUpFields('alice', '  a@b.co \n', 'pw', 'pw')).toEqual({ valid: true });
  });

  // Feature: state-visit-tracker, Property 24: Sign-up field validation accepts only well-formed, non-empty input
  test('property: rejects with PASSWORD_MISMATCH when password and confirmPassword differ after trimming, everything else valid', () => {
    fc.assert(
      fc.property(
        nonEmptyWithinLimit(MAX_USERNAME_LENGTH),
        validEmailWithinLimit(),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        nonEmptyWithinLimit(MAX_PASSWORD_LENGTH),
        (username, email, password, confirmPassword) => {
          fc.pre(password.trim() !== confirmPassword.trim());
          const result = validateSignUpFields(username, email, password, confirmPassword);
          expect(result).toEqual({ valid: false, reason: 'PASSWORD_MISMATCH' });
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('signUp', () => {
  beforeEach(() => {
    mockSignUpBehavior = null;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('trims the inputs, passes them to Cognito, and resolves with the trimmed username on success', async () => {
    let captured;
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      captured = { username, password, attributeList };
      callback(null, { userSub: 'abc-123' });
    };

    const result = await signUp(
      '  alice\t',
      ' alice@example.com \n',
      '  correct-password ',
      '  Austin, TX  '
    );

    expect(result).toEqual({ username: 'alice' });
    expect(captured).toEqual({
      username: 'alice',
      password: 'correct-password',
      attributeList: [
        { Name: 'email', Value: 'alice@example.com' },
        { Name: 'custom:location', Value: 'Austin, TX' },
      ],
    });
  });

  test('omits custom:location when location is only whitespace', async () => {
    let capturedAttributes;
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      capturedAttributes = attributeList;
      callback(null, {});
    };

    await signUp('alice', 'alice@example.com', 'correct-password', '   ');

    expect(capturedAttributes).toEqual([{ Name: 'email', Value: 'alice@example.com' }]);
  });

  test.each([
    ['blank username', ['  ', 'alice@example.com', 'correct-password']],
    ['invalid email', ['alice', 'not-an-email', 'correct-password']],
    ['blank password', ['alice', 'alice@example.com', '   ']],
  ])('rejects with INVALID_PASSWORD without contacting Cognito for a %s', async (_name, args) => {
    const signUpSpy = jest.fn();
    mockSignUpBehavior = signUpSpy;

    await expect(signUp(...args)).rejects.toEqual({ kind: 'INVALID_PASSWORD' });

    expect(signUpSpy).not.toHaveBeenCalled();
  });

  test('includes the email attribute but not custom:location when location is not provided', async () => {
    let capturedAttributes;
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      capturedAttributes = attributeList;
      callback(null, {});
    };

    await signUp('alice', 'alice@example.com', 'correct-password', '');

    expect(capturedAttributes).toEqual([{ Name: 'email', Value: 'alice@example.com' }]);
  });

  test('includes both the email and custom:location attributes when location is provided', async () => {
    let capturedAttributes;
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      capturedAttributes = attributeList;
      callback(null, {});
    };

    await signUp('alice', 'alice@example.com', 'correct-password', 'Austin, TX');

    expect(capturedAttributes).toEqual([
      { Name: 'email', Value: 'alice@example.com' },
      { Name: 'custom:location', Value: 'Austin, TX' },
    ]);
  });

  test('rejects with USERNAME_EXISTS when Cognito reports UsernameExistsException', async () => {
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      callback({ code: 'UsernameExistsException' });
    };

    await expect(signUp('alice', 'alice@example.com', 'correct-password', '')).rejects.toEqual({
      kind: 'USERNAME_EXISTS',
    });
  });

  test('rejects with INVALID_PASSWORD when Cognito reports InvalidPasswordException', async () => {
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      callback({ code: 'InvalidPasswordException' });
    };

    await expect(signUp('alice', 'alice@example.com', 'weak')).rejects.toEqual({
      kind: 'INVALID_PASSWORD',
    });
  });

  test('rejects with TIMEOUT_OR_UNREACHABLE when Cognito reports an unrecognized error code', async () => {
    mockSignUpBehavior = (username, password, attributeList, callback) => {
      callback({ code: 'InternalErrorException' });
    };

    await expect(signUp('alice', 'alice@example.com', 'correct-password', '')).rejects.toEqual({
      kind: 'TIMEOUT_OR_UNREACHABLE',
    });
  });

  test('rejects with TIMEOUT_OR_UNREACHABLE when no callback is invoked within the timeout', async () => {
    jest.useFakeTimers();
    mockSignUpBehavior = () => {
      /* never calls the callback */
    };

    const resultPromise = signUp('alice', 'alice@example.com', 'correct-password', '');
    const assertion = expect(resultPromise).rejects.toEqual({ kind: 'TIMEOUT_OR_UNREACHABLE' });
    jest.advanceTimersByTime(10000);
    await assertion;
  });
});

describe('confirmSignUp', () => {
  beforeEach(() => {
    mockConfirmRegistrationBehavior = null;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('resolves with true on success', async () => {
    mockConfirmRegistrationBehavior = (code, callback) => {
      callback(null, 'SUCCESS');
    };

    const result = await confirmSignUp('alice', '123456');

    expect(result).toBe(true);
  });

  test('rejects with INVALID_CODE when Cognito reports CodeMismatchException', async () => {
    mockConfirmRegistrationBehavior = (code, callback) => {
      callback({ code: 'CodeMismatchException' });
    };

    await expect(confirmSignUp('alice', '000000')).rejects.toEqual({ kind: 'INVALID_CODE' });
  });

  test('rejects with INVALID_CODE when Cognito reports ExpiredCodeException', async () => {
    mockConfirmRegistrationBehavior = (code, callback) => {
      callback({ code: 'ExpiredCodeException' });
    };

    await expect(confirmSignUp('alice', '000000')).rejects.toEqual({ kind: 'INVALID_CODE' });
  });

  test('rejects with TIMEOUT_OR_UNREACHABLE when Cognito reports an unrecognized error code', async () => {
    mockConfirmRegistrationBehavior = (code, callback) => {
      callback({ code: 'InternalErrorException' });
    };

    await expect(confirmSignUp('alice', '000000')).rejects.toEqual({
      kind: 'TIMEOUT_OR_UNREACHABLE',
    });
  });

  test('rejects with TIMEOUT_OR_UNREACHABLE when no callback is invoked within the timeout', async () => {
    jest.useFakeTimers();
    mockConfirmRegistrationBehavior = () => {
      /* never calls the callback */
    };

    const resultPromise = confirmSignUp('alice', '000000');
    const assertion = expect(resultPromise).rejects.toEqual({ kind: 'TIMEOUT_OR_UNREACHABLE' });
    jest.advanceTimersByTime(10000);
    await assertion;
  });
});

describe('confirmSignUp input handling', () => {
  afterEach(() => {
    mockConfirmRegistrationBehavior = null;
    jest.clearAllMocks();
  });

  test('trims the username and confirmation code before calling Cognito', async () => {
    let capturedCode;
    mockConfirmRegistrationBehavior = (code, callback) => {
      capturedCode = code;
      callback(null, 'SUCCESS');
    };

    await confirmSignUp('  alice ', ' 123456\n');

    expect(capturedCode).toBe('123456');
    expect(CognitoUser).toHaveBeenCalledWith(expect.objectContaining({ Username: 'alice' }));
  });
});

describe('restoreSession', () => {
  const idToken = { getJwtToken: () => 'restored-id-jwt', getExpiration: () => 1800000000 };

  // Builds a fake CognitoUser whose getSession() calls back with the given
  // (error, session) pair.
  function fakeUser({ error = null, session, username = 'alice', extra = {} } = {}) {
    return {
      getUsername: () => username,
      signOut: jest.fn(),
      getSession: jest.fn((callback) => callback(error, session)),
      ...extra,
    };
  }

  afterEach(() => {
    mockGetCurrentUser = () => null;
  });

  test('resolves null when there is no current user in storage', async () => {
    mockGetCurrentUser = () => null;

    await expect(restoreSession()).resolves.toBeNull();
  });

  test('resolves null when the user pool cannot read its current user', async () => {
    mockGetCurrentUser = () => {
      throw new Error('storage unavailable');
    };

    await expect(restoreSession()).resolves.toBeNull();
  });

  test('resolves the app Session from a valid Cognito session, using the ID token and epoch milliseconds', async () => {
    const user = fakeUser({
      session: { isValid: () => true, getIdToken: () => idToken },
    });
    mockGetCurrentUser = () => user;

    await expect(restoreSession()).resolves.toEqual({
      username: 'alice',
      accessToken: 'restored-id-jwt',
      expiresAt: 1800000000 * 1000,
    });
    expect(user.signOut).not.toHaveBeenCalled();
  });

  test('falls back to the user.username property when getUsername is unavailable', async () => {
    const user = {
      username: 'bob',
      signOut: jest.fn(),
      getSession: (callback) => callback(null, { isValid: () => true, getIdToken: () => idToken }),
    };
    mockGetCurrentUser = () => user;

    await expect(restoreSession()).resolves.toEqual(expect.objectContaining({ username: 'bob' }));
  });

  test('signs the user out and resolves null when Cognito reports a session error', async () => {
    const user = fakeUser({ error: new Error('refresh token expired') });
    mockGetCurrentUser = () => user;

    await expect(restoreSession()).resolves.toBeNull();
    expect(user.signOut).toHaveBeenCalledTimes(1);
  });

  test('signs the user out and resolves null when the session is missing', async () => {
    const user = fakeUser({ session: null });
    mockGetCurrentUser = () => user;

    await expect(restoreSession()).resolves.toBeNull();
    expect(user.signOut).toHaveBeenCalledTimes(1);
  });

  test('signs the user out and resolves null when the session is not valid', async () => {
    const user = fakeUser({
      session: { isValid: () => false, getIdToken: () => idToken },
    });
    mockGetCurrentUser = () => user;

    await expect(restoreSession()).resolves.toBeNull();
    expect(user.signOut).toHaveBeenCalledTimes(1);
  });

  test('resolves null when getSession throws synchronously', async () => {
    mockGetCurrentUser = () => ({
      getSession: () => {
        throw new Error('sdk failure');
      },
      signOut: jest.fn(),
    });

    await expect(restoreSession()).resolves.toBeNull();
  });
});

describe('signOutCurrentUser', () => {
  afterEach(() => {
    mockGetCurrentUser = () => null;
  });

  test('signs out the pool\'s current user', () => {
    const user = { signOut: jest.fn() };
    mockGetCurrentUser = () => user;

    signOutCurrentUser();

    expect(user.signOut).toHaveBeenCalledTimes(1);
  });

  test('does nothing when there is no current user', () => {
    mockGetCurrentUser = () => null;

    expect(() => signOutCurrentUser()).not.toThrow();
  });

  test('swallows errors from the pool lookup so local logout still completes', () => {
    mockGetCurrentUser = () => {
      throw new Error('storage unavailable');
    };

    expect(() => signOutCurrentUser()).not.toThrow();
  });

  test('swallows errors from the SDK signOut call', () => {
    mockGetCurrentUser = () => ({
      signOut: () => {
        throw new Error('sdk failure');
      },
    });

    expect(() => signOutCurrentUser()).not.toThrow();
  });
});

describe('user pool construction', () => {
  afterEach(() => {
    mockGetCurrentUser = () => null;
    jest.restoreAllMocks();
  });

  // The service caches its pool at module level, so each test loads a fresh
  // copy of the service together with a fresh mock of the SDK.
  function loadFreshService() {
    jest.clearAllMocks();
    let service;
    let sdk;
    jest.isolateModules(() => {
      sdk = require('amazon-cognito-identity-js');
      service = require('./authenticationService');
    });
    return { service, CognitoUserPool: sdk.CognitoUserPool };
  }

  test('stores Cognito tokens in sessionStorage and passes the configured pool ids', () => {
    const { service, CognitoUserPool } = loadFreshService();

    service.signOutCurrentUser();

    expect(CognitoUserPool).toHaveBeenCalledTimes(1);
    const options = CognitoUserPool.mock.calls[0][0];
    expect(options.Storage).toBe(window.sessionStorage);
    expect(options.UserPoolId).toBe(config.cognito.userPoolId);
    expect(options.ClientId).toBe(config.cognito.clientId);
  });

  test('creates the pool only once across calls', () => {
    const { service, CognitoUserPool } = loadFreshService();

    service.signOutCurrentUser();
    service.signOutCurrentUser();
    service.restoreSession();

    expect(CognitoUserPool).toHaveBeenCalledTimes(1);
  });

  test('omits Storage so the SDK default is used when sessionStorage access is blocked', () => {
    jest.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const { service, CognitoUserPool } = loadFreshService();

    service.signOutCurrentUser();

    expect(CognitoUserPool).toHaveBeenCalledTimes(1);
    expect(CognitoUserPool.mock.calls[0][0]).not.toHaveProperty('Storage');
  });
});