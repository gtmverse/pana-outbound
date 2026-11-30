/**
 * Timezone utility functions for formatting dates and times in user's timezone
 */

/**
 * Format a date/time string in the user's timezone
 * @param {string|Date} dateTime - The date/time to format
 * @param {string} timezone - The timezone to use (e.g., 'America/New_York', 'UTC')
 * @param {object} options - Intl.DateTimeFormat options
 * @returns {string} Formatted date/time string
 */
export function formatInTimezone(dateTime, timezone = 'UTC', options = {}) {
  try {
    const date = typeof dateTime === 'string' ? new Date(dateTime) : dateTime;
    
    const defaultOptions = {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      ...options,
    };

    return new Intl.DateTimeFormat('en-US', {
      ...defaultOptions,
      timeZone: timezone,
    }).format(date);
  } catch (error) {
    console.error('Error formatting date in timezone:', error);
    return dateTime.toString();
  }
}

/**
 * Format just the date in the user's timezone
 * @param {string|Date} dateTime - The date to format
 * @param {string} timezone - The timezone to use
 * @returns {string} Formatted date string
 */
export function formatDateInTimezone(dateTime, timezone = 'UTC') {
  return formatInTimezone(dateTime, timezone, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZoneName: undefined,
  });
}

/**
 * Format just the time in the user's timezone
 * @param {string|Date} dateTime - The time to format
 * @param {string} timezone - The timezone to use
 * @returns {string} Formatted time string
 */
export function formatTimeInTimezone(dateTime, timezone = 'UTC') {
  return formatInTimezone(dateTime, timezone, {
    year: undefined,
    month: undefined,
    day: undefined,
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

/**
 * Get the current time in a specific timezone
 * @param {string} timezone - The timezone to use
 * @returns {Date} Current date/time
 */
export function getCurrentTimeInTimezone(timezone = 'UTC') {
  const now = new Date();
  return new Date(now.toLocaleString('en-US', { timeZone: timezone }));
}

/**
 * Convert a date from one timezone to another
 * @param {string|Date} dateTime - The date/time to convert
 * @param {string} fromTimezone - Source timezone
 * @param {string} toTimezone - Target timezone
 * @returns {string} ISO string in target timezone
 */
export function convertTimezone(dateTime, fromTimezone, toTimezone) {
  try {
    const date = typeof dateTime === 'string' ? new Date(dateTime) : dateTime;
    
    // Format in target timezone
    const formatted = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: toTimezone,
    }).format(date);
    
    return formatted;
  } catch (error) {
    console.error('Error converting timezone:', error);
    return dateTime.toString();
  }
}

/**
 * Get timezone offset in hours
 * @param {string} timezone - The timezone to check
 * @returns {string} Offset string (e.g., '+05:30', '-08:00')
 */
export function getTimezoneOffset(timezone = 'UTC') {
  try {
    const date = new Date();
    const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
    const tzDate = new Date(date.toLocaleString('en-US', { timeZone: timezone }));
    const offset = (tzDate - utcDate) / (1000 * 60); // offset in minutes
    
    const hours = Math.floor(Math.abs(offset) / 60);
    const minutes = Math.abs(offset) % 60;
    const sign = offset >= 0 ? '+' : '-';
    
    return `${sign}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  } catch (error) {
    console.error('Error getting timezone offset:', error);
    return '+00:00';
  }
}

/**
 * Check if a timezone is valid
 * @param {string} timezone - The timezone to validate
 * @returns {boolean} Whether the timezone is valid
 */
export function isValidTimezone(timezone) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Format event date range in user's timezone
 * @param {string|Date} startDate - Event start date
 * @param {string|Date} endDate - Event end date
 * @param {string} timezone - The timezone to use
 * @returns {string} Formatted date range
 */
export function formatEventDateRange(startDate, endDate, timezone = 'UTC') {
  try {
    const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
    const end = typeof endDate === 'string' ? new Date(endDate) : endDate;
    
    const sameDay = start.toDateString() === end.toDateString();
    
    if (sameDay) {
      const dateStr = formatDateInTimezone(start, timezone);
      const startTime = formatTimeInTimezone(start, timezone);
      const endTime = formatTimeInTimezone(end, timezone);
      return `${dateStr}, ${startTime} - ${endTime}`;
    } else {
      const startStr = formatInTimezone(start, timezone);
      const endStr = formatInTimezone(end, timezone);
      return `${startStr} - ${endStr}`;
    }
  } catch (error) {
    console.error('Error formatting event date range:', error);
    return `${startDate} - ${endDate}`;
  }
}
