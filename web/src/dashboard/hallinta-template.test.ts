import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { EventResponse } from "../api.ts";
import { matchesEventFilter } from "../event-binding/filter.ts";
import { queryFilter } from "../event-binding/query.ts";
import { row } from "../widgets/drone-shared/fixtures.ts";
import {
  CORRIDOR_TYPE,
  corridorLabel,
  DRONE_TYPE,
  droneName,
  FRAMES,
  freeOnly,
  FUZE_TYPE,
  isDeleted,
  LENSES,
  LINKS,
  MUNITION_TYPE,
  PAYLOADS,
  SPOOL_TYPE,
} from "../widgets/drone-shared/model.ts";
import { resourceName, STOCK_TYPES } from "../widgets/drone-shared/stock.ts";
import type { EventTableConfig } from "../widgets/eventtable/widget.ts";
import {
  buildEvent,
  dataKey,
  type FormConfig,
  formEventType,
  type FormField,
  missingRequired,
} from "../widgets/form/widget.ts";
import type { TabsConfig } from "../widgets/tabs/widget.ts";
import { type ChildWidget, validateWidgetConfig } from "./registry.ts";

// Hallinta's Kalusto is a Tabs widget of generic Forms (one per kind of
// equipment and one for corridor slots), with an Event table listing each. The drone
// views read what the Forms make: this checks the template against model.ts.
const template = JSON.parse(
  readFileSync(
    new URL("../../../server/templates/hallinta-droonit-ja-tiimit.json", import.meta.url),
    "utf8",
  ),
) as { widgets: (ChildWidget & { layout?: unknown })[] };

const kalusto = template.widgets.find((w) => w.id === "kalusto");
const parsedTabs = validateWidgetConfig("tabs", kalusto?.config);
if (!parsedTabs.ok) throw new Error("kalusto does not validate");
const tabs = (parsedTabs.value as TabsConfig).tabs;

const tab = <T>(id: string, type: string): T => {
  const found = tabs.find((t) => t.id === id);
  expect(found?.type).toBe(type);
  const parsed = validateWidgetConfig(type, found?.config);
  if (!parsed.ok) throw new Error(`${id} does not validate`);
  return parsed.value as T;
};
const drones = tab<FormConfig>("kalusto-droonit", "form");
const spools = tab<FormConfig>("kalusto-kuitukelat", "form");
const munitions = tab<FormConfig>("kalusto-panokset", "form");
const fuzes = tab<FormConfig>("kalusto-sytyttimet", "form");
const list = tab<EventTableConfig>("kalusto-lista", "eventtable");
const corridors = tab<FormConfig>("kalusto-kaytavat", "form");
const corridorList = tab<EventTableConfig>("kalusto-kaytavalista", "eventtable");

/** The Form's field by its data key (or "header" for the name). */
const field = (form: FormConfig, key: string): FormField | undefined =>
  form.fields.find((f) =>
    key === "header"
      ? f.kind === "event" && f.field === "header"
      : f.kind === "data" && dataKey(f) === key,
  );

/** What a submit of these values by data key (or "header") saves, as an event row. */
const submit = (form: FormConfig, values: Record<string, unknown>): EventResponse => {
  const byId = Object.fromEntries(
    Object.entries(values).map(([key, v]) => [field(form, key)?.id ?? key, v]),
  );
  const payload = buildEvent(form, byId);
  return row({ type: payload.type, header: payload.header, data: payload.data ?? null });
};

test("Kalusto is a Tabs widget in the old place, size and title", () => {
  expect(kalusto?.type).toBe("tabs");
  expect(kalusto?.layout).toEqual({ h: 24, w: 32, x: 0, y: 0 });
  expect((kalusto?.config as { title?: string }).title).toBe("Kalusto");
  expect(tabs.map((t) => [(t.config as { title?: string }).title, t.type])).toEqual([
    ["Droonit", "form"],
    ["Kuitukelat", "form"],
    ["Panokset", "form"],
    ["Sytyttimet", "form"],
    ["Kalustolista", "eventtable"],
    ["Käytävät", "form"],
    ["Käytävälista", "eventtable"],
  ]);
  // Tiimit stays beside it.
  expect(template.widgets.map((w) => w.type)).toEqual(["tabs", "drone-teams"]);
});

test("each Form makes the event type the drone views read", () => {
  expect([drones, spools, munitions, fuzes].map(formEventType)).toEqual([
    DRONE_TYPE,
    SPOOL_TYPE,
    MUNITION_TYPE,
    FUZE_TYPE,
  ]);
  expect([...STOCK_TYPES]).toEqual([
    "form-drone",
    "form-drone-spool",
    "form-drone-munition",
    "form-drone-fuze",
  ]);
});

test("Droonit's Nimi tells the name rule, and Aseistettu has no help text", () => {
  const description = (key: string) => {
    const f = field(drones, key);
    return f && "description" in f ? f.description : undefined;
  };
  expect(description("header")).toBe(
    "1–10 kirjainta tai numeroa, välilyönnit yksittäin, esim. Mavic 3T.",
  );
  expect(description("aseistettu")).toBeUndefined();
  expect(field(drones, "aseistettu")).toBeDefined();
});

test("Droonit needs Nimi, Runko, Tehtävä and Linkki, and offers the plugin's choices", () => {
  expect(missingRequired(drones, {}).map((m) => m.label)).toEqual([
    "Nimi",
    "Runko",
    "Tehtävä",
    "Linkki",
  ]);
  const options = (key: string) => {
    const f = field(drones, key);
    return f?.kind === "data" ? [f.input, f.options] : undefined;
  };
  expect(options("runko")).toEqual(["select", [...FRAMES]]);
  expect(options("tehtavalaji")).toEqual(["select", [...PAYLOADS]]);
  expect(options("linkki")).toEqual(["select", [...LINKS]]);
  expect(options("linssi")).toEqual(["select", [...LENSES]]);
  expect(options("aseistettu")).toEqual(["checkbox", []]);
  const numbers = [
    "linkki_km",
    "taajuus_alku",
    "taajuus_loppu",
    "kantama_km",
    "lentoaika_min",
    "nopeus_ms",
    "tuuliraja_ms",
    "pakkasraja_c",
    "korkeus_m",
    "kuvakulma_vaaka",
    "kuvakulma_pysty",
    "kallistus_ylos",
  ];
  for (const key of numbers) expect(options(key)?.[0], key).toBe("number");
  // Every field is required or one of those: nothing else is asked.
  expect(
    drones.fields.filter((f) => f.kind === "data").map((f) => f.kind === "data" && dataKey(f)),
  ).toEqual([
    "runko",
    "tehtavalaji",
    "aseistettu",
    "linkki",
    ...numbers.slice(0, 9),
    "kuvakulma_vaaka",
    "kuvakulma_pysty",
    "linssi",
    "kallistus_ylos",
  ]);
});

test("a drone type is named by its header, as the drone views read it", () => {
  const event = submit(drones, {
    header: " Mavic 3T ",
    runko: "VTOL",
    tehtavalaji: "Isku",
    aseistettu: true,
    linkki: "Radio",
    taajuus_alku: 5725,
    taajuus_loppu: 5875,
  });
  expect(event.type).toBe(DRONE_TYPE);
  expect(event.header).toBe("Mavic 3T");
  expect(event.data).toEqual({
    runko: "VTOL",
    tehtavalaji: "Isku",
    aseistettu: true,
    linkki: "Radio",
    taajuus_alku: 5725,
    taajuus_loppu: 5875,
    poistettu: "Ei",
  });
  expect(droneName(event)).toBe("Mavic 3T");
  expect(resourceName(event)).toBe("Mavic 3T");
  expect(isDeleted(event)).toBe(false);
});

test("a spool is named by its length; munitions and fuzes by their header", () => {
  expect(missingRequired(spools, {}).map((m) => m.label)).toEqual(["Pituus (km)"]);
  const spool = submit(spools, { pituus_km: 2.5 });
  expect([spool.type, spool.header, spool.data]).toEqual([
    SPOOL_TYPE,
    "Kuitukela",
    { pituus_km: 2.5, poistettu: "Ei" },
  ]);
  expect(resourceName(spool)).toBe("2,5 km");
  for (const [form, type] of [
    [munitions, MUNITION_TYPE],
    [fuzes, FUZE_TYPE],
  ] as const) {
    expect(missingRequired(form, {}).map((m) => m.label)).toEqual(["Nimi"]);
    const event = submit(form, { header: "PG-7" });
    expect([event.type, resourceName(event), event.data]).toEqual([
      type,
      "PG-7",
      { poistettu: "Ei" },
    ]);
  }
});

test("Kalustolista lists every kind, and its Poistettu hides a record from the drone views", () => {
  const filter = queryFilter(list);
  if (!filter) throw new Error("Kalustolista has no query");
  for (const type of STOCK_TYPES) expect(matchesEventFilter(row({ type }), filter)).toBe(true);
  expect(matchesEventFilter(row({ type: "drone" }), filter)).toBe(false);
  expect(matchesEventFilter(row({ type: "drone-team" }), filter)).toBe(false);
  expect(
    list.columns.map((c) => [c.label, c.source, c.source === "data" ? c.field : "", c.editable]),
  ).toEqual([
    ["Tyyppi", "type", "", false],
    ["Nimi", "header", "", true],
    ["Runko", "data", "runko", true],
    ["Tehtävä", "data", "tehtavalaji", true],
    ["Linkki", "data", "linkki", true],
    ["Pituus (km)", "data", "pituus_km", false],
    ["Poistettu", "data", "poistettu", true],
  ]);
  const poistettu = list.columns.find((c) => c.id === "poistettu");
  expect(poistettu?.kind).toBe("choice");
  expect(poistettu?.options.map((o) => o.value)).toEqual(["Ei", "Kyllä"]);
  // What the cell writes: Kyllä hides the record, Ei shows it again.
  const event = submit(munitions, { header: "PG-7" });
  const set = (value: string) => ({
    ...event,
    data: { ...(event.data as object), poistettu: value },
  });
  expect(isDeleted(set("Kyllä"))).toBe(true);
  expect(isDeleted(set("Ei"))).toBe(false);
  // The editable choices keep a drone's values to the plugin's lists.
  const choices = (id: string) =>
    list.columns.find((c) => c.id === id)?.options.map((o) => o.value);
  expect(choices("runko")).toEqual([...FRAMES]);
  expect(choices("tehtavalaji")).toEqual([...PAYLOADS]);
  expect(choices("linkki")).toEqual([...LINKS]);
});

test("Käytävät is a Form that makes the free corridor slots Kohdistus offers, named K9 · 75 m", () => {
  expect(formEventType(corridors)).toBe(CORRIDOR_TYPE);
  expect(missingRequired(corridors, {}).map((f) => f.id)).toEqual(["kaytava", "korkeus"]);
  expect(field(corridors, "korkeus")).toMatchObject({ input: "number", label: "Korkeus (m)" });
  const slot = submit(corridors, { kaytava: "K9", korkeus: 75 });
  expect(slot.type).toBe(CORRIDOR_TYPE);
  expect(slot.header).toBe("Käytävä");
  expect(slot.data).toEqual({ kaytava: "K9", korkeus: 75, tila: "Vapaa", poistettu: "Ei" });
  expect(corridorLabel(slot)).toBe("K9 · 75 m");
  expect(freeOnly([slot])).toEqual([slot]);
  expect(isDeleted(slot)).toBe(false);
});

test("Käytävälista lists the slots, and its Poistettu hides one from Kohdistus", () => {
  const filter = queryFilter(corridorList);
  if (!filter) throw new Error("Käytävälista has no query");
  expect(matchesEventFilter(row({ type: CORRIDOR_TYPE }), filter)).toBe(true);
  expect(matchesEventFilter(row({ type: DRONE_TYPE }), filter)).toBe(false);
  expect(
    corridorList.columns.map((c) => [
      c.label,
      c.source,
      c.source === "data" ? c.field : "",
      c.kind,
      c.editable,
    ]),
  ).toEqual([
    ["Käytävä", "data", "kaytava", "text", true],
    // Read-only: a text cell would save the height as text.
    ["Korkeus (m)", "data", "korkeus", "text", false],
    ["Tila", "data", "tila", "text", false],
    ["Poistettu", "data", "poistettu", "choice", true],
  ]);
  const poistettu = corridorList.columns.find((c) => c.id === "poistettu");
  expect(poistettu?.options.map((o) => o.value)).toEqual(["Ei", "Kyllä"]);
  const slot = submit(corridors, { kaytava: "K9", korkeus: 75 });
  const set = (value: string) => ({
    ...slot,
    data: { ...(slot.data as object), poistettu: value },
  });
  expect(isDeleted(set("Kyllä"))).toBe(true);
  expect(isDeleted(set("Ei"))).toBe(false);
});
