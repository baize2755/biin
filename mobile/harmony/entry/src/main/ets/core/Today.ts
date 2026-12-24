import { DataRecord, LedgerError, text } from './LedgerCore';
import { chinaToday } from './ProjectDisplay';

export const BRIEF_API = '/ledger/api/mobile/brief';
export const WEATHER_API = '/ledger/api/mobile/weather';

export interface DailyBrief {
  date: string;
  greeting: string;
  summary: string;
  ai: boolean;
  canAsk: boolean;
}

export interface LocalWeather {
  city: string;
  temperature: number;
  condition: string;
  label: string;
  asOf: string;
}

export function localGreeting(now: number = Date.now()): string {
  const hour = new Date(now + 8 * 3600000).getUTCHours();
  return hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
}

export function dailyBrief(result: DataRecord, day: string = chinaToday()): DailyBrief {
  if (!result || result['date'] !== day || typeof result['greeting'] !== 'string' || typeof result['summary'] !== 'string' ||
    typeof result['ai'] !== 'boolean' || typeof result['canAsk'] !== 'boolean' || !text(result, 'summary').trim() ||
    text(result, 'summary').length > 500 || !text(result, 'greeting').trim() || text(result, 'greeting').length > 32) {
    throw new LedgerError('今日简报暂不可用。', 422);
  }
  return { date: day, greeting: text(result, 'greeting'), summary: text(result, 'summary'),
    ai: result['ai'] === true, canAsk: result['canAsk'] === true };
}

export function cityName(value: string): string {
  const city = value.trim().replace(/市$/, '');
  return /^[\u3400-\u9fff]{2,16}$/.test(city) ? city : '';
}

export function weatherCities(data: DataRecord): string[] {
  if (!data || !Array.isArray(data['cities'])) {
    return [];
  }
  return (data['cities'] as string[]).filter((item: string) => typeof item === 'string' && !!item && cityName(item) === item);
}

export function localWeather(result: DataRecord, city: string): LocalWeather {
  const temperature = result ? result['temperature'] : undefined;
  if (!result || !city || result['city'] !== city || typeof temperature !== 'number' || !Number.isFinite(temperature) ||
    temperature < -100 || temperature > 80 || !['sun', 'cloudy', 'rain', 'snow', 'fog', 'storm'].includes(text(result, 'condition')) ||
    typeof result['label'] !== 'string' || !text(result, 'label').trim() || text(result, 'label').length > 12 ||
    !Number.isFinite(Date.parse(text(result, 'asOf')))) {
    throw new LedgerError('暂时无法读取该城市的天气。', 422);
  }
  return { city: city, temperature: Math.round(temperature), condition: text(result, 'condition'),
    label: text(result, 'label'), asOf: text(result, 'asOf') };
}

// Choose a common arrangement for each group. The native Text adapts within its
// measured cell, so differences in the widths of signs and punctuation are safe.
export function homeMoneyWidth(value: string, size: number): number {
  return Math.ceil(value.length * 0.6 * size);
}

// Both cash figures share a size and leading edge, including on wide devices.
// A figure too long at the minimum readable size can be scrolled horizontally.
export function homeCashSize(width: number, scale: number, received: string, paid: string): number {
  const longest = Math.max(1, received.length, paid.length);
  const fit = Math.floor(width / (0.6 * longest * Math.max(1, scale)));
  return Math.max(20, Math.min(30, fit));
}

export function stackHomeMetrics(width: number, scale: number, values: string[]): boolean {
  const cell = (width - 20) / 2;
  return cell < 6 * 13 * scale || values.some((value: string) => homeMoneyWidth(value, 15) * scale > cell);
}

export interface WeatherPlace {
  city: string;
  lat: number;
  lon: number;
}

export function weatherPlaces(data: DataRecord): WeatherPlace[] {
  const result: WeatherPlace[] = [];
  if (!data || !Array.isArray(data['places'])) {
    return result;
  }
  const cities = weatherCities(data);
  for (const place of data['places'] as DataRecord[]) {
    if (!place) {
      continue;
    }
    const city = place['city'];
    const lat = place['lat'];
    const lon = place['lon'];
    if (typeof city === 'string' && cities.includes(city) &&
      typeof lat === 'number' && Math.abs(lat) <= 90 && typeof lon === 'number' && Math.abs(lon) <= 180) {
      const row: WeatherPlace = { city: city, lat: lat, lon: lon };
      result.push(row);
    }
  }
  return result;
}

export function nearestWeatherCity(latitude: number, longitude: number, places: WeatherPlace[]): string {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return '';
  }
  const radians = Math.PI / 180;
  let nearest = '';
  let limit = 65;
  for (const place of places) {
    const dy = Math.sin((place.lat - latitude) * radians / 2);
    const dx = Math.sin((place.lon - longitude) * radians / 2);
    const arc = dy * dy + dx * dx * Math.cos(latitude * radians) * Math.cos(place.lat * radians);
    const distance = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, arc)));
    if (distance <= limit) {
      nearest = place.city;
      limit = distance;
    }
  }
  return nearest;
}

export const HIDDEN_AMOUNT = '••••';

// Generated reminders can contain amounts alongside dates, counts and titles.
// Keep the date and action visible without putting the amount in the text tree.
export function homeText(value: string, masked: boolean): string {
  if (!masked) {
    return value;
  }
  return value.replace(/(?:[¥￥$]|人民币|CNY|RMB)\s*[-+−]?[\d,，]+(?:\.\d+)?(?:\s*[万亿]?元)?/gi, HIDDEN_AMOUNT)
    .replace(/[-+−]?\d[\d,，]*(?:\.\d+)?\s*[万亿]?元/g, HIDDEN_AMOUNT)
    .replace(/[-+−]?\d[\d,，]*\.\d{2}(?!\d)/g, HIDDEN_AMOUNT);
}
