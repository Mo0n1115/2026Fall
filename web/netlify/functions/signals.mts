import { handleSignals } from '../../server/signals.js';

// Netlify Function: GET /api/signals?lat=<lat>&lng=<lng>[&radius=300]
// Pedestrian signal states and remaining time at intersections near the point (reference only).
export default (request: Request): Promise<Response> => handleSignals(request, process.env);

export const config = { path: '/api/signals' };
