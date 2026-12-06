import { useState, useEffect, useMemo, useRef } from 'react';
import { ComposedChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { TrendingUp, AlertTriangle, CloudRain, Sun, Activity, Loader2, ArrowUpDown, Filter, Search } from 'lucide-react';
import { useRankedVillages, useSeedingStatus } from '../hooks/useRiskData.js';
import DataSourceBanner from '../components/ui/DataSourceBanner.jsx';
import RiskBadge from '../components/ui/RiskBadge.jsx';
import api from '../services/api.js';
import { getRiskLevel } from '../utils/riskLevels.js';

export default function FuturePrediction() {
  const { data: rankedData, isLoading } = useRankedVillages(1000);
  const { data: seedingStatus } = useSeedingStatus();
  
  const [riskFilter, setRiskFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [limit, setLimit] = useState(25);
  const [sortOrder, setSortOrder] = useState('desc');
  
  const riskData = useMemo(() => rankedData?.data || [], [rankedData]);

  // Apply filters and sorting
  const filteredVillages = useMemo(() => {
    let list = [...riskData];
    
    // 1. Risk Filter
    if (riskFilter !== 'All') {
      list = list.filter(v => getRiskLevel(v.riskScore).label === riskFilter);
    }
    
    // 2. Search Filter
    if (searchTerm.trim()) {
      const s = searchTerm.toLowerCase();
      list = list.filter(v => 
        v.name.toLowerCase().includes(s) || 
        v.district?.toLowerCase().includes(s) || 
        v.state?.toLowerCase().includes(s)
      );
    }
    
    // 3. Sort by riskScore
    list.sort((a, b) => {
      const diff = (b.riskScore || 0) - (a.riskScore || 0);
      return sortOrder === 'desc' ? diff : -diff;
    });
    
    // 4. Limit
    if (limit !== 'All') {
      list = list.slice(0, Number(limit));
    }
    
    return list;
  }, [riskData, riskFilter, searchTerm, limit, sortOrder]);

  let dataSource = 'pending';
  if (seedingStatus?.inProgress) dataSource = 'seeding';
  else if (seedingStatus?.dailyJob?.running) dataSource = 'updating';
  else if (riskData.length > 0) dataSource = rankedData?.meta?.isStale ? 'stale' : 'backend';
  else if (seedingStatus?.phase === 'complete' && riskData.length === 0) dataSource = 'stale';
  else if (seedingStatus) dataSource = 'seeding';


  const [forecasts, setForecasts] = useState({});
  const [loadingForecasts, setLoadingForecasts] = useState(false);

  const forecastsRef = useRef(forecasts);
  useEffect(() => { forecastsRef.current = forecasts; }, [forecasts]);

  useEffect(() => {
    if (filteredVillages.length === 0) return;

    let cancelled = false;
    const load = async () => {
      const currentForecasts = forecastsRef.current;
      const missingVillages = filteredVillages.filter(v => v._id && !currentForecasts[v._id]);
      if (missingVillages.length === 0) return;

      setLoadingForecasts(true);
      const villageById = new Map(missingVillages.map(v => [v._id, v]));

      try {
        // Fetch in chunks of 50 via bulk /villages/forecasts endpoint instead of N individual requests
        for (let i = 0; i < missingVillages.length; i += 50) {
          if (cancelled) break;
          const chunk = missingVillages.slice(i, i + 50);
          const idsParam = chunk.map(v => v._id).join(',');
          const res = await api.get('/villages/forecasts', { params: { ids: idsParam } });
          if (cancelled) break;

          const items = res.data?.forecasts || [];
          const chunkMap = {};
          for (const item of items) {
            const v = villageById.get(item.villageId) || item;
            const precipRaw = item.precipitationForecast || [];
            const probRaw = item.probabilityForecast || [];
            const timeRaw = item.forecastDates || Array.from({ length: precipRaw.length }, (_, idx) => {
              const d = new Date(Date.now() + idx * 24 * 60 * 60 * 1000);
              return d.toISOString().split('T')[0];
            });

            const chartData = timeRaw.map((t, idx) => ({
              date: t.slice(5),
              precip: Math.round((precipRaw[idx] || 0) * 10) / 10,
              prob: probRaw[idx] || 0,
            }));

            const totalPrecip = chartData.reduce((s, d) => s + d.precip, 0);
            const avgProb = chartData.reduce((s, d) => s + d.prob, 0) / (chartData.length || 1);
            const dryDays = chartData.filter(d => d.precip < 0.5).length;
            const trend = chartData.slice(8).reduce((s, d) => s + d.precip, 0) > chartData.slice(0, 8).reduce((s, d) => s + d.precip, 0) + 2 ? 'Improving' : 'Stable';

            chunkMap[item.villageId] = {
              village: v,
              chartData,
              summary: {
                totalPrecip: Math.round(totalPrecip * 10) / 10,
                avgProb: Math.round(avgProb),
                dryDays,
                trend,
              },
            };
          }

          if (!cancelled && Object.keys(chunkMap).length > 0) {
            setForecasts(prev => ({ ...prev, ...chunkMap }));
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load bulk forecasts:', err.message);
        }
      } finally {
        if (!cancelled) setLoadingForecasts(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [filteredVillages]);

  if (isLoading && riskData.length === 0) {
    return (
      <div style={{ height: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '20px' }}>
        <Loader2 size={48} className="spinning" style={{ color: 'var(--accent-blue)' }} />
        <p style={{ color: 'var(--text-secondary)', fontWeight: 600, letterSpacing: '1px' }}>INITIALIZING PREDICTIVE MODELS...</p>
      </div>
    );
  }

  return (
    <div className="page-container" style={{ padding: '30px', maxWidth: '1600px', margin: '0 auto', minHeight: '100%' }}>
      <DataSourceBanner dataSource={dataSource} />
      
      {/* Header & Limits */}
      <div className="page-header" style={{ marginBottom: '32px' }}>
        <div className="header-icon-container">
          <Activity size={34} />
        </div>
        <div className="header-text">
          <h1 className="header-title">Simulation Center</h1>
          <p className="header-subtitle">Authentic Open-Meteo hydrological forecasts for 732 districts • AI-driven Preemptive Analysis</p>
        </div>
        
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '12px' }}>
          <button
            onClick={() => setLimit('All')}
            style={{
              padding: '10px 20px', borderRadius: '12px', fontSize: '12px', fontWeight: 800,
              background: limit === 'All' ? 'var(--nav-active-bg)' : 'var(--glass-bg-bright)',
              border: '1px solid',
              borderColor: limit === 'All' ? 'var(--accent-blue)50' : 'var(--divider)',
              color: limit === 'All' ? 'var(--accent-blue)' : 'var(--text-secondary)',
              cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
            }}
            className="hover-glow"
          >
            VIEW ALL
          </button>
          {[100, 50, 25].map(n => (
            <button
              key={n}
              onClick={() => setLimit(n)}
              style={{
                padding: '10px 20px', borderRadius: '12px', fontSize: '12px', fontWeight: 800,
                background: limit === n ? 'var(--nav-active-bg)' : 'var(--glass-bg-bright)',
                border: '1px solid',
                borderColor: limit === n ? 'var(--accent-blue)50' : 'var(--divider)',
                color: limit === n ? 'var(--accent-blue)' : 'var(--text-secondary)',
                cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
              }}
              className="hover-glow"
            >
              TOP {n}
            </button>
          ))}
        </div>
      </div>
      
      {/* Search and Command Bar */}
      <div className="filter-row" style={{ display: 'flex', gap: '20px', marginBottom: '32px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', left: '20px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
          <input 
            type="text"
            placeholder="Search regional simulations..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              width: '100%', padding: '16px 20px 16px 52px', borderRadius: '18px',
              background: 'var(--glass-bg-bright)', border: '1px solid var(--divider)',
              color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500,
              boxShadow: 'var(--glass-shadow)', outline: 'none', transition: 'all 0.3s'
            }}
            className="search-input"
          />
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {['Extreme', 'Severe', 'Moderate', 'Normal', 'All'].map(level => {
            const isActive = riskFilter === level;
            const config = getRiskLevel(level === 'All' ? 0 : level === 'Extreme' ? 90 : level === 'Severe' ? 70 : level === 'Moderate' ? 40 : 10);
            return (
              <button
                key={level}
                onClick={() => setRiskFilter(level)}
                style={{
                  padding: '12px 20px', borderRadius: '14px', fontSize: '11px', fontWeight: 800,
                  background: isActive ? config.color + '15' : 'var(--glass-bg-bright)',
                  border: '1px solid',
                  borderColor: isActive ? config.color + '40' : 'var(--divider)',
                  color: isActive ? config.color : 'var(--text-secondary)',
                  cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: '8px',
                  letterSpacing: '1px', textTransform: 'uppercase'
                }}
                className="hover-glow"
              >
                {level}
              </button>
            );
          })}
          <div style={{ width: '1px', height: '24px', background: 'var(--divider)', margin: '0 10px', alignSelf: 'center' }} />
          <button 
            onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
            style={{ 
              display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 20px', 
              borderRadius: '14px', background: 'var(--nav-active-bg)', border: '1px solid var(--accent-blue)30',
              color: 'var(--accent-blue)', fontSize: '11px', fontWeight: 800, cursor: 'pointer',
              letterSpacing: '1px', textTransform: 'uppercase'
            }}
            className="hover-glow"
          >
            <ArrowUpDown size={14} />
            {sortOrder === 'desc' ? 'DESC' : 'ASC'}
          </button>
        </div>
      </div>

      {/* Legend for Charts */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '16px', marginBottom: '24px', paddingRight: '12px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontWeight: 700, color: 'var(--text-tertiary)' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent-blue)' }} /> PRECIP (MM)
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontWeight: 700, color: 'var(--text-tertiary)' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#8b5cf6' }} /> PROB (%)
        </span>
      </div>

      {loadingForecasts && filteredVillages.length > 0 && Object.keys(forecasts).length === 0 && (
        <div style={{ padding: '60px', textAlign: 'center' }}>
          <Loader2 size={32} className="spinning" style={{ color: 'var(--accent-blue)', margin: '0 auto 16px' }} />
          <p style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>Syncing Forecast Data...</p>
        </div>
      )}

      {filteredVillages.length === 0 && !isLoading && (
        <div className="glass-card" style={{ padding: '80px', textAlign: 'center', borderRadius: '24px' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'var(--glass-bg-bright)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
            <Filter size={32} style={{ color: 'var(--text-tertiary)' }} />
          </div>
          <h2 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>No Districts Match Filter</h2>
          <p style={{ color: 'var(--text-tertiary)' }}>Try adjusting your risk threshold or expanding the search limit.</p>
        </div>
      )}

      <div className="prediction-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))', gap: '24px' }}>
        {filteredVillages.map((village, idx) => {
          const forecast = forecasts[village._id];
          if (!forecast) return (
            <div key={village._id || idx} className="glass-card" style={{ height: '420px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', borderRadius: '24px', opacity: 0.7, padding: '24px', textAlign: 'center' }}>
              {loadingForecasts ? (
                <Loader2 size={24} className="spinning" style={{ color: 'var(--text-tertiary)' }} />
              ) : (
                <>
                  <AlertTriangle size={24} style={{ color: 'var(--text-tertiary)' }} />
                  <p style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>{village.name}</p>
                  <p style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>Forecast telemetry unavailable</p>
                </>
              )}
            </div>
          );
          
          const { chartData, summary } = forecast;
          const isCritical = summary.dryDays > 10 || village.riskScore > 85;
          
          let alertColor = 'var(--accent-green)';
          let alertText = 'Stable Forecast';
          let alertBg = 'rgba(16, 185, 129, 0.1)';
          if (summary.dryDays > 12) { alertColor = 'var(--accent-red)'; alertText = 'Extreme Dry Spell'; alertBg = 'rgba(239, 68, 68, 0.1)'; }
          else if (summary.dryDays > 8) { alertColor = 'var(--accent-amber)'; alertText = 'Extended Dry Period'; alertBg = 'rgba(245, 158, 11, 0.1)'; }
          else if (summary.avgProb < 25) { alertColor = 'var(--accent-blue)'; alertText = 'Low Rainfall Prob'; alertBg = 'rgba(59, 130, 246, 0.1)'; }
          
          return (
            <div key={village._id} className="glass-card hover-glow" style={{ padding: '28px', display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden', borderRadius: '24px', transition: 'all 0.4s ease' }}>
              {isCritical && <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '4px', background: 'var(--accent-red)', boxShadow: '0 2px 10px var(--accent-red)40' }} />}
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
                <div>
                  <h3 className="section-header" style={{ marginBottom: '6px', fontSize: '20px', fontWeight: 800 }}>{village.name}</h3>
                  <p className="caption-text" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{village.district || 'Region'}, {village.state}</p>
                </div>
                <RiskBadge score={village.riskScore} />
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--divider)', padding: '16px', borderRadius: '16px' }}>
                  <p className="card-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)', marginBottom: '6px', fontSize: '11px' }}><CloudRain size={14} /> TOTAL PRECIP</p>
                  <p className="data-value" style={{ fontSize: '22px', fontWeight: 900 }}>{summary.totalPrecip}<span style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginLeft: '4px' }}>mm</span></p>
                </div>
                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--divider)', padding: '16px', borderRadius: '16px' }}>
                  <p className="card-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)', marginBottom: '6px', fontSize: '11px' }}><Sun size={14} /> DRY DAYS</p>
                  <p className="data-value" style={{ fontSize: '22px', fontWeight: 900, color: summary.dryDays > 10 ? 'var(--accent-red)' : 'var(--text-primary)' }}>{summary.dryDays}<span style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginLeft: '4px' }}>/16</span></p>
                </div>
              </div>
              
              <div style={{ height: '160px', width: '100%', marginBottom: '24px', borderRadius: '12px', overflow: 'hidden' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 10, right: 0, bottom: 0, left: -20 }}>
                    <defs>
                      <linearGradient id={`precip-${idx}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--accent-blue)" stopOpacity={0.4}/>
                        <stop offset="95%" stopColor="var(--accent-blue)" stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id={`prob-${idx}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.2}/>
                        <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="date" tick={{ fill: 'var(--text-tertiary)', fontSize: 10, fontWeight: 600 }} axisLine={false} tickLine={false} interval={2} />
                    <YAxis yAxisId="left" tick={{ fill: 'var(--text-tertiary)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="right" orientation="right" domain={[0, 100]} hide />
                    <Tooltip 
                      contentStyle={{ 
                        background: 'var(--glass-bg-bright)', 
                        border: '1px solid var(--glass-border)', 
                        backdropFilter: 'blur(16px)', 
                        borderRadius: '12px',
                        color: 'var(--text-primary)'
                      }}
                      itemStyle={{ fontWeight: 700, color: 'var(--text-primary)' }}
                      cursor={{ stroke: 'var(--accent-blue)', strokeOpacity: 0.2, strokeWidth: 2 }}
                    />
                    <Area yAxisId="left" type="monotone" dataKey="precip" stroke="var(--accent-blue)" strokeWidth={3} fillOpacity={1} fill={`url(#precip-${idx})`} />
                    <Area yAxisId="right" type="monotone" dataKey="prob" stroke="#8b5cf6" strokeWidth={2} fillOpacity={1} fill={`url(#prob-${idx})`} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              
                <div style={{ 
                  display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', 
                  borderRadius: '12px', fontSize: '11px', fontWeight: 800, color: alertColor, 
                  background: alertBg, border: `1px solid ${alertColor}30`, textTransform: 'uppercase', letterSpacing: '0.5px',
                  width: '100%', justifyContent: 'center'
                }}>
                  {summary.dryDays > 10 ? <AlertTriangle size={14} /> : <TrendingUp size={14} />}
                  {alertText}
                </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
