import { handleSubwayArrivals } from '../../server/subwayArrivals.js';

// Vercel Function: GET /api/arrivals/subway (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleSubwayArrivals(request, process.env);
