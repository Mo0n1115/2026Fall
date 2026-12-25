import { handleAuth } from '../../server/auth.js';

// Netlify Function: sign-in (GET login, callback, google, google-callback, me; POST signup, password,
// logout, email, verify, forgot, reset).
export default (request: Request, context?: { waitUntil?(work: Promise<unknown>): void }): Promise<Response> =>
  // Without waitUntil the handler simply waits for the work.
  handleAuth(request, process.env, fetch, typeof context?.waitUntil === 'function' ? (work) => context.waitUntil!(work) : undefined);

export const config = { path: '/api/auth/:action' };
