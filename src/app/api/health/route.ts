import { pool } from "@/db";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const result = await pool.query(
      "SELECT EXISTS (SELECT 1 FROM worker_health WHERE seen>now()-interval '45 seconds') AS worker, EXISTS(SELECT 1 FROM staff WHERE enabled AND '*'=ANY(access)) AS admin, (SELECT id FROM invoices LIMIT 1) AS probe",
    );
    if (result.rows[0].worker && result.rows[0].admin)
      return Response.json({ ok: true });
  } catch {}
  return Response.json({ ok: false }, { status: 503 });
}
