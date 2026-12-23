import { handleWalk } from '../server/walkPath.js';

// Vercel Function: GET /api/walk (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleWalk(request, process.env);
