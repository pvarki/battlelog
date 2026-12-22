import type { EventResponse } from "../../api.ts";
import { dataOf, DRONE_TYPE } from "./model.ts";
import type { Plan } from "./records.ts";
import { type Allocation, taskKit, teamStock } from "./stock.ts";

/**
 * Menetetty kalusto: what of the gear a task took the team lost, typed at the
 * report or the cancel. It is saved on the task (`data.menetetty`, the same
 * shape as `kalusto`, amounts > 0 only) and taken off the team's stock.
 */

/** Where the team says what it lost: the report after a flight, or a cancel before one. */
export type LossStep = "report" | "cancel";

/**
 * What each line starts at. After a flight the spools, munitions and fuzes it
 * took are used up and the drones came back; a cancelled task never flew
 * (it can't be cancelled once Lennossa), so it starts at none lost.
 */
export const lossDefaults = (kit: Allocation[], step: LossStep): Record<string, number> =>
  Object.fromEntries(
    kit.map((a) => [a.eventId, step === "report" && a.tyyppi !== DRONE_TYPE ? a.maara : 0]),
  );

/**
 * The amounts typed, checked against what the task took: the losses to save
 * (more than none only) and an error per line that is not a whole number
 * from 0 to the amount taken.
 */
export const planLoss = (
  kit: Allocation[],
  amounts: Record<string, string | number>,
): { menetetty: Allocation[]; errors: Record<string, string> } => {
  const menetetty: Allocation[] = [];
  const errors: Record<string, string> = {};
  for (const a of kit) {
    const s = String(amounts[a.eventId] ?? "").trim();
    if (!s || s === "0") continue;
    const n = Number(s);
    if (!Number.isInteger(n) || n < 0) errors[a.eventId] = "Kokonaisluku";
    else if (n > a.maara) errors[a.eventId] = `Enintään ${a.maara}`;
    else menetetty.push({ ...a, maara: n });
  }
  return { menetetty, errors };
};

/**
 * Losses that don't fit the task's own gear: a line it didn't take, of
 * another kind, or more than it took. Undefined when they all fit.
 */
export const lossMismatch = (
  task: Pick<EventResponse, "data">,
  menetetty: Allocation[],
): string | undefined => {
  const kit = taskKit(task);
  const wrong = menetetty.filter((l) => {
    const taken = kit.find((a) => a.eventId === l.eventId);
    return (
      !taken ||
      taken.tyyppi !== l.tyyppi ||
      !Number.isInteger(l.maara) ||
      l.maara < 1 ||
      l.maara > taken.maara
    );
  });
  return wrong.length
    ? `Menetetty ei vastaa tehtävän kalustoa (${wrong.map((l) => l.label).join(", ")})`
    : undefined;
};

/** The task's stored losses (`data.menetetty`). */
export const taskLosses = (task: Pick<EventResponse, "data">): Allocation[] =>
  taskKit({ data: { kalusto: dataOf(task).menetetty } });

/** "1 × Mavic 3T, 2 × PG-7"; empty for none. */
export const lossText = (task: Pick<EventResponse, "data">): string =>
  taskLosses(task)
    .map((a) => `${a.maara} × ${a.label}`)
    .join(", ");

/** The team's counts of the lost items as read before the report: what the decrement expects. */
export const expectedCounts = (
  team: Pick<EventResponse, "data">,
  menetetty: Allocation[],
): Record<string, number> => {
  const stock = teamStock(team);
  return Object.fromEntries(menetetty.map((l) => [l.eventId, stock.get(l.eventId) ?? 0]));
};

export const stockChanged = (team: string) =>
  `${team}: kalusto muuttui toisaalla. Tarkista tiimin kalusto ja raportoi uudelleen.`;

/**
 * Takes the losses off the team's stock, planned on its current version.
 * Refused, with nothing written, when any lost item's count is no longer
 * `expected`, the count runAction read just before the save: the stock
 * changed in between (also on a 409 re-plan). It does not see changes made
 * before that read; a second report of the same task is stopped by the
 * task's own version check instead (runAction). A count that reaches 0 leaves
 * the stock.
 */
export const decrementStock =
  (menetetty: Allocation[], expected: Record<string, number>): Plan =>
  (current) => {
    const stock = teamStock(current);
    if (menetetty.some((l) => (stock.get(l.eventId) ?? 0) !== expected[l.eventId]))
      return { error: stockChanged(current.header) };
    const short = menetetty.filter((l) => l.maara > (stock.get(l.eventId) ?? 0));
    if (short.length)
      return {
        error: `${current.header}: kalustoa ei ole näin paljon (${short
          .map((l) => `${l.label} ${stock.get(l.eventId) ?? 0} / ${l.maara}`)
          .join(", ")})`,
      };
    const kalusto = Object.fromEntries(stock);
    for (const l of menetetty) {
      const left = (stock.get(l.eventId) ?? 0) - l.maara;
      if (left > 0) kalusto[l.eventId] = left;
      else delete kalusto[l.eventId];
    }
    return { data: { ...dataOf(current), kalusto } };
  };

/** Puts the losses back on the team's stock: the rollback of a decrement whose report wasn't saved. */
export const restoreStock =
  (menetetty: Allocation[]): Plan =>
  (current) => {
    const kalusto = Object.fromEntries(teamStock(current));
    for (const l of menetetty) kalusto[l.eventId] = (kalusto[l.eventId] ?? 0) + l.maara;
    return { data: { ...dataOf(current), kalusto } };
  };
