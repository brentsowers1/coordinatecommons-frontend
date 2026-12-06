// Unit tests for LoginForm (Requirements 1.3, 1.4, 1.10): field rendering,
// client-side validation messages, what is passed to `onSubmit`, and the
// pending state while `onSubmit` is in flight.
//
// `validateCredentials` is the real implementation; LoginPage.test.js covers
// how LoginPage maps login() outcomes onto this form's `errorMessage` prop.

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { LoginForm } from './LoginForm';

const REQUIRED_MESSAGE = 'Both fields are required.';
const TOO_LONG_MESSAGE = 'Username or password is too long.';

function typeCredentials(username, password) {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: /log in/i }));
}

describe('LoginForm - rendering', () => {
  it('renders labelled username and password fields and a Log in button', () => {
    render(<LoginForm onSubmit={jest.fn()} />);

    expect(screen.getByLabelText('Username')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('uses a custom submit label when one is given', () => {
    render(<LoginForm onSubmit={jest.fn()} submitLabel="Continue" />);

    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeInTheDocument();
  });

  it('limits the fields to the maximum username and password lengths', () => {
    render(<LoginForm onSubmit={jest.fn()} />);

    expect(screen.getByLabelText('Username')).toHaveAttribute('maxlength', '128');
    expect(screen.getByLabelText('Password')).toHaveAttribute('maxlength', '256');
  });
});

describe('LoginForm - validation (Requirements 1.3, 1.4)', () => {
  it.each([
    ['both fields are empty', '', ''],
    ['the username is empty', '', 'correct-password'],
    ['the password is empty', 'alice', ''],
    ['both fields are only whitespace', '   ', '   '],
  ])('blocks submission and asks for both fields when %s', (_label, username, password) => {
    const onSubmit = jest.fn();
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials(username, password);
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(REQUIRED_MESSAGE);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['username', 'a'.repeat(129), 'correct-password'],
    ['password', 'alice', 'p'.repeat(257)],
  ])('blocks submission when the %s is too long', (_label, username, password) => {
    const onSubmit = jest.fn();
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials(username, password);
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent(TOO_LONG_MESSAGE);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('accepts a username and password at the maximum lengths', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials('a'.repeat(128), 'p'.repeat(256));
    submit();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });

  it('clears the validation message when a valid form is submitted', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);

    submit();
    expect(screen.getByRole('alert')).toHaveTextContent(REQUIRED_MESSAGE);

    typeCredentials('alice', 'correct-password');
    submit();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });
});

describe('LoginForm - submitting', () => {
  it('calls onSubmit once with the username and password', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials('alice', 'correct-password');
    submit();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('alice', 'correct-password');
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });

  it('passes the values exactly as typed; trimming is left to login()', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials('  alice  ', ' correct-password ');
    submit();

    expect(onSubmit).toHaveBeenCalledWith('  alice  ', ' correct-password ');
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });

  it('does not reload the page: the submit event is cancelled', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);
    typeCredentials('alice', 'correct-password');

    // fireEvent returns false when preventDefault() was called.
    expect(fireEvent.submit(screen.getByRole('button', { name: /log in/i }).closest('form'))).toBe(
      false
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });

  it('disables the fields and button and shows a loading indicator until onSubmit settles', async () => {
    let resolveSubmit;
    const onSubmit = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials('alice', 'correct-password');
    submit();

    expect(screen.getByLabelText('Username')).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    expect(screen.getByRole('button', { name: /log in/i })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');

    resolveSubmit();

    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
    expect(screen.getByLabelText('Username')).toBeEnabled();
    expect(screen.getByLabelText('Password')).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // The values are kept so the user can correct and retry.
    expect(screen.getByLabelText('Username')).toHaveValue('alice');
  });

  it('accepts an onSubmit that returns nothing', async () => {
    const onSubmit = jest.fn();
    render(<LoginForm onSubmit={onSubmit} />);

    typeCredentials('alice', 'correct-password');
    submit();

    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('LoginForm - parent error message', () => {
  it('shows the errorMessage from the parent verbatim in an alert', () => {
    render(<LoginForm onSubmit={jest.fn()} errorMessage="The username or password is invalid." />);

    expect(screen.getByRole('alert')).toHaveTextContent('The username or password is invalid.');
  });

  it('renders no alert when errorMessage is null', () => {
    render(<LoginForm onSubmit={jest.fn()} errorMessage={null} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the local validation message instead of the parent error, then the parent error again once it is valid', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} errorMessage="The username or password is invalid." />);

    submit();
    expect(screen.getByRole('alert')).toHaveTextContent(REQUIRED_MESSAGE);
    expect(screen.queryByText('The username or password is invalid.')).not.toBeInTheDocument();

    typeCredentials('alice', 'correct-password');
    submit();

    expect(screen.getByRole('alert')).toHaveTextContent('The username or password is invalid.');
    await waitFor(() => expect(screen.getByRole('button', { name: /log in/i })).toBeEnabled());
  });
});
