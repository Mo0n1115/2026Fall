import { handleRoute } from '../server/odsayProxy.js';

// Vercel Function: GET /api/route (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleRoute(request, process.env);
