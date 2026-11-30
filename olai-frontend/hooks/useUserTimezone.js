/**
 * Hook to get and use the current user's timezone preference
 */
import { useMemo } from 'react';
import useSWR from 'swr';
import apiClient from '@/lib/apiClient';
import {
  formatInTimezone,
  formatDateInTimezone,
  formatTimeInTimezone,
  formatEventDateRange,
  getTimezoneOffset,
} from '@/lib/timezoneUtils';

/**
 * Custom hook to access user's timezone and formatting utilities
 * @returns {object} Object containing timezone and formatting functions
 */
export function useUserTimezone() {
  const { data: userData } = useSWR('user-profile', () => apiClient.getMe(), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });

  const timezone = userData?.user?.timezone || 'UTC';

  // Memoize formatting functions with the user's timezone
  const formatters = useMemo(() => ({
    /**
     * Format a date/time in user's timezone
     * @param {string|Date} dateTime - The date/time to format
     * @param {object} options - Optional Intl.DateTimeFormat options
     */
    formatDateTime: (dateTime, options) => formatInTimezone(dateTime, timezone, options),

    /**
     * Format just the date in user's timezone
     * @param {string|Date} dateTime - The date to format
     */
    formatDate: (dateTime) => formatDateInTimezone(dateTime, timezone),

    /**
     * Format just the time in user's timezone
     * @param {string|Date} dateTime - The time to format
     */
    formatTime: (dateTime) => formatTimeInTimezone(dateTime, timezone),

    /**
     * Format an event date range in user's timezone
     * @param {string|Date} startDate - Event start date
     * @param {string|Date} endDate - Event end date
     */
    formatEventRange: (startDate, endDate) => formatEventDateRange(startDate, endDate, timezone),

    /**
     * Get the timezone offset
     */
    getOffset: () => getTimezoneOffset(timezone),
  }), [timezone]);

  return {
    timezone,
    ...formatters,
  };
}

/**
 * Hook to format a specific date/time in user's timezone
 * @param {string|Date} dateTime - The date/time to format
 * @param {object} options - Optional formatting options
 * @returns {string} Formatted date/time string
 */
export function useFormattedDateTime(dateTime, options = {}) {
  const { formatDateTime } = useUserTimezone();
  
  return useMemo(() => {
    if (!dateTime) return '';
    return formatDateTime(dateTime, options);
  }, [dateTime, formatDateTime, options]);
}

/**
 * Hook to format a date range in user's timezone
 * @param {string|Date} startDate - Start date
 * @param {string|Date} endDate - End date
 * @returns {string} Formatted date range string
 */
export function useFormattedDateRange(startDate, endDate) {
  const { formatEventRange } = useUserTimezone();
  
  return useMemo(() => {
    if (!startDate || !endDate) return '';
    return formatEventRange(startDate, endDate);
  }, [startDate, endDate, formatEventRange]);
}

export default useUserTimezone;
