import { handleLane } from '../server/laneShape.js';

// Vercel Function: GET /api/lane (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleLane(request, process.env);
