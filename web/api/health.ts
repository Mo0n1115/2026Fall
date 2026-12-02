// GET /api/health → whether the server has the ODsay key (never the key itself).
export function GET(): Response {
  return Response.json({ ok: true, hasKey: Boolean(process.env.ODSAY_API_KEY?.trim()) });
}
