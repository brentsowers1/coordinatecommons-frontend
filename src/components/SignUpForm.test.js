// Unit tests for SignUpForm (Requirement 12): field rendering, client-side
// validation messages, what is passed to `onSubmit`, and the pending state
// while `onSubmit` is in flight.
//
// `validateSignUpFields` is the real implementation; SignUpPage.test.js covers
// how SignUpPage maps signUp() outcomes onto this form's `errorMessage` prop.
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SignUpForm, PASSWORD_REQUIREMENTS_MESSAGE } from './SignUpForm';
import { MAX_LOCATION_LENGTH } from '../services/authenticationService';

const REQUIRED_MESSAGE = 'Username, email, password, and password confirmation are all required.';
const TOO_LONG_MESSAGE = 'One of the fields is too long.';
const INVALID_EMAIL_MESSAGE = 'Enter a valid email address.';
const MISMATCH_MESSAGE = 'Password and password confirmation do not match.';

const VALID_FIELDS = {
  username: 'alice',
  email: 'alice@example.com',
  location: 'Denver',
  password: 'Correct-Horse-9!',
  confirmPassword: 'Correct-Horse-9!',
};

function fillFields(overrides = {}) {
  const fields = { ...VALID_FIELDS, ...overrides };
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: fields.username } });
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: fields.email } });
  fireEvent.change(screen.getByLabelText('Location (optional)'), {
    target: { value: fields.location },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: fields.password } });
  fireEvent.change(screen.getByLabelText('Confirm password'), {
    target: { value: fields.confirmPassword },
  });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: /sign up/i }));
}

// A valid submission puts the form in its pending state; wait for it to clear
// so the state update after onSubmit settles happens inside the test.
async function waitForSubmissionToSettle() {
  await waitFor(() => expect(screen.getByRole('button', { name: /sign up/i })).toBeEnabled());
}
describe('SignUpForm - rendering', () => {
  it('renders the five labelled fields, the password requirements, and a Sign up button', () => {
    render(<SignUpForm onSubmit={jest.fn()} />);

    expect(screen.getByLabelText('Username')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Email address')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Location (optional)')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'password');
    expect(screen.getByText(PASSWORD_REQUIREMENTS_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      PASSWORD_REQUIREMENTS_MESSAGE
    );
    expect(screen.getByRole('button', { name: 'Sign up' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('uses a custom submit label when one is given', () => {
    render(<SignUpForm onSubmit={jest.fn()} submitLabel="Create account" />);

    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign up' })).not.toBeInTheDocument();
  });

  it('limits each field to its maximum length', () => {
    render(<SignUpForm onSubmit={jest.fn()} />);

    expect(screen.getByLabelText('Username')).toHaveAttribute('maxlength', '128');
    expect(screen.getByLabelText('Email address')).toHaveAttribute('maxlength', '254');
    expect(screen.getByLabelText('Location (optional)')).toHaveAttribute(
      'maxlength',
      String(MAX_LOCATION_LENGTH)
    );
    expect(screen.getByLabelText('Password')).toHaveAttribute('maxlength', '256');
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('maxlength', '256');
  });

  it('shows the message supplied by the parent verbatim', () => {
    render(<SignUpForm onSubmit={jest.fn()} errorMessage="That username is already taken." />);

    expect(screen.getByRole('alert')).toHaveTextContent('That username is already taken.');
  });
});

describe('SignUpForm - validation (Requirement 12.4)', () => {
  it.each([
    ['username', { username: '' }],
    ['email', { email: '' }],
    ['password', { password: '', confirmPassword: '' }],
    ['password confirmation', { confirmPassword: '' }],
    ['username (whitespace only)', { username: '   ' }],
  ])('blocks submission and asks for the required fields when the %s is empty', (_label, overrides) => {
    const onSubmit = jest.fn();
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields(overrides);
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(REQUIRED_MESSAGE);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /sign up/i })).toBeEnabled();
  });

  it('treats a blank location as acceptable', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields({ location: '' });
    submit();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await waitForSubmissionToSettle();
  });

  // The input maxlength attributes stop a user typing past a limit, but a
  // value set programmatically (or pasted by an assistive tool) still has to
  // be rejected by the validation itself.
  it.each([
    ['username', { username: 'a'.repeat(129) }],
    ['email', { email: `${'a'.repeat(250)}@example.com` }],
    [
      'password',
      { password: `${'A1!a'.repeat(65)}`, confirmPassword: `${'A1!a'.repeat(65)}` },
    ],
  ])('blocks submission when the %s is too long', (_label, overrides) => {
    const onSubmit = jest.fn();
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields(overrides);
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(TOO_LONG_MESSAGE);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each(['alice', 'alice@', '@example.com', 'alice example.com'])(
    'blocks submission for the invalid email %p',
    (email) => {
      const onSubmit = jest.fn();
      render(<SignUpForm onSubmit={onSubmit} />);

      fillFields({ email });
      submit();

      expect(screen.getByRole('alert')).toHaveTextContent(INVALID_EMAIL_MESSAGE);
      expect(onSubmit).not.toHaveBeenCalled();
    }
  );

  it('blocks submission when the password confirmation does not match', () => {
    const onSubmit = jest.fn();
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields({ confirmPassword: 'Different-Horse-9!' });
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(MISMATCH_MESSAGE);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('clears the validation message on the next valid submission', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields({ confirmPassword: 'Different-Horse-9!' });
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent(MISMATCH_MESSAGE);

    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: VALID_FIELDS.password },
    });
    submit();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await waitForSubmissionToSettle();
  });

  it('shows its own validation message instead of the parent message', () => {
    render(<SignUpForm onSubmit={jest.fn()} errorMessage="Server said no." />);

    fillFields({ email: 'not-an-email' });
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(INVALID_EMAIL_MESSAGE);
    expect(screen.queryByText('Server said no.')).not.toBeInTheDocument();
  });
});

describe('SignUpForm - submission', () => {
  it('passes the username, email, password and location to onSubmit in that order, as typed', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields({ username: ' alice ', location: ' Denver, CO ' });
    submit();

    // Trimming is the job of signUp(); the form passes what was typed.
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      ' alice ',
      'alice@example.com',
      'Correct-Horse-9!',
      ' Denver, CO '
    );
    await waitForSubmissionToSettle();
  });

  it('passes an empty string, never undefined, when the location is left blank', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields({ location: '' });
    submit();

    expect(onSubmit.mock.calls[0][3]).toBe('');
    await waitForSubmissionToSettle();
  });

  it('submits when the form is submitted from the keyboard, not only by the button', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    const { container } = render(<SignUpForm onSubmit={onSubmit} />);

    fillFields();
    fireEvent.submit(container.querySelector('form'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    await waitForSubmissionToSettle();
  });
});

describe('SignUpForm - while a submission is pending', () => {
  it('disables the submit button and every field and shows a loading indicator until onSubmit settles', async () => {
    let resolveSubmit;
    const onSubmit = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );
    render(<SignUpForm onSubmit={onSubmit} />);

    fillFields();
    submit();

    expect(screen.getByRole('button', { name: /sign up/i })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    ['Username', 'Email address', 'Location (optional)', 'Password', 'Confirm password'].forEach(
      (label) => expect(screen.getByLabelText(label)).toBeDisabled()
    );

    resolveSubmit();

    await waitFor(() => expect(screen.getByRole('button', { name: /sign up/i })).toBeEnabled());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toBeEnabled();
  });


});
