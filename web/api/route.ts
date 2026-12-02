import { handleRoute } from '../server/odsayProxy.js';

// Vercel Function (Node.js runtime): GET /api/route?sx=<lng>&sy=<lat>&ex=<lng>&ey=<lat>
export function GET(request: Request): Promise<Response> {
  return handleRoute(request, process.env);
}
