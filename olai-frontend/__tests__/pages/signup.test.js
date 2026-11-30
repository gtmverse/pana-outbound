/**
 * Tests for signup page (aligned with pages/signup.js)
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useRouter } from 'next/router';
import { signIn } from 'next-auth/react';
import Signup from '../../pages/signup';
import apiClient from '../../lib/apiClient';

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
    signup: jest.fn(),
    signupWithInvite: jest.fn(),
    getInviteDetails: jest.fn(),
    requestDomainAccess: jest.fn(),
    suggestCompany: jest.fn(),
    signupEligibility: jest.fn(),
  },
}));

jest.mock('../../lib/authConfig', () => ({
  isSignupPageAllowed: jest.fn(() => true),
  showGoogleAuth: jest.fn(() => false),
  signupRequestExtrasFromQuery: jest.fn(() => ({})),
  rememberPendingPlanSegment: jest.fn(),
  resolvePlanSegmentFromQuery: jest.fn(() => "individual"),
  authWordmark: jest.fn(() => ({
    src: "/images/pana-olai-black.svg",
    alt: "Pana Olai",
  })),
}));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('Signup Page', () => {
  const mockReplace = jest.fn();
  const mockPush = jest.fn();
  const mockRouter = {
    push: mockPush,
    replace: mockReplace,
    query: {},
    isReady: true,
  };

  beforeEach(() => {
    useRouter.mockReturnValue(mockRouter);
    signIn.mockClear();
    apiClient.signup.mockClear();
    mockPush.mockClear();
    mockReplace.mockClear();
  });

  it('should render signup form with core fields', () => {
    render(<Signup />);
    expect(screen.getByPlaceholderText('Full name')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Email')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Company (optional)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Confirm password')).toBeInTheDocument();
    expect(screen.getByText('Create my account')).toBeInTheDocument();
  });

  it('should validate password match', async () => {
    render(<Signup />);

    fireEvent.change(screen.getByPlaceholderText('Full name'), {
      target: { value: 'John Doe' },
    });
    fireEvent.change(screen.getByPlaceholderText('Email'), {
      target: { value: 'john@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm password'), {
      target: { value: 'different' },
    });
    fireEvent.click(screen.getByText('Create my account'));

    await waitFor(() => {
      expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    });

    expect(apiClient.signup).not.toHaveBeenCalled();
  });

  it('should call signup and navigate to onboarding on success', async () => {
    apiClient.signup.mockResolvedValue({
      access: 'access-token',
      refresh: 'refresh-token',
      user: { id: '1', email: 'john@example.com' },
    });
    signIn.mockResolvedValue({ ok: true });

    render(<Signup />);

    fireEvent.change(screen.getByPlaceholderText('Full name'), {
      target: { value: 'John Doe' },
    });
    fireEvent.change(screen.getByPlaceholderText('Email'), {
      target: { value: 'john@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Company (optional)'), {
      target: { value: 'Acme Corp' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByText('Create my account'));

    await waitFor(() => {
      expect(apiClient.signup).toHaveBeenCalledWith({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'password123',
        company_name: 'Acme Corp',
      });
    });

    await waitFor(() => {
      expect(signIn).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/onboarding/');
    });
  });

  it('shows toast when invite details fail to load', async () => {
    const toast = require('react-hot-toast').default;
    useRouter.mockReturnValue({
      ...mockRouter,
      query: { token: 'bad-token' },
    });
    apiClient.getInviteDetails.mockRejectedValue(new Error('Invalid invite'));

    render(<Signup />);

    await waitFor(() => {
      expect(apiClient.getInviteDetails).toHaveBeenCalledWith('bad-token');
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Invalid invite');
    });
  });

  it('shows only the existing-email error when that account already exists', async () => {
    const toast = require('react-hot-toast').default;
    const exists = new Error('A user with this email already exists.');
    exists.status = 409;
    exists.details = {
      code: 'EMAIL_ALREADY_EXISTS',
      error: 'A user with this email already exists.',
      detail: 'A user with this email already exists.',
    };
    apiClient.signup.mockRejectedValue(exists);

    render(<Signup />);
    fireEvent.change(screen.getByPlaceholderText('Full name'), {
      target: { value: 'Arun' },
    });
    fireEvent.change(screen.getByPlaceholderText('Email'), {
      target: { value: 'arunpravin@gridapps.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByText('Create my account'));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'A user with this email already exists.',
      );
    });
    expect(screen.getByText('A user with this email already exists.')).toBeInTheDocument();
    expect(screen.queryByText(/Your team is already on/)).not.toBeInTheDocument();
    expect(screen.queryByText('Request access')).not.toBeInTheDocument();
  });

  it('shows the Events account notice without the team banner', async () => {
    const conflict = new Error('This email is a Pana Outbound account.');
    conflict.status = 409;
    conflict.details = {
      code: 'ACCOUNT_ON_EVENTS',
      error: 'This email is a Pana Outbound account.',
      name: 'Arun',
    };
    apiClient.signup.mockRejectedValue(conflict);

    render(<Signup />);
    fireEvent.change(screen.getByPlaceholderText('Full name'), {
      target: { value: 'Arun' },
    });
    fireEvent.change(screen.getByPlaceholderText('Email'), {
      target: { value: 'arunpravin@gridapps.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByText('Create my account'));

    await waitFor(() => {
      expect(screen.getByText(/this email is a Pana Outbound account/)).toBeInTheDocument();
    });
    expect(screen.queryByText('A user with this email already exists.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Request access and your workspace admin/)).not.toBeInTheDocument();
  });

  it('blocks Olai signup when the domain already has an Events workspace', async () => {
    apiClient.signupEligibility.mockResolvedValue({
      allowed: false,
      workspace_name: 'Acme Corp',
      code: 'DOMAIN_CLAIMED',
    });

    render(<Signup />);

    fireEvent.change(screen.getByPlaceholderText('Email'), {
      target: { value: 'user@acme.com' },
    });
    fireEvent.blur(screen.getByPlaceholderText('Email'));

    await waitFor(() => {
      expect(screen.getByText(/Your team is already on/)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Request access' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign up with a different email address' }),
    ).toBeInTheDocument();
    expect(apiClient.signupEligibility).toHaveBeenCalled();
  });
});
