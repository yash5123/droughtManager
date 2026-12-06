import express from 'express';
import mongoose from 'mongoose';
import authMiddleware from '../middleware/auth.js';
import { runDailyWeatherJob, dailyJobStatus } from '../jobs/dailyWeatherJob.js';
import { getForecastWeather, getSimulationWeather, getArchiveWeather } from '../services/weatherCacheService.js';
import Village from '../models/Village.js';

const router = express.Router();

/**
 * GET /api/weather/forecasts/:villageId
 * Cache-first 16-day forecast.
 */
router.get('/forecasts/:villageId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.villageId)) {
      return res.status(400).json({ error: 'Invalid village ID' });
    }
    const village = await Village.findById(req.params.villageId);
    if (!village) return res.status(404).json({ error: 'Village not found' });
    if (village.lat == null || village.lon == null) {
      return res.status(400).json({ error: 'Village coordinates are not available yet' });
    }

    const forecast = await getForecastWeather(village._id, village.lat, village.lon);
    res.json(forecast);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/weather/simulate
 * Cache-first simulation data fetcher.
 */
router.post('/simulate', async (req, res) => {
  try {
    const lat = Number(req.body.lat);
    const lon = Number(req.body.lon);
    const timeHorizonDays = Math.min(365, Math.max(1, parseInt(req.body.timeHorizonDays, 10) || 30));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: 'Valid numeric lat (-90..90) and lon (-180..180) are required' });
    }

    const data = await getSimulationWeather(lat, lon, timeHorizonDays);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/weather/archive/:villageId?days=30
 * Cache-first historical data (30-day DailyWeatherCache, or up to 365-day SimulationCache).
 */
router.get('/archive/:villageId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.villageId)) {
      return res.status(400).json({ error: 'Invalid village ID' });
    }
    const village = await Village.findById(req.params.villageId);
    if (!village) return res.status(404).json({ error: 'Village not found' });
    if (village.lat == null || village.lon == null) {
      return res.status(400).json({ error: 'Village coordinates are not available yet' });
    }

    const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
    if (days <= 31) {
      const archive = await getArchiveWeather(village._id, village.lat, village.lon);
      return res.json(archive);
    }

    const sim = await getSimulationWeather(village.lat, village.lon, days);
    const precipitationArray = sim.precipitationArray || [];
    const soilMoistureArray = sim.soilMoistureArray || [];
    const dayCount = precipitationArray.length || days;
    const validSM = soilMoistureArray.filter(v => v != null && Number.isFinite(v));

    res.json({
      daily: {
        time: Array.from({ length: dayCount }, (_, i) => {
          const d = new Date(Date.now() - (dayCount - 1 - i) * 24 * 60 * 60 * 1000);
          return d.toISOString().split('T')[0];
        }),
        precipitation_sum: precipitationArray,
        soil_moisture_0_to_7cm_mean: soilMoistureArray,
      },
      totalPrecipitation30d_mm: precipitationArray.slice(-30).reduce((a, b) => a + (b || 0), 0),
      avgSoilMoistureFrac: validSM.length > 0 ? validSM.reduce((a, b) => a + b, 0) / validSM.length : null,
      source: sim.source,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/weather/trigger-daily-job
 * Manually triggers the daily weather fetch + risk scoring job.
 * Returns immediately with job status.
 */
router.post('/trigger-daily-job', authMiddleware, async (req, res) => {
  if (dailyJobStatus.running) {
    return res.json({ message: 'Daily job already running', status: dailyJobStatus });
  }
  
  // Fire and forget - don't block the response
  runDailyWeatherJob().catch(err => console.error('[API] Daily job trigger error:', err));
  
  res.json({
    message: 'Daily weather job triggered',
    status: dailyJobStatus
  });
});

/**
 * GET /api/weather/job-status
 * Returns current status of the daily weather job.
 */
router.get('/job-status', (req, res) => {
  res.json(dailyJobStatus);
});

/**
 * GET /api/weather/cache-status
 * Returns cache statistics.
 */
router.get('/cache-status', async (req, res) => {
  try {
    const { DailyWeatherCache, ForecastCache, SimulationCache } = await import('../models/WeatherCache.js');
    const [daily, forecast, sim] = await Promise.all([
      DailyWeatherCache.countDocuments(),
      ForecastCache.countDocuments(),
      SimulationCache.countDocuments()
    ]);
    res.json({
      dailyRecords: daily,
      forecastRecords: forecast,
      simulationRecords: sim,
      lastUpdate: dailyJobStatus.lastSuccess
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


export default router;
