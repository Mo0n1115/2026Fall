import { handleAuth } from '../../server/auth.js';

// Netlify Function: sign-in (GET login, callback, google, google-callback, me; POST signup, password, logout).
export default (request: Request): Promise<Response> => handleAuth(request, process.env);

export const config = { path: '/api/auth/:action' };
