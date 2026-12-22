import type { EventResponse } from "../../api.ts";
import { heldBy } from "../drone-shared/hallinta.ts";
import { type TeamState, teamState } from "../drone-shared/model.ts";
import { resourceName, STOCK_TYPES, type StockType, teamStock } from "../drone-shared/stock.ts";

type Resource = Pick<EventResponse, "eventId" | "type" | "header" | "data">;

/** A team's column: its name, state, and the task that holds it, if any. */
export type TeamColumn = { eventId: string; name: string; state: TeamState; task?: string };

/** One equipment row: each team's count (undefined for none) and the total. */
export type EquipmentRow = {
  eventId: string;
  label: string;
  counts: (number | undefined)[];
  total: number;
};

/** The rows of one kind, under its heading; a kind with no records has none. */
export type EquipmentGroup = { tyyppi: StockType; rows: EquipmentRow[] };

const byName = (a: string, b: string) => a.localeCompare(b, "fi", { numeric: true });

/**
 * Resurssit as a table: a column per team (by name), a row per drone type,
 * spool length, munition and fuze (by kind, then name), each cell that team's
 * count. Every resource is listed, also one no team holds. `teams` and
 * `resources` are the live, not deleted, records.
 */
export const resourceTable = (
  resources: Resource[],
  teams: Pick<EventResponse, "eventId" | "header" | "data">[],
): { columns: TeamColumn[]; groups: EquipmentGroup[] } => {
  const sorted = teams.slice().sort((a, b) => byName(a.header, b.header));
  const columns = sorted.map((t): TeamColumn => ({
    eventId: t.eventId,
    name: t.header,
    state: teamState(t),
    task: heldBy(t)?.label,
  }));
  const stocks = sorted.map((t) => teamStock(t));
  const groups = STOCK_TYPES.map((tyyppi): EquipmentGroup => ({
    tyyppi,
    rows: resources
      .filter((r) => r.type === tyyppi)
      .map((r): EquipmentRow => {
        const counts = stocks.map((s) => s.get(r.eventId));
        const total = counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
        return { eventId: r.eventId, label: resourceName(r), counts, total };
      })
      .sort((a, b) => byName(a.label, b.label)),
  }));
  return { columns, groups };
};
