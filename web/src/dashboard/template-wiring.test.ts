import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  CORRIDOR_TYPE,
  DRONE_WIDGET_CREATES,
  DRONE_WIDGET_EDITS,
  DRONE_WIDGET_READS,
} from "../widgets/drone-shared/model.ts";
import { dataKey, type FormConfig, formEventType } from "../widgets/form/widget.ts";
import { type ChildWidget, childWidgetsOf } from "./registry.ts";

// A template that lists an event type no form makes shows an empty table
// forever, and nothing else notices. This test lists what the templates (and
// the drone widgets) write, and fails on any reader that can never match.
const dir = new URL("../../../server/templates/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

type Template = { widgets: ChildWidget[] };
type Read = { where: string; types: string[]; paths: string[] };

/**
 * Readers that may stay unmatched, as "type" or "type → key". Each entry needs
 * a comment saying why. Keep it empty where possible; an entry no reader needs
 * fails the test, so none outlives its reason. The keys of an allowed type are
 * still checked against what is written.
 */
const ALLOWED_UNWRITTEN: readonly string[] = [];

const load = (file: string): Template =>
  JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Template;

/** Every widget, inside containers (tabs) too. */
const flatten = (widgets: ChildWidget[]): ChildWidget[] =>
  widgets.flatMap((w) => [w, ...flatten(childWidgetsOf(w))]);

const csv = (v: unknown): string[] =>
  (Array.isArray(v) ? v : String(v ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean);

type Query = { types?: unknown; dataFilters?: { path?: string }[] };
const filterPaths = (q: Query): string[] => (q.dataFilters ?? []).map((f) => f.path ?? "");

/** The data key a read path starts at: `pari.label` reads what `pari` stores. */
const rootKey = (path: string): string => path.trim().split(".")[0] ?? "";

type Wiring = { created: Set<string>; writes: Map<string, Set<string>>; reads: Read[] };

type DroneWidgets = {
  creates: Readonly<Record<string, readonly string[]>>;
  edits: Readonly<Record<string, readonly string[]>>;
  reads: Readonly<Record<string, readonly { type: string; keys: readonly string[] }[]>>;
};
const DRONE_WIDGETS: DroneWidgets = {
  creates: DRONE_WIDGET_CREATES,
  edits: DRONE_WIDGET_EDITS,
  reads: DRONE_WIDGET_READS,
};

/** What the templates (and the drone widgets) create and write, and what they read. */
const analyse = (
  templates: [file: string, template: Template][],
  drone: DroneWidgets = DRONE_WIDGETS,
): Wiring => {
  const writes = new Map<string, Set<string>>();
  const write = (type: string, keys: Iterable<string>) => {
    const set = writes.get(type) ?? new Set<string>();
    for (const k of keys) if (k.trim()) set.add(rootKey(k));
    writes.set(type, set);
  };
  /** Types something creates; a write-back or an editable cell edits events but makes none. */
  const created = new Set<string>();

  for (const [type, keys] of Object.entries(drone.creates)) {
    created.add(type);
    write(type, keys);
  }
  for (const [type, keys] of Object.entries(drone.edits)) write(type, keys);

  const reads: Read[] = [];

  for (const [file, template] of templates) {
    for (const w of flatten(template.widgets)) {
      const where = `${file} → ${w.id}`;
      const c = w.config as Record<string, unknown>;
      // A drone widget reads fixed types, whatever its config.
      for (const r of drone.reads[w.type] ?? [])
        reads.push({ where: `${where} (${w.type})`, types: [r.type], paths: [...r.keys] });
      if (w.type === "form") {
        const form = c as unknown as FormConfig;
        const type = formEventType({ ...form, reportType: form.reportType ?? "report" });
        created.add(type);
        write(type, []);
        for (const f of form.fields ?? []) {
          if (f.kind === "data") write(type, [dataKey(f)]);
          if (f.kind === "fixed" && f.target === "data" && f.key) write(type, [f.key]);
          if (f.kind === "data" && f.input === "event" && f.eventSelect) {
            const s = f.eventSelect;
            const types = csv(s.types);
            for (const t of types)
              write(
                t,
                (s.writeBack ?? []).map((r) => r.field),
              );
            reads.push({
              where: `${where} → ${f.id}`,
              types,
              paths: [s.labelField ?? "", ...filterPaths(s)],
            });
          }
        }
      }
      if (w.type === "eventtable") {
        const types = csv(c.types);
        const columns = (c.columns ?? []) as {
          source?: string;
          field?: string;
          editable?: boolean;
        }[];
        const data = columns.filter((col) => (col.source ?? "data") === "data");
        for (const t of types)
          write(
            t,
            data.filter((col) => col.editable).map((col) => col.field ?? ""),
          );
        reads.push({
          where,
          types,
          paths: [...data.map((col) => col.field ?? ""), ...filterPaths(c as Query)],
        });
      }
      if (w.type === "feed") {
        const columns = (c.columns ?? []) as { source?: string; dataPath?: string }[];
        reads.push({
          where,
          types: csv(c.types),
          paths: [
            ...columns.filter((col) => col.source === "data").map((col) => col.dataPath ?? ""),
            ...filterPaths(c as Query),
          ],
        });
      }
      if (w.type === "status") {
        type Row = {
          id: string;
          editable?: boolean;
          group?: Query & {
            field?: string;
            labelField?: string;
            properties?: { field?: string; editable?: boolean }[];
          };
        };
        for (const row of (c.statuses ?? []) as Row[]) {
          const g = row.group;
          if (!g) continue;
          const types = csv(g.types);
          const props = g.properties ?? [];
          for (const t of types)
            write(t, [
              ...(row.editable ? [g.field ?? ""] : []),
              ...props.filter((p) => p.editable).map((p) => p.field ?? ""),
            ]);
          reads.push({
            where: `${where} → ${row.id}`,
            types,
            paths: [
              g.field ?? "",
              g.labelField ?? "",
              ...props.map((p) => p.field ?? ""),
              ...filterPaths(g),
            ],
          });
        }
      }
    }
  }
  return { created, writes, reads };
};

const allowed = (entry: string) => ALLOWED_UNWRITTEN.includes(entry);

/** Reads that can never match: an event type nothing creates, or a data key nothing writes. */
const problems = ({ created, writes, reads }: Wiring, file: string) => {
  const own = reads.filter((r) => r.where.startsWith(`${file} `));
  const types = own.flatMap((r) =>
    r.types.filter((t) => !created.has(t) && !allowed(t)).map((t) => `${r.where}: ${t}`),
  );
  const keys = own.flatMap((r) => {
    const known = r.types.filter((t) => created.has(t) || ALLOWED_UNWRITTEN.includes(t));
    // A reader of only uncreated types is already reported above.
    if (!known.length) return [];
    return r.paths
      .filter((p) => p.trim())
      .filter((p) => !known.some((t) => writes.get(t)?.has(rootKey(p))))
      .filter((p) => !known.some((t) => allowed(`${t} → ${rootKey(p)}`)))
      .map((p) => `${r.where}: ${known.join(",")} → ${p}`);
  });
  return { types, keys };
};

const wiring = analyse(files.map((f) => [f, load(f)]));

test("the walk finds the templates' readers, inside tabs too", () => {
  // A config change that hid the readers would otherwise pass vacuously.
  expect(wiring.reads.length).toBeGreaterThan(30);
  // "jonossa" is an Event table inside the "ajot" tabs.
  expect(wiring.reads.some((r) => r.where.startsWith("ajoneuvot.json → jonossa"))).toBe(true);
  // Drone widgets count as readers too.
  expect(
    wiring.reads.some(
      (r) =>
        r.where.startsWith("drone-2-resurssoi-toc.json → kohdistus") &&
        r.types.includes(CORRIDOR_TYPE),
    ),
  ).toBe(true);
});

/** The templates with Hallinta's Käytävät Form tab taken out of Kalusto. */
const withoutCorridorForm = (): [string, Template][] =>
  files.map((f) => {
    const t = load(f);
    if (f !== "hallinta-droonit-ja-tiimit.json") return [f, t];
    const widgets = t.widgets.map((w) => {
      const config = w.config as { tabs?: ChildWidget[] };
      return w.id === "kalusto" && config.tabs
        ? {
            ...w,
            config: { ...config, tabs: config.tabs.filter((c) => c.id !== "kalusto-kaytavat") },
          }
        : w;
    });
    return [f, { widgets }];
  });

test("Käytävät's Form is what makes the corridor slots Kohdistus reads", () => {
  const corridorWriters = analyse(files.map((f) => [f, load(f)]));
  expect(corridorWriters.created.has(CORRIDOR_TYPE)).toBe(true);
  expect(DRONE_WIDGET_CREATES[CORRIDOR_TYPE]).toBeUndefined();
  for (const key of ["kaytava", "korkeus", "tila", "poistettu"])
    expect(corridorWriters.writes.get(CORRIDOR_TYPE)?.has(key), key).toBe(true);
});

test("a drone widget reading a type nothing creates fails: Kohdistus without the Käytävät tab", () => {
  const without = analyse(withoutCorridorForm());
  expect(problems(without, "drone-2-resurssoi-toc.json").types).toEqual([
    "drone-2-resurssoi-toc.json → kohdistus (drone-assign): form-corridor-slot",
  ]);
  // And a key nothing writes fails like a template's own reader.
  const reads = {
    ...DRONE_WIDGET_READS,
    "drone-resources": [{ type: "form-drone", keys: ["nope"] }],
  };
  expect(
    problems(
      analyse(
        files.map((f) => [f, load(f)]),
        { ...DRONE_WIDGETS, reads },
      ),
      "drone-2-resurssoi-toc.json",
    ).keys,
  ).toEqual(["drone-2-resurssoi-toc.json → resurssit (drone-resources): form-drone → nope"]);
});

test("every allow-list entry is still needed", () => {
  const needed = (entry: string) => {
    const [type = "", key] = entry.split(" → ");
    return wiring.reads.some(
      (r) =>
        r.types.includes(type) &&
        (key === undefined
          ? !wiring.created.has(type)
          : r.paths.some((p) => rootKey(p) === key) && !wiring.writes.get(type)?.has(key)),
    );
  };
  expect(ALLOWED_UNWRITTEN.filter((e) => !needed(e))).toEqual([]);
});

test.each(files)("%s reads only event types that something creates", (file) => {
  expect(problems(wiring, file).types).toEqual([]);
});

test.each(files)("%s reads only data keys that something writes", (file) => {
  expect(problems(wiring, file).keys).toEqual([]);
});

test("an uncreated type and an unwritten key fail; write-backs and editable cells count as writes", () => {
  const form = (reportType: string, fields: unknown[]) => ({
    id: reportType,
    type: "form",
    config: { reportType, fields },
  });
  const table = (id: string, types: string, columns: unknown[]) => ({
    id,
    type: "eventtable",
    config: { types, columns },
  });
  const template: Template = {
    widgets: [
      form("a", [
        { id: "x", kind: "data", key: "x", label: "X", input: "text" },
        {
          id: "b",
          kind: "data",
          key: "b",
          label: "B",
          input: "event",
          eventSelect: { types: "form-b", writeBack: [{ field: "linked" }] },
        },
      ]),
      form("b", []),
      {
        id: "tabs",
        type: "tabs",
        config: {
          tabs: [
            table("good", "form-a", [
              { id: "1", field: "x" },
              { id: "2", field: "b.label" },
            ]),
            table("edits", "form-b", [{ id: "1", field: "note", editable: true }]),
            table("linked", "form-b", [{ id: "1", field: "linked" }]),
            table("nokey", "form-a", [{ id: "1", field: "y" }]),
            table("notype", "form-c", [{ id: "1", field: "x" }]),
          ],
        },
      },
    ] as ChildWidget[],
  };
  expect(problems(analyse([["t.json", template]]), "t.json")).toEqual({
    types: ["t.json → notype: form-c"],
    keys: ["t.json → nokey: form-a → y"],
  });
});
