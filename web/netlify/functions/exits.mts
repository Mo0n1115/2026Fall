import { handleExits } from '../../server/transitExtra.js';

// Netlify Function: GET /api/exits?line=<1-8>&station=<name>
export default (request: Request): Promise<Response> => handleExits(request, process.env);

export const config = { path: '/api/exits' };
