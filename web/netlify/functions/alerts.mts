import { handleAlerts, handleTick } from '../../server/alerts.js';

// Netlify Function: /api/alerts, ride alerts of a device; POST /api/alerts/tick looks at the rides that are due
export default (request: Request): Promise<Response> =>
  new URL(request.url).pathname.endsWith('/tick') ? handleTick(request, process.env) : handleAlerts(request, process.env);

export const config = { path: ['/api/alerts', '/api/alerts/tick'] };
