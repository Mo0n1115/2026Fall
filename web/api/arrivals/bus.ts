import { handleBusArrivals } from '../../server/busArrivals.js';

// Vercel Function: GET /api/arrivals/bus (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleBusArrivals(request, process.env);
