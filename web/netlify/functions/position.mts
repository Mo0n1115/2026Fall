import { handleSubwayPosition } from '../../server/subwayPosition.js';

// Netlify Function: GET /api/position/subway?line=<호선명>  (e.g. 2호선, 수인분당선)
export default (request: Request): Promise<Response> => handleSubwayPosition(request, process.env);

export const config = { path: '/api/position/subway' };
