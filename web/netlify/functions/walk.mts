import { handleWalk } from '../../server/walkPath.js';

// Netlify Function: GET /api/walk?loc=<sx,sy,ex,ey>[@…] — real walking geometry from ODsay (same key).
export default (request: Request): Promise<Response> => handleWalk(request, process.env);

export const config = { path: '/api/walk' };
