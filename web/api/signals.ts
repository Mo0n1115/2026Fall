import { handleSignals } from '../server/signals.js';

// Vercel Function: GET /api/signals (same handler as netlify/functions; keys come from project environment variables).
export const GET = (request: Request): Promise<Response> => handleSignals(request, process.env);
