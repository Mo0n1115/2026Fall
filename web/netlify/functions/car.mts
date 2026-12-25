import { handleCar } from '../../server/carBalance.js';

// Netlify Function: POST /api/car, one of the less crowded cars, shared out among the people who ask
export default (request: Request): Promise<Response> => handleCar(request, process.env);

export const config = { path: '/api/car' };
