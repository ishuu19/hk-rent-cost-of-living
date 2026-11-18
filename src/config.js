// Central configuration. Values here are defaults; override with environment variables (.env).
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const CONFIG = {
  spreadsheetId: process.env.SHEET_ID || '1HaD1TKymcWaBkZpvP46HO8Ay1DHqHIKWZc_0euifz0I',
  // Path to the Google service-account JSON key (share the sheet with its client_email as Editor).
  googleKeyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(ROOT, 'secrets', 'service-account.json'),
  dbPath: process.env.DB_PATH || path.join(ROOT, 'data', 'homefinder.db'),
  rawDir: path.join(ROOT, 'data', 'raw'),
  timeZone: 'Asia/Hong_Kong',
  userAgent: process.env.SCRAPER_UA ||
    'HKHomeFinderBot/0.1 (personal research; contact: set SCRAPER_CONTACT in .env)',
  minDelayMs: Number(process.env.MIN_DELAY_MS || 1200), // per host, plus jitter
  maxPagesPerSite: Number(process.env.MAX_PAGES || 40),
  inactiveAfterMissedRuns: 2,
  newWindowHours: 24,
};

// The 18 official District Council districts.
export const DISTRICTS = [
  'Central and Western', 'Wan Chai', 'Eastern', 'Southern',
  'Yau Tsim Mong', 'Sham Shui Po', 'Kowloon City', 'Wong Tai Sin', 'Kwun Tong',
  'Kwai Tsing', 'Tsuen Wan', 'Tuen Mun', 'Yuen Long', 'North', 'Tai Po', 'Sha Tin', 'Sai Kung', 'Islands',
];
