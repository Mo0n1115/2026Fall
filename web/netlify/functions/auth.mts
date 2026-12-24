import { handleAuth } from '../../server/auth.js';

// Netlify Function: Kakao login (GET login, callback, me; POST logout).
export default (request: Request): Promise<Response> => handleAuth(request, process.env);

export const config = { path: '/api/auth/:action' };
