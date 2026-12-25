import { handleAuth } from '../../server/auth.js';

// Netlify Function: sign-in (GET login, callback, google, google-callback, me; POST signup, password,
// logout, email, verify, forgot, reset).
export default (request: Request, context: { waitUntil(work: Promise<unknown>): void }): Promise<Response> =>
  handleAuth(request, process.env, fetch, (work) => context.waitUntil(work));

export const config = { path: '/api/auth/:action' };
