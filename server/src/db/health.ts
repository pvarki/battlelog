import type { Handler } from "hono";
import { pool } from "./client.ts";

const healthQuery = {
  text: `SELECT to_regclass('public.events') IS NOT NULL
               AND to_regclass('public.event_stream') IS NOT NULL
               AND to_regclass('public.dashboards') IS NOT NULL
               AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS healthy`,
  query_timeout: 3000,
};

export const productHealth: Handler = async (c) => {
  try {
    const result = await pool.query<{ healthy: boolean }>(healthQuery);
    if (result.rows[0]?.healthy) return c.json({ healthy: true });
  } catch {
    // RM includes this response in its service status. Keep connection details private.
  }
  return c.json({ healthy: false }, 503);
};
