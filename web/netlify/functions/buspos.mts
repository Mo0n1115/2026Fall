import { handleBusPosition } from '../../server/transitExtra.js';

// Netlify Function: GET /api/buspos?vehId=<bus id>
export default (request: Request): Promise<Response> => handleBusPosition(request, process.env);

export const config = { path: '/api/buspos' };
