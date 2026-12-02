// Netlify Function: GET /api/health → whether the ODsay key is configured (never the key itself).
export default (): Response => Response.json({ ok: true, hasKey: Boolean(process.env.ODSAY_API_KEY?.trim()) });

export const config = { path: '/api/health' };
