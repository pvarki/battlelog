import { pool } from "./client.ts";
import type { StreamEvent } from "./schema.ts";

/**
 * True when the local compose DB answers. Integration suites skip with a
 * warning when it's down — except in CI, where silent skips would let the
 * whole DB-backed suite pass vacuously, so we fail instead.
 */
export const checkDbUp = async (suite: string): Promise<boolean> => {
  const up = await pool.query("select 1").then(
    () => true,
    () => false,
  );
  if (!up) {
    if (process.env.CI || process.env.REQUIRE_DB === "1" || process.env.REQUIRE_DB === "true")
      throw new Error(`${suite}: database required (docker compose up -d db)`);
    console.warn(`${suite} skipped: database not reachable`);
  }
  return up;
};

export const makeEventRow = (id: string, streamPosition: bigint): StreamEvent => ({
  id,
  streamPosition,
  eventId: id,
  diaryNumber: null,
  updateFor: null,
  createdBy: "stream-test",
  updatedBy: null,
  createdAt: new Date(0),
  eventTime: null,
  header: `row ${id}`,
  tags: null,
  hcoeDomains: null,
  admiraltyReliability: null,
  admiraltyAccuracy: null,
  location: null,
  locationPoint: null,
  inputSource: null,
  sourceUri: null,
  type: null,
  data: null,
});
