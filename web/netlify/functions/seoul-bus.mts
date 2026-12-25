import { handleSeoulBus } from '../../server/seoulBus.js';

// Netlify Function: GET /api/seoul-bus?op=station|bus|route&id=<number>, the second way to Seoul's bus service
export default (request: Request): Promise<Response> => handleSeoulBus(request, process.env);

export const config = { path: '/api/seoul-bus' };
