import { expect, test } from "vitest";
import { row, team } from "../drone-shared/fixtures.ts";
import { resourceTable } from "./resources.ts";

const stocked = (nimi: string, tila: string, kalusto: Record<string, number>, more = {}) => {
  const t = team(nimi, tila, []);
  return { ...t, data: { ...(t.data as object), kalusto, ...more } };
};

test("a column per team by name, a row per resource by kind and name, with totals", () => {
  const mavic = row({ type: "form-drone", header: "Mavic", data: { nimi: "Mavic" } });
  const fpv = row({ type: "form-drone", header: "FPV", data: { malli: "FPV" } });
  const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
  const pg7 = row({ type: "form-drone-munition", header: "PG-7", data: { nimi: "PG-7" } });
  const t10 = stocked("T10", "Lepo", { [mavic.eventId]: 2, [pg7.eventId]: 3 });
  const t2 = stocked("T2", "vapaa", { [mavic.eventId]: 1, [km10.eventId]: 4 });
  const t1 = stocked("T1", "lennossa", {}, { tehtava: { eventId: "t", label: "Silta" } });
  const { columns, groups } = resourceTable([mavic, km10, pg7, fpv], [t10, t2, t1]);
  expect(columns).toEqual([
    { eventId: t1.eventId, name: "T1", state: "tehtävällä", task: "Silta" },
    { eventId: t2.eventId, name: "T2", state: "vapaa", task: undefined },
    { eventId: t10.eventId, name: "T10", state: "ei käytettävissä", task: undefined },
  ]);
  expect(groups).toEqual([
    {
      tyyppi: "form-drone",
      rows: [
        // No team holds one: listed, every cell empty, total 0.
        { eventId: fpv.eventId, label: "FPV", counts: [undefined, undefined, undefined], total: 0 },
        { eventId: mavic.eventId, label: "Mavic", counts: [undefined, 1, 2], total: 3 },
      ],
    },
    {
      tyyppi: "form-drone-spool",
      rows: [
        { eventId: km10.eventId, label: "10 km", counts: [undefined, 4, undefined], total: 4 },
      ],
    },
    {
      tyyppi: "form-drone-munition",
      rows: [{ eventId: pg7.eventId, label: "PG-7", counts: [undefined, undefined, 3], total: 3 }],
    },
    { tyyppi: "form-drone-fuze", rows: [] },
  ]);
});
