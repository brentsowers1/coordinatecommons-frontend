export const MAX_USERNAME_LENGTH = 128;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_LOCATION_LENGTH = 128;

const SIMPLE_EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

/** Checks login fields without loading the Cognito SDK. */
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

/** Checks sign-up fields without loading the Cognito SDK. */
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
