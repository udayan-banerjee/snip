/** Words that can never be codes or custom names, because the app's own pages and API use them. */
const RESERVED = new Set([
  'shorten', 'stats', 'aliases', 'health', 'assets', 'api', 'admin', 'app',
  'favicon', 'robots', 'index', 'login', 'new',
]);

export function isReserved(value) {
  return RESERVED.has(value.toLowerCase());
}
