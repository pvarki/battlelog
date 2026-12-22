import { api, type EventResponse } from "../../api.ts";

/** The outcome of adding or changing a Hallinta record; `message` says why it didn't happen. */
export type SaveResult = { ok: true } | { ok: false; message: string };

export const SAVE_FAILED = "Tallennus epäonnistui";

const errorOf = async (res: { json: () => Promise<unknown> }): Promise<string> => {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" && body.error ? body.error : SAVE_FAILED;
};

/** A Hallinta record to create. */
export type NewRecord = { header: string; type: string; data: Record<string, unknown> };

/** Creates one record. */
export const createRecord = async (event: NewRecord): Promise<SaveResult> => {
  try {
    const res = await api.events.$post({ json: event });
    return res.ok ? { ok: true } : { ok: false, message: await errorOf(res) };
  } catch {
    return { ok: false, message: SAVE_FAILED };
  }
};

/**
 * The record's new `data`, planned from its current version; `error` refuses
 * the change (say, a task now holds the drone).
 */
export type Plan = (
  current: EventResponse,
) => { data: Record<string, unknown> } | { error: string };

/**
 * Changes one record as it is now, not as the list last showed it: reads the
 * latest version, plans on it and saves against that version. A 409 means it
 * changed under us: read and plan once more.
 */
export const editRecord = async (eventId: string, plan: Plan): Promise<SaveResult> => {
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await api.events[":eventId"].$get({ param: { eventId } });
      if (res.status !== 200) return { ok: false, message: SAVE_FAILED };
      const row = await res.json();
      const next = plan(row);
      if ("error" in next) return { ok: false, message: next.error };
      const saved = await api.events[":eventId"].$patch({
        param: { eventId },
        json: { data: next.data, baseId: row.id },
      });
      if (saved.ok) return { ok: true };
      if (saved.status !== 409) return { ok: false, message: await errorOf(saved) };
    }
  } catch {
    // Network failure: fall through.
  }
  return { ok: false, message: SAVE_FAILED };
};
