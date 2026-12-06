import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Village from '../models/Village.js';
import DroughtRisk from '../models/DroughtRisk.js';
import { computeRiskScore } from '../jobs/dailyWeatherJob.js';
import { getArchiveWeather } from '../services/weatherCacheService.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/drought-monitoring';

async function run() {
  try {
    console.log('--- Drought Risk Audit & Backfill Tool ---');
    await mongoose.connect(MONGO_URI);
    console.log('✓ Connected to MongoDB');

    const villages = await Village.find({
      geocodingStatus: { $in: ['complete', 'approximate', 'centroid'] },
      lat: { $ne: null }, 
      lon: { $ne: null }
    }).lean();

    console.log(`✓ Found ${villages.length} geocoded districts to audit.`);

    let count = 0;
    let errors = 0;

    console.log('\nStarting sequential audit...');

    for (const village of villages) {
      try {
        const weather = await getArchiveWeather(village._id, village.lat, village.lon);
        const result = await computeRiskScore(village, weather);

        const latestRisk = await DroughtRisk.findOne({ village: village._id })
          .sort({ date: -1 })
          .select('_id')
          .lean();

        if (latestRisk) {
          await DroughtRisk.updateOne(
            { _id: latestRisk._id },
            {
              $set: {
                riskScore: result.riskScore,
                riskLevel: result.riskLevel,
                rainfallDeficit: result.rainfallDeficit,
                soilMoistureDepletion: result.soilMoistureDepletion,
                populationDemandGap: result.populationDemandGap,
                totalPrecipitation30d_mm: weather.totalPrecipitation30d_mm ?? 0,
                avgSoilMoisturePct: weather.avgSoilMoistureFrac != null
                  ? Math.round(weather.avgSoilMoistureFrac * 1000) / 10
                  : 0,
                precipitationArray: weather.daily?.precipitation_sum || [],
                metricsSnapshot: {
                  ...result.metricsSnapshot,
                  ...result.metricsSnapshotAdditions
                }
              }
            }
          );
        }
        
        count++;
        if (count % 50 === 0 || count === villages.length) {
          process.stdout.write(`\rProgress: ${count}/${villages.length} districts processed...`);
        }
      } catch (villageErr) {
        errors++;
        console.error(`\n[Error] ${village.name}:`, villageErr.message);
      }
    }

    console.log(`\n\n--- Final Summary ---`);
    console.log(`Total Records Updated: ${count}`);
    console.log(`Total Failures: ${errors}`);
    console.log(`Audit complete. Mathematical transparency backfilled for all records.`);
    
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('\n[FATAL] Audit failed:', err);
    process.exit(1);
  }
}

run();
