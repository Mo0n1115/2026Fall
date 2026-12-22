import { handleLane } from '../../server/laneShape.js';

// Netlify Function: GET /api/lane?obj=<ID:Class:Start:End>[@…] — track/road geometry from ODsay (same key).
export default (request: Request): Promise<Response> => handleLane(request, process.env);

export const config = { path: '/api/lane' };
