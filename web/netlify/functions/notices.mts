import { handleNotices } from '../../server/notices.js';

// Netlify Function: GET /api/notices
export default (request: Request): Promise<Response> => handleNotices(request, process.env);

export const config = { path: '/api/notices' };
