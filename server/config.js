import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, '..', 'data');

// All settings come from environment variables, with safe defaults.
export default {
  port: Number(process.env.PORT) || 3000,
  // Localhost by default. If you deploy behind a reverse proxy / platform,
  // set HOST to whatever that platform documents.
  host: process.env.HOST || '127.0.0.1',
  dataSource: process.env.DATA_SOURCE || 'json',
  // The single source of truth for products and prices (until you move to a database).
  catalogPath: process.env.CATALOG_PATH || path.join(DATA, 'catalog.json'),
  quotesPath: process.env.QUOTES_PATH || path.join(DATA, 'quotes.json'),
  publicDir: path.join(__dirname, '..', 'public'),
  // Editing and saved quotes need a PIN (4+ characters). Not set = read-only site.
  adminPin: process.env.ADMIN_PIN || '',
  // Keeps logins valid across restarts. If unset, a random one is used (log in again after a restart).
  sessionSecret: process.env.SESSION_SECRET || '',
  sessionDays: Number(process.env.SESSION_DAYS) || 30,
};
