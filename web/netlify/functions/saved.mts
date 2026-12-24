import { handleSaved } from '../../server/auth.js';

// Netlify Function: the signed-in user's saved routes (GET, POST, DELETE /api/saved).
export default (request: Request): Promise<Response> => handleSaved(request, process.env);

export const config = { path: '/api/saved' };
