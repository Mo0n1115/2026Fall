import { handleSubwayArrivals } from '../../server/subwayArrivals.js';

// Netlify Function: GET /api/arrivals/subway?station=<역명>
// SEOUL_SUBWAY_API_KEY comes from the site's environment variables (Functions scope).
export default (request: Request): Promise<Response> => handleSubwayArrivals(request, process.env);

export const config = { path: '/api/arrivals/subway' };
