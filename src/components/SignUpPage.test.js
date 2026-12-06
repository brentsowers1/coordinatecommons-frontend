// Unit tests for Sign_Up_Page behavior (Requirement 12).
//
// Mirrors LoginPage.test.js's structure: `authenticationService.signUp`
// and `confirmSignUp` are mocked so no real Cognito call happens;
// `validateSignUpFields` is left as the real implementation (via
// `jest.requireActual`) so SignUpForm's/SignUpConfirmationForm's
// client-side validation still lets well-formed input through to
// `onSubmit`.
//
// Covers:
//   - the two-step transition: fields -> confirmation code ->
//     onSignUpComplete called (Requirement 12.5, 12.6, 12.7)
//   - each error-message mapping for signUp() rejections: USERNAME_EXISTS,
//     INVALID_PASSWORD, TIMEOUT_OR_UNREACHABLE (Requirement 12.5's failure
//     criteria)
//   - each error-message mapping for confirmSignUp() rejections:
//     INVALID_CODE, TIMEOUT_OR_UNREACHABLE (Requirement 12.6's failure
//     criteria)
//   - onSignUpComplete is called only after successful confirmation, and
//     never touches useSession (Requirement 12.7)

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { SignUpPage } from './SignUpPage';
import { getPendingGuestTransferUsername } from '../state/guestVisitedPlacesStorage';
import { useSession } from '../state/sharedState';

jest.mock('../services/authenticationService', () => ({
  ...jest.requireActual('../services/authenticationService'),
  signUp: jest.fn(),
  confirmSignUp: jest.fn(),
}));

import { signUp, confirmSignUp } from '../services/authenticationService';

const USERNAME_EXISTS_MESSAGE = 'That username is already taken.';
const INVALID_PASSWORD_MESSAGE =
  'Password must be at least 12 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.';
const INVALID_CODE_MESSAGE = 'That confirmation code is invalid or has expired.';
const TIMEOUT_MESSAGE = 'The request could not be completed. Please try again.';
const SUCCESS_MESSAGE = 'Your confirmation code was verified. You can now log in.';

function SessionProbe() {
  const [session] = useSession();
  return <div data-testid="session-probe">{session ? 'has-session' : 'no-session'}</div>;
}

function ResetSession() {
  const [, setSession] = useSession();
  React.useEffect(() => {
    setSession(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function fillValidSignUpFields() {
  fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'alice' } });
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: 'alice@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: 'correct-password' },
  });
  fireEvent.change(screen.getByLabelText(/confirm password/i), {
    target: { value: 'correct-password' },
  });
}

async function signUpSuccessfully() {
  signUp.mockResolvedValue({ username: 'alice' });
  fillValidSignUpFields();
  fireEvent.click(screen.getByRole('button', { name: /sign up/i }));
  await screen.findByLabelText(/confirmation code/i);
}

beforeEach(() => {
  window.localStorage.clear();
  signUp.mockReset();
  confirmSignUp.mockReset();
  const { unmount } = render(<ResetSession />);
  unmount();
});

afterEach(() => {
  window.localStorage.clear();
});

describe('SignUpPage - basic rendering', () => {
  it('renders the sign-up fields and a submit control', () => {
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/location/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute(
      'aria-describedby',
      'signup-password-requirements'
    );
    expect(screen.getByText(INVALID_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign up/i })).toBeInTheDocument();
  });
});

describe('SignUpPage - two-step transition (Requirement 12.5, 12.6, 12.7)', () => {
  it('transitions from the fields step to the confirmation-code step on successful signUp()', async () => {
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();

    expect(screen.getByLabelText(/confirmation code/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^username/i)).not.toBeInTheDocument();
  });

  it('shows instructions on the confirmation-code step with the submitted email, spam-folder guidance, and the sender address', async () => {
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();

    const instructions = screen.getByTestId('signup-confirmation-instructions');
    expect(instructions).toHaveTextContent('alice@example.com');
    expect(instructions).toHaveTextContent('no-reply@verificationemail.com');
    expect(instructions).toHaveTextContent(/spam|junk/i);
  });

  it('calls signUp() with the typed username, email, password, and location, in that order', async () => {
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();

    expect(signUp).toHaveBeenCalledTimes(1);
    expect(signUp).toHaveBeenCalledWith('alice', 'alice@example.com', 'correct-password', '');
  });

  it('passes the optional location through to signUp() when one is entered', async () => {
    signUp.mockResolvedValue({ username: 'alice' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.change(screen.getByLabelText(/location/i), { target: { value: 'Denver' } });
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));
    await screen.findByLabelText(/confirmation code/i);

    expect(signUp).toHaveBeenCalledWith('alice', 'alice@example.com', 'correct-password', 'Denver');
  });

  it('confirms the username that signUp() resolved with', async () => {
    confirmSignUp.mockResolvedValue(true);
    signUp.mockResolvedValue({ username: 'alice-registered' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));
    await screen.findByLabelText(/confirmation code/i);
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    await waitFor(() => expect(confirmSignUp).toHaveBeenCalledWith('alice-registered', '123456'));
    await waitFor(() => expect(getPendingGuestTransferUsername()).toBe('alice-registered'));
  });

  it('calls onSignUpComplete with the exact success message after a successful confirmSignUp(), without ever creating a Session', async () => {
    confirmSignUp.mockResolvedValue(true);
    const onSignUpComplete = jest.fn();
    render(
      <>
        <SignUpPage onSignUpComplete={onSignUpComplete} />
        <SessionProbe />
      </>
    );

    await signUpSuccessfully();

    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    await waitFor(() => expect(onSignUpComplete).toHaveBeenCalledTimes(1));
    expect(confirmSignUp).toHaveBeenCalledWith('alice', '123456');
    expect(onSignUpComplete).toHaveBeenCalledWith(SUCCESS_MESSAGE);
    // Requirement 12.7: confirming the account does not sign the user in.
    expect(screen.getByTestId('session-probe')).toHaveTextContent('no-session');
  });

  it('remembers the new account so places marked before sign-up move into it at its first login', async () => {
    confirmSignUp.mockResolvedValue(true);
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();
    expect(getPendingGuestTransferUsername()).toBeNull();

    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    await waitFor(() => expect(getPendingGuestTransferUsername()).toBe('alice'));
  });

  it('does not remember the account when the confirmation code is rejected', async () => {
    confirmSignUp.mockRejectedValue({ kind: 'INVALID_CODE' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    await screen.findByText('That confirmation code is invalid or has expired.');
    expect(getPendingGuestTransferUsername()).toBeNull();
  });
});

describe('SignUpPage - signUp() failure messages', () => {
  it('shows the username-exists message on USERNAME_EXISTS', async () => {
    signUp.mockRejectedValue({ kind: 'USERNAME_EXISTS' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(USERNAME_EXISTS_MESSAGE);
  });

  it('shows the invalid-password message on INVALID_PASSWORD', async () => {
    signUp.mockRejectedValue({ kind: 'INVALID_PASSWORD' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(INVALID_PASSWORD_MESSAGE);
  });

  it('shows the timeout message on TIMEOUT_OR_UNREACHABLE', async () => {
    signUp.mockRejectedValue({ kind: 'TIMEOUT_OR_UNREACHABLE' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TIMEOUT_MESSAGE);
  });
});

describe('SignUpPage - confirmSignUp() failure messages', () => {
  it('shows the invalid-code message on INVALID_CODE', async () => {
    confirmSignUp.mockRejectedValue({ kind: 'INVALID_CODE' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(INVALID_CODE_MESSAGE);
  });

  it('shows the timeout message on TIMEOUT_OR_UNREACHABLE', async () => {
    confirmSignUp.mockRejectedValue({ kind: 'TIMEOUT_OR_UNREACHABLE' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    await signUpSuccessfully();
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TIMEOUT_MESSAGE);
  });
});

describe('SignUpPage - error handling across attempts', () => {
  it('clears the previous signUp() error as soon as the fields are submitted again', async () => {
    signUp.mockRejectedValueOnce({ kind: 'USERNAME_EXISTS' });
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(USERNAME_EXISTS_MESSAGE);

    let resolveSignUp;
    signUp.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSignUp = resolve;
        })
    );
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));

    // The second attempt is still pending and the old error is already gone.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();

    resolveSignUp({ username: 'alice' });
    await screen.findByLabelText(/confirmation code/i);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears the previous confirmSignUp() error as soon as a code is submitted again', async () => {
    confirmSignUp.mockRejectedValueOnce({ kind: 'INVALID_CODE' });
    const onSignUpComplete = jest.fn();
    render(<SignUpPage onSignUpComplete={onSignUpComplete} />);

    await signUpSuccessfully();
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_CODE_MESSAGE);
    expect(onSignUpComplete).not.toHaveBeenCalled();

    let resolveConfirm;
    confirmSignUp.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveConfirm = resolve;
        })
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /confirm/i })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText(/confirmation code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    resolveConfirm(true);
    await waitFor(() => expect(onSignUpComplete).toHaveBeenCalledWith(SUCCESS_MESSAGE));
  });

  it.each([
    ['an unrecognized kind', { kind: 'SOMETHING_ELSE' }],
    ['a non-object value', 'boom'],
    ['null', null],
  ])('falls back to the timeout message when signUp() rejects with %s', async (_label, rejection) => {
    signUp.mockRejectedValue(rejection);
    render(<SignUpPage onSignUpComplete={jest.fn()} />);

    fillValidSignUpFields();
    fireEvent.click(screen.getByRole('button', { name: /sign up/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(TIMEOUT_MESSAGE);
    expect(screen.queryByLabelText(/confirmation code/i)).not.toBeInTheDocument();
  });

  it.each([
    ['an unrecognized kind', { kind: 'SOMETHING_ELSE' }],
    ['a non-object value', 'boom'],
    ['null', null],
  ])(
    'falls back to the timeout message when confirmSignUp() rejects with %s',
    async (_label, rejection) => {
      confirmSignUp.mockRejectedValue(rejection);
      const onSignUpComplete = jest.fn();
      render(<SignUpPage onSignUpComplete={onSignUpComplete} />);

      await signUpSuccessfully();
      fireEvent.change(screen.getByLabelText(/confirmation code/i), {
        target: { value: '000000' },
      });
      fireEvent.click(screen.getByRole('button', { name: /confirm/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(TIMEOUT_MESSAGE);
      expect(onSignUpComplete).not.toHaveBeenCalled();
      expect(getPendingGuestTransferUsername()).toBeNull();
    }
  );
});
