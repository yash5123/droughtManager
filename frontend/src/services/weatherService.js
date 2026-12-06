/**
 * Weather Service - Thin Backend Wrapper
 *
 * All risk computation happens on the backend via the daily weather job.
 * This service provides wrappers for detail and historical weather endpoints.
 */

import api from './api.js';

/**
 * Fetch full risk detail for a single village.
 * Returns village info + latest risk breakdown + precipitation history.
 */
export async function fetchVillageDetail(villageId) {
  const res = await api.get(`/villages/${villageId}/detail`);
  return res.data;
}

/**
 * Fetch historical weather data for a village (7/30 days from DailyWeatherCache,
 * or longer horizons such as 90 days from SimulationCache).
 */
export async function fetchHistoricalWeather(villageId, days = 30) {
  try {
    const params = days > 30 ? { days } : undefined;
    const res = await api.get(`/weather/archive/${villageId}`, { params });
    return { data: res.data, dataSource: res.data?.source || 'cache' };
  } catch (err) {
    console.error('Failed to fetch historical weather:', err.message);
    return { data: null, dataSource: 'error' };
  }
}
