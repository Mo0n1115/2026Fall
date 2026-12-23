import { handleSubwayPosition } from '../../server/subwayPosition.js';

// Vercel Function: GET /api/position/subway (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleSubwayPosition(request, process.env);
