import { handleRoute } from '../../server/odsayProxy.js';

// Netlify Function: GET /api/route?sx=<lng>&sy=<lat>&ex=<lng>&ey=<lat>
// ODSAY_API_KEY comes from the site's environment variables (Functions scope) and never reaches the browser.
export default (request: Request): Promise<Response> => handleRoute(request, process.env);

export const config = { path: '/api/route' };
