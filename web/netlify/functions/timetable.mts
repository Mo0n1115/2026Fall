import { handleTimetable } from '../../server/transitExtra.js';

// Netlify Function: GET /api/timetable?station=<name> or ?stationId=&day=&dir=
export default (request: Request): Promise<Response> => handleTimetable(request, process.env);

export const config = { path: '/api/timetable' };
