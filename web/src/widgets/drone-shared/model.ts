/**
 * The drone workflow's records, shared by the drone-* widgets. Not a widget
 * itself (no widget.ts), so the registry glob skips this folder.
 *
 * One task moves HQ → TOC → Pair as one event chain, through buttons only:
 * Pyyntö → Kohdistettu → Valmis lähtöön → Lennossa → Raportoitu, or Peruttu.
 *
 * Task — type `form-flight-task` (the type the existing drone forms and tables
 * already use). HQ sends it with the Tilaa template's generic Form. Event
 * columns: `header` is Tehtävänimi; `eventTime` is when HQ sent it when set
 * (the Form sets none, so the send time is read from the event's UUIDv7 id,
 * see times.ts sentTime); `locationPoint` is the target (from Koordinaatit
 * (MGRS) in the Form, typed or picked as MGRS and stored as a point), so the
 * map's event layers draw it
 * (none when HQ gave none). `createdBy` is the requester; the Form also tags
 * its tasks `tilaaja-hq`, which the Tilaa tables list. `data`:
 *   tila             status, one of TASK_STATUSES
 *   alkaa            when the task starts (Alkaa; optional, it then starts
 *                    when sent). Either an ISO time (the older Tehtävä widget)
 *                    or the text HQ typed in the Tilaa Form: "14:30" is read
 *                    against the send time, other text is shown as typed
 *                    (times.ts)
 *   tehtavatyyppi    one of TASK_KINDS
 *   prioriteetti     "normaali" | "kiireellinen" (the values the older form used)
 *   kohde            the target as text, MGRS from the older Tehtävä widget
 *                    (e.g. "35V LG 85432 72291"), free text from the Form
 *                    (optional)
 *   paattyy, tot     like alkaa: ISO times, or typed text where "14:30" is
 *                    the first such time at or after the start (optional)
 *   ohje             Kuvaus
 *   tiimi            { eventId, label } reference to the Team that flies it
 *   kalusto          [{ eventId, label, tyyppi, maara }]: the amounts of drone
 *                    types, spool lengths, munitions and fuzes (tyyppi is the record's
 *                    event type) the team took from its stock at Valmis
 *                    lähtöön (possibly none); older tasks got it from
 *                    Kohdistus. While a task is Pyyntö or Kohdistettu with
 *                    none stored, the mission and frequencies views show
 *                    "Tiimi valitsee"; after Valmis lähtöön no gear is "—"
 *   drone            an older task's one { eventId, label } drone pick, shown
 *                    where it has no kalusto; no longer written
 *   kaytava          the corridor Kohdistus picked: { eventId, label }, a
 *                    `form-corridor-slot` typed in Hallinta, or { uid, label },
 *                    an air corridor drawn on TAK (a UAVOps corridor card in
 *                    the UAV feed, by its CoT uid `uavops.cor.<32 hex>`, as the
 *                    plugin's missions name theirs in `cor`). The label is a
 *                    snapshot ("K1 · 60 m"); BattleLog keeps no copy of a TAK
 *                    corridor and reserves neither kind
 *   ohjaustaajuus, videotaajuus, toc_huomio   set by Kohdistus; the team may
 *                    change (or clear) the frequencies at Valmis lähtöön
 *   peruutus_syy     why it was cancelled
 *   alkoi, paattyi   ISO times the flight actually started and ended
 *   tulos, havainnot the report
 *   menetetty        [{ eventId, label, tyyppi, maara }], like kalusto: what of
 *                    the gear the task took the team lost (Menetetty kalusto),
 *                    typed at the report or at a cancel after Valmis lähtöön;
 *                    only amounts ≥ 1, each at most what the task took. Saving
 *                    the report or cancel takes them off the team's `kalusto`
 *                    first, from its counts as read just before the save
 *                    (refused only if they change between that read and the
 *                    save; a second report of the task fails on the task's
 *                    409 and puts them back; loss.ts, run.ts); absent when
 *                    nothing was lost
 *   historia         [{ tila, by, at }]: who moved the task to each status, and when
 * A copy of a UAVOps mission that ended (uavops-archive.ts) is a task too, read
 * only in BattleLog: `lahde` "UAVOps", `tak` the mission's TAK link (its CoT
 * uid at `tak.uid`), `uavops` the mission's own facts, and `poistettu` on a
 * duplicate or a copy whose mission was reopened. Its `createdBy` is whoever's
 * browser made the copy; the asker is `uavops.tilaaja`.
 * A task keeps the labels it stored, even after the record they name is deleted.
 *
 * Drone type — type `form-drone`, made with the Droonit Form in Hallinta's
 * Kalusto (report type `drone`); `header` = Nimi. A row is a *type* of drone,
 * with no count and no state: teams hold the counts. The fields are the
 * UAVOps ATAK plugin's drone type (DroneType.kt), with its Finnish labels,
 * plus BattleLog's own Radio frequency range. The Form checks only that
 * Nimi, Runko, Tehtävä and Linkki are given, not the plugin's limits below:
 * a name that breaks the plugin's rule (droneNameOk) is shown with a warning
 * where gear is picked, and two types may share a name. `data`:
 *   runko            one of FRAMES
 *   tehtavalaji      Tehtävä, one of PAYLOADS
 *   aseistettu       Aseistettu, ticked by hand (on the phones Isku, Pudotus
 *                    and Monitoimi are armed); absent when never ticked
 *   linkki           one of LINKS
 *   linkki_km        Linkin kantama, km (optional; the plugin: 0.1–999.9)
 *   taajuus_alku, taajuus_loppu   Taajuusväli in MHz, meant for Radio (optional)
 *   kantama_km       Kantama, km (optional)
 *   lentoaika_min    Lentoaika, minutes (optional; the plugin: 1–999)
 *   nopeus_ms        Nopeus, m/s (optional; the plugin: 1–99)
 *   tuuliraja_ms     Tuuliraja, m/s (optional; the plugin: 0–99)
 *   pakkasraja_c     Pakkasraja, °C (optional; the plugin: −99–99)
 *   korkeus_m        Korkeus, metres (optional; the plugin: 1–1000)
 *   kuvakulma_vaaka, kuvakulma_pysty, linssi, kallistus_ylos   the camera
 *                    (optional): views in degrees, one of LENSES, and a
 *                    fixed camera's tilt up in degrees
 *   poistettu        "Ei" when made; Kalustolista's Poistettu (see isDeleted)
 * The plugin's id of a type (its `stk`/`eq` name on the phones) is the name
 * lower-cased, each space a `_`; BattleLog doesn't store it.
 * Team — type `drone-team`, `header` = nimi. `data`: { nimi (unique,
 * compared case-insensitively), jasenet: string[] (member callsigns, as
 * /api/me reports them), tila: TeamState, tehtava?: { eventId, label, claim },
 * kalusto?: { [eventId]: count } }. `tila` is one of TEAM_STATES: "vapaa",
 * "tehtävällä" or "ei käytettävissä". Assigning a task sets tehtävällä; the
 * task's end (report or cancel) sets vapaa again, unless the team was made ei
 * käytettävissä meanwhile. TOC sets any state by hand in Resurssit; Hallinta's
 * Tiimit toggles a free team ei käytettävissä and back. Older teams may store
 * "lennossa" (read as tehtävällä) or "lepo" (read as ei käytettävissä): see
 * teamState. `tehtava` is the task that holds the team (its label the task's
 * name). `kalusto` is the team's stock: how many
 * of each drone type, spool length, munition and fuze it has (whole numbers ≥ 1),
 * lowered by a task's `menetetty` when its report or cancel is saved.
 * The totals the views show are sums over the teams. What a task may take is
 * the team's free stock: its count minus what the team's tasks that are not
 * Raportoitu or Peruttu took (see stock.ts). `yksikko?: { id, path }` is the
 * team's unit in OpenDefence Main's published ORBAT (`tak/corridors/units.ts`):
 * HQ assigns a UAVOps request to a team by it. It names the team on TAK only,
 * and has nothing to do with `kalusto`.
 * Fibre spool length — type `form-drone-spool`, made with the Kuitukelat Form
 * (report type `drone-spool`); `header` is the fixed "Kuitukela", so the views
 * name a spool by its length ("10 km", resourceName). `data`: { pituus_km:
 * number, poistettu: "Ei" }; teams hold the counts.
 * Munition (Panos) — type `form-drone-munition`, made with the Panokset Form
 * (report type `drone-munition`); `header` = Nimi; teams hold the counts.
 * `data`: { poistettu: "Ei" }.
 * Fuze (Sytytin) — type `form-drone-fuze`, made with the Sytyttimet Form
 * (report type `drone-fuze`), like a munition.
 * Corridor height slot — type `form-corridor-slot` (the older Korkeuspaikka
 * form's type), made with Kalusto's Käytävät Form (report type
 * `corridor-slot`). `data`: { kaytava, korkeus: number of metres (text in
 * older slots), tila: "Vapaa", poistettu: "Ei" }. Its name, "K1 · 60 m", is
 * built from kaytava and korkeus (corridorLabel); the Form's `header` is the
 * fixed "Käytävä", and an older slot without the two shows its header.
 *
 * The equipment types were `drone`, `drone-spool`, `drone-munition` and
 * `drone-fuze` before; those records are no longer read. A team's `kalusto`
 * count or a task's `kalusto` allocation that names one (or any record that
 * no longer resolves) is left out of every list and total, and its gear must
 * be registered again. Nothing is migrated or deleted.
 *
 * Deleting a team (Tiimit) saves a new version with `poistettu: { by, at }`,
 * as deleting a corridor slot did before; equipment and corridor slots are
 * deleted by setting Poistettu to Kyllä in Kalusto's Kalustolista or
 * Käytävälista (Event tables), which saves `poistettu: "Kyllä"`, and set back
 * to Ei they are shown again. useRecords hides a deleted
 * record from every drone view (isDeleted), and its history stays in the chain.
 *
 * A team's `tehtava` is the task that holds it; only that task's buttons
 * set or clear it. The Hallinta widgets (the Kalusto Forms and
 * drone-teams) create the records and keep `tehtava` as it is: while a task holds a team they
 * neither make it ei käytettävissä nor delete it. Resurssit (drone-resources)
 * sets a team's `tila` only, to any state, held or not: a team TOC frees while
 * a task still holds it can be assigned again, and the new task takes it over.
 */
import type { EventResponse } from "../../api.ts";
import { CORRIDOR_UID } from "../../tak/protocol/corridor-card.ts";
import { formatClockTime } from "../../time.ts";
import { startMs } from "./times.ts";

export const TASK_TYPE = "form-flight-task";
export const DRONE_TYPE = "form-drone";
export const TEAM_TYPE = "drone-team";
export const SPOOL_TYPE = "form-drone-spool";
export const MUNITION_TYPE = "form-drone-munition";
export const FUZE_TYPE = "form-drone-fuze";
/** Corridor height slots, made by Kalusto's Käytävät Form (the older "Korkeuspaikka" form's type). */
export const CORRIDOR_TYPE = "form-corridor-slot";

export const TASK_KINDS = ["Tiedustele", "Valvo", "Etsi", "Maalita", "Tuhoa", "Häiritse"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const PRIORITIES = [
  { value: "normaali", label: "Normaali" },
  { value: "kiireellinen", label: "Kiireellinen" },
] as const;
export type Priority = (typeof PRIORITIES)[number]["value"];
export const URGENT: Priority = "kiireellinen";

export const TASK_STATUSES = [
  "Pyyntö",
  "Kohdistettu",
  "Valmis lähtöön",
  "Lennossa",
  "Raportoitu",
  "Peruttu",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * A team's states, as stored in its `tila`: free for a new task, on a task,
 * or not available (set by hand). See teamState for older values.
 */
export const TEAM_STATES = ["vapaa", "tehtävällä", "ei käytettävissä"] as const;
export type TeamState = (typeof TEAM_STATES)[number];
export const FREE = "vapaa";
export const ON_TASK = "tehtävällä";
export const UNAVAILABLE = "ei käytettävissä";

export const TEAM_STATE_LABELS: Record<TeamState, string> = {
  vapaa: "Vapaa",
  tehtävällä: "Tehtävällä",
  "ei käytettävissä": "Ei käytettävissä",
};

/** A drone type's airframe (Runko), as the UAVOps plugin names it (Frame). */
export const FRAMES = ["Kiinteäsiipinen", "VTOL", "Multiroottori"] as const;
/** What a drone type carries and is for (Tehtävä), the plugin's Payload; not the task's TASK_KINDS. */
export const PAYLOADS = [
  "Tiedustelu",
  "Isku",
  "Pudotus",
  "Monitoimi",
  "Häirintä",
  "Välitys",
  "Rahti",
] as const;
/** How a drone type is controlled (Linkki), the plugin's Link. */
export const LINKS = ["Radio", "Kuitu"] as const;
/** A camera's lens (Linssi), the plugin's Lens. */
export const LENSES = ["Tavallinen", "Kalansilmä"] as const;
/** A drone type's name, the plugin's rule: 1–10 characters (DRONE_NAME_MAX), checked on trimmed text. */
export const DRONE_NAME = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;
export const DRONE_NAME_MAX = 10;

/** Whether a drone type's name follows the plugin's rule. */
export const droneNameOk = (name: string): boolean => {
  const n = name.trim();
  return n.length >= 1 && n.length <= DRONE_NAME_MAX && DRONE_NAME.test(n);
};

/**
 * Shown by a drone type whose name breaks the plugin's rule: the Kalusto Form
 * can't check it, so the views warn where the type is picked, and don't block.
 */
export const NAME_WARNING = "Nimi ei kelpaa UAVOps-pluginille";

/** The report's outcomes: the same list as the older Tehtäväraportti form. */
export const RESULTS = [
  "Onnistunut",
  "Osittain onnistunut",
  "Epäonnistunut",
  "Keskeytetty",
  "Ei nähty",
] as const;

export type Reference = { eventId: string; label: string };
export type HistoryEntry = { tila: TaskStatus; by: string; at: string };

/** The data key that marks a deleted Hallinta record: `{ by, at }`. */
export const DELETED = "poistettu";

/**
 * Event types the drone widgets create, with the data keys they write. The
 * equipment types and corridor slots are made by the Hallinta template's
 * Forms, not here.
 */
export const DRONE_WIDGET_CREATES: Readonly<Record<string, readonly string[]>> = {
  [TASK_TYPE]: [
    "tila",
    "alkaa",
    "tehtavatyyppi",
    "prioriteetti",
    "kohde",
    "paattyy",
    "tot",
    "ohje",
    "tiimi",
    "kalusto",
    "kaytava",
    "ohjaustaajuus",
    "videotaajuus",
    "toc_huomio",
    "peruutus_syy",
    "alkoi",
    "paattyi",
    "tulos",
    "havainnot",
    "menetetty",
    "historia",
    // A copy of an ended UAVOps mission (uavops-archive.ts).
    "lahde",
    "tak",
    "uavops",
  ],
  [TEAM_TYPE]: ["nimi", "jasenet", "tila"],
};

/**
 * Data keys the drone widgets write when they edit an existing record (a new
 * version). A team's `tila` is written by the task buttons, Hallinta's Tiimit
 * and Resurssit.
 */
export const DRONE_WIDGET_EDITS: Readonly<Record<string, readonly string[]>> = {
  [TASK_TYPE]: ["uavops", DELETED],
  [TEAM_TYPE]: ["tila", "tehtava", "jasenet", "kalusto", "yksikko", DELETED],
};

/**
 * What each drone widget type reads: event types, each with the data keys it
 * filters on or shows. The template wiring test checks them like a template's
 * own readers, so a widget left without a writer fails it.
 */
export const DRONE_WIDGET_READS: Readonly<
  Record<string, readonly { type: string; keys: readonly string[] }[]>
> = {
  "drone-assign": [
    { type: TASK_TYPE, keys: ["tila", "kalusto", "tiimi", "kaytava", "kohde", "tot"] },
    { type: TEAM_TYPE, keys: ["tila", "yksikko"] },
    { type: CORRIDOR_TYPE, keys: ["kaytava", "korkeus", "tila"] },
  ],
  "drone-mission": [
    { type: TEAM_TYPE, keys: ["jasenet", "kalusto", "yksikko"] },
    { type: TASK_TYPE, keys: ["tiimi", "tila", "kalusto", "ohjaustaajuus", "videotaajuus"] },
    { type: DRONE_TYPE, keys: [] },
    { type: SPOOL_TYPE, keys: ["pituus_km"] },
    { type: MUNITION_TYPE, keys: [] },
    { type: FUZE_TYPE, keys: [] },
  ],
  "drone-teams": [
    { type: TEAM_TYPE, keys: ["nimi", "jasenet", "tila", "tehtava", "kalusto", "yksikko"] },
    { type: DRONE_TYPE, keys: [] },
    { type: SPOOL_TYPE, keys: ["pituus_km"] },
    { type: MUNITION_TYPE, keys: [] },
    { type: FUZE_TYPE, keys: [] },
    { type: TASK_TYPE, keys: ["tiimi", "tila", "kalusto"] },
  ],
  "drone-tasks": [
    {
      type: TASK_TYPE,
      keys: ["tila", "tehtavatyyppi", "prioriteetti", "kohde", "alkaa", "tot", "tiimi", "lahde"],
    },
  ],
  "drone-resources": [
    { type: DRONE_TYPE, keys: [] },
    { type: SPOOL_TYPE, keys: ["pituus_km"] },
    { type: MUNITION_TYPE, keys: [] },
    { type: FUZE_TYPE, keys: [] },
    { type: TEAM_TYPE, keys: ["tila", "kalusto", "tehtava"] },
  ],
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const dataOf = (event: Pick<EventResponse, "data">): Record<string, unknown> =>
  isRecord(event.data) ? event.data : {};

export const text = (v: unknown): string => (typeof v === "string" ? v : "");

export const reference = (v: unknown): Reference | undefined =>
  isRecord(v) && typeof v.eventId === "string" && typeof v.label === "string"
    ? { eventId: v.eventId, label: v.label }
    : undefined;

/** A task's Käytävä: a typed BattleLog corridor slot, or a corridor drawn on TAK by its CoT uid. */
export type CorridorRef = Reference | { uid: string; label: string };

/** The task's `kaytava` as either kind; undefined when it has none or it is malformed. */
export const corridorReference = (v: unknown): CorridorRef | undefined => {
  const typed = reference(v);
  if (typed) return typed;
  return isRecord(v) &&
    typeof v.uid === "string" &&
    CORRIDOR_UID.test(v.uid) &&
    typeof v.label === "string"
    ? { uid: v.uid, label: v.label }
    : undefined;
};

/** A spool length as the views show it: "10 km", "2,5 km". */
export const kmText = (km: number): string => `${String(km).replace(".", ",")} km`;

/** Kalustolista's Poistettu choice that deletes a record; its other choice, "Ei", does not. */
export const DELETED_CHOICE = "Kyllä";

/**
 * Whether the record was deleted in Hallinta: a `{ by, at }` stamp (Tiimit,
 * Käytävät, a UAVOps copy), or Kalustolista's Poistettu set to Kyllä (or a
 * `true`). Ei, false or none is not deleted.
 */
export const isDeleted = (event: Pick<EventResponse, "data">): boolean => {
  const v = dataOf(event)[DELETED];
  if (typeof v === "string") return v.trim().toLowerCase() === DELETED_CHOICE.toLowerCase();
  return v === true || isRecord(v);
};

/** A drone type's name: its Nimi, an older record's Malli, or else its header. */
export const droneName = (drone: Pick<EventResponse, "header" | "data">): string => {
  const d = dataOf(drone);
  return text(d.nimi).trim() || text(d.malli).trim() || drone.header;
};

export const taskStatus = (event: Pick<EventResponse, "data">): TaskStatus | undefined => {
  const tila = dataOf(event).tila;
  return TASK_STATUSES.find((s) => s === tila);
};

export const isUrgent = (event: Pick<EventResponse, "data">): boolean =>
  text(dataOf(event).prioriteetti).toLowerCase() === URGENT;

export const priorityLabel = (event: Pick<EventResponse, "data">): string =>
  isUrgent(event) ? "Kiireellinen" : "Normaali";

/** `tila` of a team or corridor record, lower-cased. */
export const resourceState = (event: Pick<EventResponse, "data">): string =>
  text(dataOf(event).tila).trim().toLowerCase();

/**
 * A team's state, from any `tila` it may store: older teams said "lennossa"
 * (flying, now tehtävällä) or "lepo" (rested by hand, now ei käytettävissä).
 * Anything else unknown, or none, is ei käytettävissä, so no task takes a team
 * whose state can't be read.
 */
export const teamState = (team: Pick<EventResponse, "data">): TeamState => {
  const tila = resourceState(team);
  if (tila === FREE) return FREE;
  if (tila === ON_TASK || tila === "lennossa") return ON_TASK;
  return UNAVAILABLE;
};

/** Only resources that are free can be picked. */
export const freeOnly = <T extends Pick<EventResponse, "data">>(records: T[]): T[] =>
  records.filter((r) => resourceState(r) === FREE);

/** A team's ORBAT unit, `{ id, path }`; undefined when it has none or the record's is malformed. */
export type TeamUnit = { id: string; path: string };
const UNIT_ID = /^[A-Za-z0-9._-]{1,32}$/;
export const teamUnit = (team: Pick<EventResponse, "data">): TeamUnit | undefined => {
  const v = dataOf(team).yksikko;
  return isRecord(v) && typeof v.id === "string" && UNIT_ID.test(v.id) && typeof v.path === "string"
    ? { id: v.id, path: v.path }
    : undefined;
};

/** A team's member callsigns. */
export const members = (team: Pick<EventResponse, "data">): string[] => {
  const list = dataOf(team).jasenet;
  return Array.isArray(list) ? list.filter((m): m is string => typeof m === "string") : [];
};

/** The team the signed-in callsign belongs to; callsigns compare case-insensitively. */
export const ownTeam = <T extends Pick<EventResponse, "data">>(
  teams: T[],
  callsign: string | null | undefined,
): T | undefined => {
  const me = callsign?.trim().toLowerCase();
  if (!me) return undefined;
  return teams.find((t) => members(t).some((m) => m.trim().toLowerCase() === me));
};

/** Whether the signed-in callsign sent the task; callsigns compare case-insensitively. */
export const sentBy = (task: Pick<EventResponse, "createdBy">, callsign: string): boolean =>
  !!callsign.trim() && task.createdBy.trim().toLowerCase() === callsign.trim().toLowerCase();

/** Statuses where the team still has work on the task. */
export const ACTIVE_STATUSES: readonly TaskStatus[] = ["Kohdistettu", "Valmis lähtöön", "Lennossa"];

/** The team's active tasks, soonest start first. */
export const teamTasks = <
  T extends Pick<EventResponse, "eventId" | "data" | "eventTime" | "createdAt">,
>(
  tasks: T[],
  teamId: string,
): T[] =>
  tasks
    .filter((t) => reference(dataOf(t).tiimi)?.eventId === teamId)
    .filter((t) => {
      const s = taskStatus(t);
      return s !== undefined && ACTIVE_STATUSES.includes(s);
    })
    .sort((a, b) => startMs(a) - startMs(b));

/** `19:30` in local time; empty for a missing or unreadable time. */
export const clock = (iso: unknown): string =>
  typeof iso === "string" && iso && !Number.isNaN(Date.parse(iso)) ? formatClockTime(iso) : "";

const PLAIN_NUMBER = /^\d+([.,]\d+)?$/;

/**
 * A corridor slot's name as Kohdistus offers it and a task stores it, e.g.
 * "K1 · 60 m", built from `kaytava` and `korkeus` (a number, or a number as
 * text in older slots), with a decimal comma. A slot without both, or with a
 * height that isn't a plain number, is named by its header as before.
 */
export const corridorLabel = (slot: Pick<EventResponse, "header" | "data">): string => {
  const d = dataOf(slot);
  const kaytava = text(d.kaytava).trim();
  const korkeus =
    typeof d.korkeus === "number" && Number.isFinite(d.korkeus)
      ? String(d.korkeus)
      : text(d.korkeus).trim();
  if (!kaytava || !PLAIN_NUMBER.test(korkeus)) return slot.header;
  return `${kaytava} · ${korkeus.replace(".", ",")} m`;
};

/** Select options: the free records, plus the one already picked so it stays shown. */
export const pickerOptions = (
  records: Pick<EventResponse, "eventId" | "header" | "data">[],
  picked?: Reference,
): { value: string; label: string }[] => {
  const options = freeOnly(records)
    .map((r) => ({ value: r.eventId, label: r.header }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (picked && !options.some((o) => o.value === picked.eventId)) {
    options.unshift({ value: picked.eventId, label: picked.label });
  }
  return options;
};

/**
 * The team's task to show: the dashboard's selected one when it is the team's
 * active task, else the soonest; `next` is the one after it.
 */
export const missionTasks = <
  T extends Pick<EventResponse, "eventId" | "data" | "eventTime" | "createdAt">,
>(
  tasks: T[],
  teamId: string,
  selectedId?: string,
): { current?: T; next?: T } => {
  const own = teamTasks(tasks, teamId);
  const current = own.find((t) => t.eventId === selectedId) ?? own[0];
  return { current, next: own.find((t) => t !== current) };
};
