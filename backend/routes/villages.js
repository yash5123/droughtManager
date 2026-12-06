import express from 'express';
import mongoose from 'mongoose';
import Village from '../models/Village.js';
import DroughtRisk from '../models/DroughtRisk.js';
import authMiddleware from '../middleware/auth.js';
import { seedingProgress } from '../jobs/seedDistricts.js';
import { dailyJobStatus, computeRiskScore } from '../jobs/dailyWeatherJob.js';
import { getArchiveWeather, getForecastWeather } from '../services/weatherCacheService.js';

const router = express.Router();

/**
 * GET /api/villages/ranked?limit=50
 * Primary endpoint: returns top N districts sorted by latest riskScore descending.
 * Aggregates the latest DroughtRisk per village and joins with Village data.
 */
router.get('/ranked', async (req, res) => {
  try {
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit) || 50));
    
    const pipeline = [
      {
        $lookup: {
          from: 'droughtrisks',
          let: { villageId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$village', '$$villageId'] } } },
            { $sort: { date: -1 } },
            { $limit: 1 }
          ],
          as: 'latestRisk'
        }
      },
      {
        $addFields: {
          riskRecord: { $arrayElemAt: ['$latestRisk', 0] }
        }
      },
      {
        $project: {
          _id: 1,
          name: 1,
          district: 1,
          state: 1,
          population: 1,
          lat: 1,
          lon: 1,
          historicalAvgAnnualRainfall_mm: 1,
          riskScore: { $ifNull: ['$riskRecord.riskScore', 0] },
          riskLevel: { $ifNull: ['$riskRecord.riskLevel', 'Normal'] },
          rainfallDeficit: { $ifNull: ['$riskRecord.rainfallDeficit', 0] },
          soilMoistureDepletion: { $ifNull: ['$riskRecord.soilMoistureDepletion', 0] },
          populationDemandGap: { $ifNull: ['$riskRecord.populationDemandGap', 0] },
          totalPrecipitation30d_mm: { $ifNull: ['$riskRecord.totalPrecipitation30d_mm', 0] },
          avgSoilMoisturePct: {
            $cond: {
              if: { $isNumber: '$riskRecord.metricsSnapshot.soilMoistureFrac' },
              then: { $multiply: ['$riskRecord.metricsSnapshot.soilMoistureFrac', 100] },
              else: { $ifNull: ['$riskRecord.avgSoilMoisturePct', 0] }
            }
          },
          date: '$riskRecord.date',
          metricsSnapshot: '$riskRecord.metricsSnapshot'
        }
      },
      { $sort: { riskScore: -1, name: 1 } },
      { $limit: limit }
    ];
    
    const results = await Village.aggregate(pipeline);
    const totalVillages = await Village.countDocuments();
    
    // Include metadata about data freshness
    const latestDate = results.length > 0 ? results[0].date : null;
    const hoursOld = latestDate ? (Date.now() - new Date(latestDate).getTime()) / (1000 * 60 * 60) : null;
    
    res.json({
      data: results,
      meta: {
        total: totalVillages,
        latestDate,
        hoursOld: hoursOld != null ? Math.round(hoursOld * 10) / 10 : null,
        isStale: hoursOld != null ? hoursOld > 48 : true,
        dailyJobRunning: dailyJobStatus.running,
        lastJobSuccess: dailyJobStatus.lastSuccess
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/villages/forecasts
 * Returns bulk forecast data for multiple villages (or specific comma-separated ?ids=).
 */
router.get('/forecasts', async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const rawIds = typeof req.query.ids === 'string' && req.query.ids.trim()
      ? req.query.ids.split(',').map(id => id.trim()).filter(id => mongoose.Types.ObjectId.isValid(id)).slice(0, 100)
      : null;

    const matchStage = {
      geocodingStatus: { $ne: 'failed' },
      lat: { $ne: null },
      lon: { $ne: null },
      ...(rawIds && rawIds.length > 0 ? { _id: { $in: rawIds.map(id => new mongoose.Types.ObjectId(id)) } } : {}),
    };

    const villages = await Village.aggregate([
      { $match: matchStage },
      {
        $lookup: {
          from: 'droughtrisks',
          let: { villageId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$village', '$$villageId'] } } },
            { $sort: { date: -1 } },
            { $limit: 1 }
          ],
          as: 'latestRisk'
        }
      },
      {
        $addFields: {
          riskRecord: { $arrayElemAt: ['$latestRisk', 0] }
        }
      },
      {
        $project: {
          _id: 1,
          name: 1,
          state: 1,
          district: 1,
          lat: 1,
          lon: 1,
          population: 1,
          riskScore: { $ifNull: ['$riskRecord.riskScore', 0] },
          riskLevel: { $ifNull: ['$riskRecord.riskLevel', 'Normal'] }
        }
      },
      { $sort: { riskScore: -1, name: 1 } },
      ...(rawIds && rawIds.length > 0 ? [] : [{ $limit: limit }])
    ]);

    const forecasts = await Promise.all(
      villages.map(async (village) => {
        try {
          const forecast = await getForecastWeather(
            village._id,
            village.lat,
            village.lon
          );
          return {
            villageId: village._id,
            name: village.name,
            state: village.state,
            district: village.district,
            riskScore: village.riskScore,
            riskLevel: village.riskLevel,
            population: village.population,
            lat: village.lat,
            lon: village.lon,
            precipitationForecast: forecast.daily?.precipitation_sum || [],
            probabilityForecast: forecast.daily?.precipitation_probability_max || [],
            forecastDates: forecast.daily?.time || [],
            totalPrecip16d_mm: forecast.totalPrecip16d_mm,
            dryDaysCount: forecast.dryDaysCount,
            source: forecast.source
          };
        } catch (err) {
          console.warn(`[Forecasts] Failed for ${village.name}: ${err.message}`);
          return null;
        }
      })
    );

    const validForecasts = forecasts.filter(Boolean);
    res.json({
      count: validForecasts.length,
      cacheDate: new Date().toISOString().split('T')[0],
      forecasts: validForecasts
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/villages/seeding-status
 * Returns current progress of the one-time seeding job.
 */
router.get('/seeding-status', (req, res) => {
  const totalGeocoded = seedingProgress.geocodedCount + seedingProgress.failedGeocode;
  const totalBaselined = seedingProgress.baselinedCount + seedingProgress.failedBaseline;
  
  res.json({
    ...seedingProgress,
    totalProcessedGeocode: totalGeocoded,
    totalProcessedBaseline: totalBaselined,
    dailyJob: {
      running: dailyJobStatus.running,
      lastRun: dailyJobStatus.lastRun,
      lastSuccess: dailyJobStatus.lastSuccess,
      processedCount: dailyJobStatus.processedCount,
      totalToProcess: dailyJobStatus.totalToProcess,
      currentDistrict: dailyJobStatus.currentDistrict
    }
  });
});

/**
 * GET /api/villages/:id/detail
 * Full risk breakdown for a single district including precipitation history.
 */
router.get('/:id/detail', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid village ID' });
    }
    // Step 1 - Fetch the village
    const village = await Village.findById(req.params.id).lean();
    if (!village) return res.status(404).json({ error: 'Village not found' });
    if (village.lat == null || village.lon == null) {
      return res.status(400).json({ error: 'Village coordinates are not available yet' });
    }
    
    // Step 2 - Get weather from cache (fast, <50ms DB hit)
    const weather = await getArchiveWeather(village._id, village.lat, village.lon);
    
    // Step 3 - Run live recalculation using the exported computeRiskScore
    const liveResult = await computeRiskScore(village, weather);
    
    // Step 4 - Fetch last 7 days of risk history
    const riskHistory = await DroughtRisk.find({ village: village._id })
      .sort({ date: -1 })
      .limit(7)
      .lean();
    
    // Step 6 - Return a combined response
    res.json({
      village,
      liveScore: liveResult.riskScore,
      liveAudit: { ...liveResult.metricsSnapshot, ...liveResult.metricsSnapshotAdditions },
      cachedScore: riskHistory[0]?.riskScore ?? null,
      cachedAudit: riskHistory[0]?.metricsSnapshot ?? null,
      riskHistory,
      precipitationArray: weather.daily?.precipitation_sum || riskHistory[0]?.precipitationArray || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/villages/search?q=term (MUST be above /:id routes to avoid Express matching 'search' as an id)
router.get('/search', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q) return res.json([]);

    const safePattern = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const villages = await Village.find({
      $or: [
        { name: { $regex: safePattern, $options: 'i' } },
        { district: { $regex: safePattern, $options: 'i' } },
        { state: { $regex: safePattern, $options: 'i' } }
      ]
    }).lean();
    res.json(villages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/villages - all villages (for map, search, etc.)
router.get('/', async (req, res) => {
  try {
    const villages = await Village.find().lean();
    res.json(villages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/villages/:id/calculate - Force real-time risk re-computation (protected)
router.post('/:id/calculate', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid village ID' });
    }
    const village = await Village.findById(req.params.id);
    if (!village) return res.status(404).json({ error: 'Village not found' });
    if (village.lat == null || village.lon == null) {
      return res.status(400).json({ error: 'Village coordinates are not available yet' });
    }
    
    const weather = await getArchiveWeather(village._id, village.lat, village.lon);
    const risk = await computeRiskScore(village, weather);
    
    // Save the new real data (UTC midnight to match dailyWeatherJob)
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    
    const updated = await DroughtRisk.findOneAndUpdate(
      { village: village._id, date: today },
      {
        $set: {
          riskScore: risk.riskScore,
          riskLevel: risk.riskLevel,
          rainfallDeficit: risk.rainfallDeficit,
          soilMoistureDepletion: risk.soilMoistureDepletion,
          populationDemandGap: risk.populationDemandGap,
          totalPrecipitation30d_mm: weather.totalPrecipitation30d_mm ?? 0,
          avgSoilMoisturePct: weather.avgSoilMoistureFrac != null
            ? Math.round(weather.avgSoilMoistureFrac * 1000) / 10
            : 0,
          precipitationArray: weather.daily?.precipitation_sum || [],
          metricsSnapshot: {
            ...risk.metricsSnapshot,
            ...risk.metricsSnapshotAdditions
          }
        }
      },
      { upsert: true, new: true }
    );
    
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
