/**
 * React hook for authenticated API calls with React Query
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '../lib/apiClient';

/**
 * Hook for authenticated GET requests
 */
export function useAuthFetch(queryKey, url, options = {}) {
  return useQuery({
    queryKey,
    queryFn: () => apiClient.fetch(url, { method: 'GET' }),
    enabled: options.enabled !== false,
    ...options,
  });
}

/**
 * Hook for authenticated POST/PUT/DELETE requests
 */
export function useAuthMutation(mutationFn, options = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data) => mutationFn(data),
    onSuccess: (data, variables, context) => {
      if (options.onSuccess) {
        options.onSuccess(data, variables, context);
      }
      // Invalidate relevant queries
      if (options.invalidateQueries) {
        queryClient.invalidateQueries({ queryKey: options.invalidateQueries });
      }
    },
    onError: (error, variables, context) => {
      if (options.onError) {
        options.onError(error, variables, context);
      }
    },
    ...options,
  });
}

/**
 * Hook to fetch current user
 */
export function useMe() {
  return useAuthFetch(['users'], '/users/');
}

