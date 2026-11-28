export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ routingConfigured: Boolean(process.env.ORS_API_KEY?.trim()) }, { headers: { "Cache-Control": "no-store" } });
}
