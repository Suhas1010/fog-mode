import { istDate, validDate } from './railradar.js';

// Representative station-area coordinates for the documented winter fog corridors.
const STATIONS: Record<string, { name: string; latitude: number; longitude: number }> = {
  NDLS: { name: 'New Delhi', latitude: 28.64177, longitude: 77.22027 },
  PNBE: { name: 'Patna', latitude: 25.60315, longitude: 85.13735 },
  LKO: { name: 'Lucknow', latitude: 26.83007, longitude: 80.92448 },
  PRYJ: { name: 'Prayagraj', latitude: 25.44572, longitude: 81.82639 },
  AII: { name: 'Ajmer', latitude: 26.457197, longitude: 74.63792 },
  ASR: { name: 'Amritsar', latitude: 31.633, longitude: 74.8671 },
  CNB: { name: 'Kanpur', latitude: 26.454617, longitude: 80.350559 },
  DDU: { name: 'Deen Dayal Upadhyaya Junction', latitude: 25.2788, longitude: 83.11974 },
};

export type WeatherLocation = {
  station: string;
  name: string;
  minimumVisibilityMeters: number | null;
  lowestVisibilityTime: string | null;
  fogForecastHours: number;
};

export type WeatherContext = {
  source: 'Open-Meteo';
  date: string;
  status: 'available' | 'partial' | 'unavailable';
  locations: WeatherLocation[];
  note: string;
};

const NOTE = 'Station-area model forecasts for the travel date. Fog and low visibility can affect rail journeys, but these forecasts do not establish the cause or duration of a train delay.';
const cache = new Map<string, { at: number; result: WeatherContext }>();

export async function getWeatherContext(origin: string, destination: string, date: string, fetcher = fetch): Promise<WeatherContext> {
  const unavailable: WeatherContext = {source:'Open-Meteo',date,status:'unavailable',locations:[],note:NOTE};
  const stations = [...new Set([origin, destination])].filter(code => Object.hasOwn(STATIONS, code));
  const today = istDate(new Date().toISOString());
  if (!validDate(date) || date < today || Date.parse(date) - Date.parse(today) > 6 * 86_400_000 || stations.length === 0) return unavailable;

  const key = `${stations.join(',')}:${date}`;
  const previous = cache.get(key);
  if (previous && Date.now() - previous.at < 30 * 60_000) return previous.result;

  const places = stations.map(code => STATIONS[code]);
  const params = new URLSearchParams({
    latitude: places.map(place => place.latitude).join(','),
    longitude: places.map(place => place.longitude).join(','),
    hourly: 'visibility,weather_code', timezone: 'Asia/Kolkata', start_date: date, end_date: date,
  });
  try {
    const response = await fetcher(`https://api.open-meteo.com/v1/forecast?${params}`, {signal: AbortSignal.timeout(6500)});
    if (!response.ok) return unavailable;
    const raw = await response.json();
    const forecasts = Array.isArray(raw) ? raw : [raw];
    const locations = stations.flatMap((station, index) => {
      const hourly = forecasts[index]?.hourly;
      if (!Array.isArray(hourly?.time) || !hourly.time.length) return [];
      const observations = hourly.time.map((time: string, hour: number) => ({
        time, visibility: hourly.visibility?.[hour], weatherCode: hourly.weather_code?.[hour],
      })).filter(item => typeof item.time === 'string' && item.time.startsWith(date));
      const validVisibility = observations.filter(item => Number.isFinite(item.visibility) && item.visibility >= 0);
      const lowest = validVisibility.reduce((minimum, item) => !minimum || item.visibility < minimum.visibility ? item : minimum, null);
      if (!lowest && !observations.some(item => Number.isFinite(item.weatherCode))) return [];
      return [{station, name: places[index].name, minimumVisibilityMeters: lowest ? Math.round(lowest.visibility) : null,
        lowestVisibilityTime: lowest?.time ? `${lowest.time}:00+05:30` : null,
        fogForecastHours: observations.filter(item => [45,48].includes(item.weatherCode)).length}];
    });
    const result: WeatherContext = {source:'Open-Meteo',date,status:locations.length === 2?'available':locations.length?'partial':'unavailable',locations,note:NOTE};
    cache.set(key, {at: Date.now(), result});
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return result;
  } catch {
    return unavailable;
  }
}
