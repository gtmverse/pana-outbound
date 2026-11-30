/**
 * Tests for login page
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useRouter } from 'next/router';
import { signIn } from 'next-auth/react';
import Login from '../../pages/login';

jest.mock('next/router', () => ({
  useRouter: jest.fn(),
}));

jest.mock('next-auth/react', () => ({
  signIn: jest.fn(),
  signOut: jest.fn(),
  useSession: jest.fn(() => ({ data: null, status: 'unauthenticated' })),
}));

jest.mock('../../lib/apiClient', () => ({
  __esModule: true,
  default: {
    getMe: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('Login Page', () => {
  const mockPush = jest.fn();
  const mockRouter = {
    push: mockPush,
    query: {},
  };

  beforeEach(() => {
    useRouter.mockReturnValue(mockRouter);
    signIn.mockClear();
    mockPush.mockClear();
  });

  it('should render login form', () => {
    render(<Login />);
    expect(screen.getByPlaceholderText('Email Address')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
  });

  it('should call signIn on form submit and redirect after success', async () => {
    const mockReplace = jest.fn();
    const orig = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...orig, replace: mockReplace },
    });

    signIn.mockResolvedValue({ ok: true });

    render(<Login />);

    const emailInput = screen.getByPlaceholderText('Email Address');
    const passwordInput = screen.getByPlaceholderText('Password');
    const submitButton = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } });
    fireEvent.change(passwordInput, { target: { value: 'password123' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith('credentials', {
        email: 'test@example.com',
        password: 'password123',
        redirect: false,
      });
    });
    await waitFor(() => {
      // Login uses full-page navigation with optional callbackUrl/next query redirect
      expect(mockReplace).toHaveBeenCalledWith('/');
    });

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: orig,
    });
  });

  it('should show error on failed login', async () => {
    signIn.mockResolvedValue({ ok: false, error: 'Invalid credentials' });
    const toast = require('react-hot-toast').default;

    render(<Login />);

    const emailInput = screen.getByPlaceholderText('Email Address');
    const passwordInput = screen.getByPlaceholderText('Password');
    const submitButton = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } });
    fireEvent.change(passwordInput, { target: { value: 'wrongpassword' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });
    expect(screen.getByText('Invalid credentials')).toBeInTheDocument();
  });

  it('shows a retry popup when the application fails to respond', async () => {
    signIn.mockResolvedValue({
      ok: false,
      error: 'Application failed to respond',
    });
    const toast = require('react-hot-toast').default;

    render(<Login />);

    fireEvent.change(screen.getByPlaceholderText('Email Address'), {
      target: { value: 'yash@mathiverse.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Something went wrong. Please try again.',
      );
    });
    expect(
      screen.queryByText('Application failed to respond'),
    ).not.toBeInTheDocument();
  });
});

