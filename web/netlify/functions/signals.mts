import { handleSignals } from '../../server/signals.js';

// Netlify Function: GET /api/signals?lat=<lat>&lng=<lng>[&radius=300]
// Pedestrian signal states and remaining time at intersections near the point (reference only).
// Keys: DATA_GO_KR_API_KEY (intersection locations, Ulsan signals), TDATA_API_KEY (Seoul signals).
export default (request: Request): Promise<Response> => handleSignals(request, process.env);

export const config = { path: '/api/signals' };
