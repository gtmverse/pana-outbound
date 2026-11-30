/**
 * Tests for API client token refresh behaviour (aligned with lib/apiClient.js)
 */
import apiClient from '../apiClient';

global.fetch = jest.fn();

describe('ApiClient', () => {
  beforeEach(() => {
    fetch.mockReset();
    apiClient.clearAccessTokenCache();
  });

  describe('token refresh', () => {
    it('retries once when session returns a new access token after 401', async () => {
      const oldToken = 'old-access-token';
      const newToken = 'new-access-token';

      fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          status: 401,
          ok: false,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: newToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: 'success' }),
        });

      const result = await apiClient.fetch('/test');

      expect(fetch).toHaveBeenCalledTimes(4);
      expect(result.data).toBe('success');
    });

    it('redirects to login when refresh path still returns 401 and session is expired', async () => {
      const mockReplace = jest.fn();
      const loc = { pathname: '/' };
      Object.defineProperty(loc, 'href', {
        configurable: true,
        writable: true,
        value: '',
      });
      loc.replace = mockReplace;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: loc,
      });

      const oldToken = 'old-access-token';

      fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          status: 401,
          ok: false,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            error: 'RefreshAccessTokenError',
          }),
        });

      await expect(apiClient.fetch('/test')).rejects.toThrow(
        'Session expired. Please login again.',
      );

      expect(mockReplace).toHaveBeenCalledWith('/login');
    });

    it('does not force logout when 401 refresh returns the same access token', async () => {
      const mockReplace = jest.fn();
      const loc = { pathname: '/' };
      Object.defineProperty(loc, 'href', {
        configurable: true,
        writable: true,
        value: '',
      });
      loc.replace = mockReplace;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: loc,
      });

      const oldToken = 'old-access-token';

      fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          status: 401,
          ok: false,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            accessToken: oldToken,
            refreshToken: 'refresh-token',
          }),
        });

      await expect(apiClient.fetch('/test')).rejects.toThrow(
        'Authentication required',
      );

      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('does not redirect to login on transient 401 without expired session', async () => {
      const mockReplace = jest.fn();
      const loc = { pathname: '/' };
      Object.defineProperty(loc, 'href', {
        configurable: true,
        writable: true,
        value: '',
      });
      loc.replace = mockReplace;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: loc,
      });

      fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })
        .mockResolvedValueOnce({
          status: 401,
          ok: false,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        });

      await expect(apiClient.fetch('/test')).rejects.toThrow(
        'Authentication required',
      );

      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  describe('signup', () => {
    it('should call signup endpoint with correct data', async () => {
      const signupData = {
        name: 'John Doe',
        email: 'john@example.com',
        password: 'password123',
      };

      fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            access: 'access-token',
            refresh: 'refresh-token',
            user: signupData,
          }),
        });

      await apiClient.signup(signupData);

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/auth/signup/'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(signupData),
        }),
      );
    });
  });
});
