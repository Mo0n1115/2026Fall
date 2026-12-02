import { handleBusArrivals } from '../../server/busArrivals.js';

// Netlify Function: GET /api/arrivals/bus?arsId=<5-digit Seoul stop number>
// DATA_GO_KR_API_KEY (data.go.kr decoding key) comes from the site's environment variables.
export default (request: Request): Promise<Response> => handleBusArrivals(request, process.env);

export const config = { path: '/api/arrivals/bus' };
