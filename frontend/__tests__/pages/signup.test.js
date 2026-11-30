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
    expect(screen.getByPlaceholderText('Enter your full name')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Work Email')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Company name')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Confirm Password')).toBeInTheDocument();
    expect(screen.getByText('Create Account')).toBeInTheDocument();
  });

  it('should validate password match', async () => {
    render(<Signup />);

    fireEvent.change(screen.getByPlaceholderText('Enter your full name'), {
      target: { value: 'John Doe' },
    });
    fireEvent.change(screen.getByPlaceholderText('Work Email'), {
      target: { value: 'john@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm Password'), {
      target: { value: 'different' },
    });
    fireEvent.click(screen.getByText('Create Account'));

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

    fireEvent.change(screen.getByPlaceholderText('Enter your full name'), {
      target: { value: 'John Doe' },
    });
    fireEvent.change(screen.getByPlaceholderText('Work Email'), {
      target: { value: 'john@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Company name'), {
      target: { value: 'Acme Corp' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByText('Create Account'));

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

  it('shows only the existing-email error when signup says the email exists', async () => {
    const toast = require('react-hot-toast').default;
    const exists = new Error('A user with this email already exists.');
    exists.status = 409;
    exists.details = {
      code: 'EMAIL_ALREADY_EXISTS',
      error: 'A user with this email already exists.',
    };
    apiClient.signup.mockRejectedValue(exists);

    render(<Signup />);
    fireEvent.change(screen.getByPlaceholderText('Enter your full name'), {
      target: { value: 'Arun' },
    });
    fireEvent.change(screen.getByPlaceholderText('Work Email'), {
      target: { value: 'arunpravin@gridapps.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Company name'), {
      target: { value: 'Gridapps' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByPlaceholderText('Confirm Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByText('Create Account'));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'A user with this email already exists.',
      );
    });
    expect(screen.queryByText(/Your team is already on/)).not.toBeInTheDocument();
  });

  it('shows domain-block UI when signupEligibility returns blocked on email blur', async () => {
    apiClient.signupEligibility.mockResolvedValue({
      allowed: false,
      workspace_name: 'Acme Corp',
      code: 'DOMAIN_CLAIMED',
    });

    render(<Signup />);

    fireEvent.change(screen.getByPlaceholderText('Work Email'), {
      target: { value: 'user@acme.com' },
    });
    fireEvent.blur(screen.getByPlaceholderText('Work Email'));

    await waitFor(() => {
      expect(apiClient.signupEligibility).toHaveBeenCalledWith({
        email: 'user@acme.com',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Your team is already on/)).toBeInTheDocument();
      expect(screen.getByText(/Acme Corp/)).toBeInTheDocument();
    });
  });
});
