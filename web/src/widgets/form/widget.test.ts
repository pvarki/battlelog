import { describe, expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import { mgrsAt, readMgrs } from "../../tak/mgrs.ts";
import descriptor, {
  buildEvent,
  buildPatch,
  datetimeLocalValue,
  eventToValues,
  type FormConfig,
  type FormField,
  invalidMgrs,
  isMgrsField,
  missingRequired,
  pendingWriteBacks,
  takPickValues,
  unshownValues,
  writeBackData,
} from "./widget.ts";

test("defaultConfig validates against configSchema", () => {
  expect(descriptor.configSchema.safeParse(descriptor.defaultConfig).success).toBe(true);
});

test("reference images stay on the form and out of new and edited reports", () => {
  const photo = {
    kind: "battlelog-image",
    imageId: "12345678-1234-4123-a123-123456789abc",
    caption: "Example",
  };
  const config = descriptor.configSchema.parse({
    fields: [
      { kind: "referenceImages", id: "guide", label: "Example", images: [photo] },
      {
        kind: "data",
        input: "images",
        id: "files",
        key: "photos",
        label: "Photos",
        required: true,
      },
    ],
  });
  const values = { guide: [photo], files: [{ ...photo, caption: "Report" }] };
  expect(missingRequired(config, {})).toEqual([{ id: "files", label: "Photos" }]);
  expect(buildEvent(config, values).data).toEqual({ photos: values.files });
  const prior = { data: { photos: values.files, guide: "saved value" } } as EventResponse;
  expect(eventToValues(config, prior)).toEqual({ files: values.files });
  expect(buildPatch(config, values, prior).data).toEqual(prior.data);
});

test("a full form config validates", () => {
  const config = {
    title: "Spot report",
    reportType: "spotrep",
    submitLabel: "Send",
    allowEdit: true,
    fields: [
      { id: "f1", kind: "event", field: "header", required: true },
      { id: "f2", kind: "event", field: "eventTime", hideNowButton: true },
      { id: "f3", kind: "event", field: "locationPoint" },
      { id: "f4", kind: "data", label: "Enemy strength", input: "number", options: [] },
      { id: "f5", kind: "data", label: "Activity", input: "select", options: ["moving", "static"] },
      { id: "f6", kind: "fixed", target: "tags", value: "recon" },
      { id: "f7", kind: "fixed", target: "data", key: "team", value: "alpha" },
    ],
  };
  expect(descriptor.configSchema.safeParse(config).success).toBe(true);
});

test("bad field kinds and inputs are rejected", () => {
  expect(
    descriptor.configSchema.safeParse({
      reportType: "x",
      fields: [{ id: "f1", kind: "event", field: "nope" }],
    }).success,
  ).toBe(false);
  expect(
    descriptor.configSchema.safeParse({
      reportType: "x",
      fields: [{ id: "f1", kind: "data", label: "a", input: "slider", options: [] }],
    }).success,
  ).toBe(false);
});

// Mid-edit states from the config editor must validate: DashboardPage swaps in
// defaultConfig (wiping the form) whenever the stored config fails the schema.
test("configs the editor produces mid-edit validate", () => {
  expect(
    descriptor.configSchema.safeParse({
      reportType: "",
      fields: [
        { id: "f1", kind: "fixed", target: "tags", value: "" },
        { id: "f2", kind: "fixed", target: "data", key: "", value: "" },
        { id: "f3", kind: "data", label: "", input: "text", options: [] },
      ],
    }).success,
  ).toBe(true);
});

test("buildEvent skips empty fixed values and falls back for an empty reportType", () => {
  const payload = buildEvent(
    {
      reportType: "",
      fields: [
        { id: "f1", kind: "fixed", target: "tags", value: "" },
        { id: "f2", kind: "fixed", target: "data", key: "k", value: "" },
      ],
    },
    {},
  );
  expect(payload.type).toBe("form-report");
  expect(payload.header).toBe("report");
  expect(payload.tags).toBeUndefined();
  expect(payload.data).toBeUndefined();
});

const config: FormConfig = {
  title: "Spot report",
  reportType: "spotrep",
  fields: [
    { id: "h", kind: "event", field: "header", required: true },
    { id: "t", kind: "event", field: "eventTime" },
    { id: "g", kind: "event", field: "tags" },
    { id: "p", kind: "event", field: "locationPoint" },
    { id: "r", kind: "event", field: "admiraltyReliability" },
    { id: "n", kind: "data", label: "Enemy strength", input: "number", options: [] },
    { id: "c", kind: "data", label: "Confirmed?", input: "checkbox", options: [] },
    { id: "ft", kind: "fixed", target: "tags", value: "recon" },
    { id: "fd", kind: "fixed", target: "data", key: "team", value: "alpha" },
  ],
};

test("buildEvent assembles the payload", () => {
  const payload = buildEvent(config, {
    h: "Contact at bridge",
    t: "2026-08-22T14:30",
    g: ["urgent", "recon"],
    p: { lat: 60.2, lng: 24.9 },
    r: "B",
    n: 12,
    c: true,
  });
  expect(payload.type).toBe("form-spotrep");
  expect(payload.header).toBe("Contact at bridge");
  expect(payload.eventTime).toBe(new Date("2026-08-22T14:30").toISOString());
  expect(payload.tags).toEqual(["urgent", "recon"]);
  expect(payload.locationPoint).toEqual({ lat: 60.2, lng: 24.9 });
  expect(payload.admiraltyReliability).toBe("B");
  expect(payload.data).toEqual({ "enemy-strength": 12, confirmed: true, team: "alpha" });
});

test("buildEvent omits empty values and falls back to title for the header", () => {
  const payload = buildEvent(config, { g: [], p: { lat: 60.2 } });
  expect(payload.header).toBe("Spot report");
  expect(payload.eventTime).toBeUndefined();
  expect(payload.locationPoint).toBeUndefined();
  expect(payload.tags).toEqual(["recon"]);
  expect(payload.data).toEqual({ team: "alpha" });
});

test("datetimeLocalValue formats the current moment for event time inputs", () => {
  const now = new Date("2026-08-22T14:30:00");
  expect(datetimeLocalValue(now)).toBe("2026-08-22T14:30");
});

test("header falls back to reportType without a title", () => {
  const payload = buildEvent({ reportType: "casevac", fields: [] }, {});
  expect(payload.header).toBe("casevac");
  expect(payload.type).toBe("form-casevac");
});

// The API rejects an empty header, so buildEvent must always produce one.
test("header precedence: typed value, then fixed header, then title, then reportType", () => {
  const input: FormConfig["fields"][number] = { id: "h", kind: "event", field: "header" };
  const fixed: FormConfig["fields"][number] = {
    id: "fh",
    kind: "fixed",
    target: "header",
    value: "Contact report",
  };
  const fields = [input, fixed];
  expect(buildEvent({ title: "T", reportType: "r", fields }, { h: "Typed" }).header).toBe("Typed");
  expect(buildEvent({ title: "T", reportType: "r", fields }, {}).header).toBe("Contact report");
  expect(buildEvent({ title: "T", reportType: "r", fields: [input] }, {}).header).toBe("T");
  expect(buildEvent({ title: "  ", reportType: "casevac", fields: [] }, {}).header).toBe("casevac");
});

test("a fixed header is not written into the data blob", () => {
  const payload = buildEvent(
    {
      reportType: "r",
      fields: [{ id: "fh", kind: "fixed", target: "header", key: "stray", value: "Contact" }],
    },
    {},
  );
  expect(payload.header).toBe("Contact");
  expect(payload.data).toBeUndefined();
});

test("an explicit data key wins over the slugified label", () => {
  const payload = buildEvent(
    {
      reportType: "x",
      fields: [
        {
          id: "a",
          kind: "data",
          label: "Enemy strength",
          key: "pax",
          input: "number",
          options: [],
        },
        { id: "b", kind: "data", label: "Enemy strength", key: "  ", input: "text", options: [] },
      ],
    },
    { a: 12, b: "reserve" },
  );
  expect(payload.data).toEqual({ pax: 12, "enemy-strength": "reserve" });
});

test("custom labels override the built-in event field names", () => {
  const strict: FormConfig = {
    reportType: "x",
    fields: [
      { id: "h", kind: "event", field: "header", label: "Callsign", required: true },
      { id: "p", kind: "event", field: "locationPoint", label: "  ", required: true },
    ],
  };
  expect(missingRequired(strict, {})).toEqual([
    { id: "h", label: "Callsign" },
    { id: "p", label: "Coordinates" },
  ]);
});

test("missingRequired reports empty required fields", () => {
  const strict: FormConfig = {
    reportType: "x",
    fields: [
      { id: "h", kind: "event", field: "header", required: true },
      { id: "p", kind: "event", field: "locationPoint", required: true },
      {
        id: "c",
        kind: "data",
        label: "Confirmed?",
        input: "checkbox",
        options: [],
        required: true,
      },
      { id: "ft", kind: "fixed", target: "tags", value: "recon" },
    ],
  };
  expect(missingRequired(strict, { p: { lat: 1 }, c: false })).toEqual([
    { id: "h", label: "Header" },
    { id: "p", label: "Coordinates" },
    { id: "c", label: "Confirmed?" },
  ]);
  expect(missingRequired(strict, { h: "x", p: { lat: 1, lng: 2 }, c: true })).toEqual([]);
});

const stored = (overrides: Partial<EventResponse>): EventResponse => ({
  id: "00000000-0000-7000-8000-000000000001",
  eventId: "00000000-0000-7000-8000-000000000002",
  diaryNumber: null,
  createdBy: "alice",
  updatedBy: null,
  createdAt: "2026-08-22T14:31:00.000Z",
  header: "Contact at bridge",
  eventTime: null,
  tags: null,
  hcoeDomains: null,
  admiraltyReliability: null,
  admiraltyAccuracy: null,
  location: null,
  locationPoint: null,
  inputSource: null,
  sourceUri: null,
  type: "form-spotrep",
  data: null,
  ...overrides,
});

test("eventToValues round-trips through buildEvent", () => {
  const values = {
    h: "Contact at bridge",
    t: "2026-08-22T14:30",
    g: ["urgent"],
    p: { lat: 60.2, lng: 24.9 },
    r: "B",
    n: 12,
    c: false,
  };
  expect(eventToValues(config, stored(buildEvent(config, values)))).toEqual(values);
});

test.each(["radio", "select"] as const)("a list on an old event, now a %s field", (input) => {
  const one = descriptor.configSchema.parse({
    fields: [
      { id: "a", kind: "data", label: "Activity", input, options: ["x", "y"], required: true },
    ],
  });
  const single = { data: { activity: ["x"] } } as unknown as EventResponse;
  expect(eventToValues(one, single)).toEqual({ a: "x" });
  const several = { data: { activity: ["x", "y"] } } as unknown as EventResponse;
  expect(eventToValues(one, several)).toEqual({});
  expect(missingRequired(one, {})).toHaveLength(1);
  expect(buildPatch(one, {}, several).data).toEqual({ activity: ["x", "y"] });
  expect(buildPatch(one, { a: "y" }, several).data).toEqual({ activity: "y" });
});

test("eventToValues hides fixed tags from the tags input", () => {
  const values = eventToValues(config, stored({ tags: ["recon", "urgent"] }));
  expect(values.g).toEqual(["urgent"]);
});

test("buildPatch clears emptied inputs and keeps data the form doesn't own", () => {
  const event = stored({
    eventTime: "2026-08-22T14:30:00.000Z",
    tags: ["recon", "urgent"],
    admiraltyReliability: "B",
    data: { "enemy-strength": 12, confirmed: true, team: "alpha", foreign: "keep" },
  });
  const patch = buildPatch(config, { h: "Contact at bridge", n: 20 }, event);
  expect(patch).not.toHaveProperty("header");
  expect(patch.eventTime).toBeNull();
  expect(patch.locationPoint).toBeNull();
  expect(patch.admiraltyReliability).toBeNull();
  expect(patch.tags).toEqual(["recon"]);
  expect(patch.data).toEqual({ "enemy-strength": 20, team: "alpha", foreign: "keep" });
});

test("editing another field leaves the full stored header alone", () => {
  const event = stored({ header: "  " + "x".repeat(90) });
  const values = { ...eventToValues(config, event), n: 20 };
  expect(buildPatch(config, values, event)).not.toHaveProperty("header");
  expect(buildPatch(config, { n: 20 }, event)).not.toHaveProperty("header");
});

test("a form without a header input only applies its default to new events", () => {
  const form: FormConfig = {
    ...config,
    fields: [
      { kind: "event", id: "l", field: "location" },
      { kind: "fixed", id: "fh", target: "header", value: "New report" },
    ],
  };
  const values = { l: "Harbour" };
  expect(buildEvent(form, values).header).toBe("New report");
  expect(buildPatch(form, values, stored({}))).not.toHaveProperty("header");
});

test("explicit headers keep all 90 characters on create and edit", () => {
  const header = "x".repeat(90);
  expect(buildPatch(config, { h: header }, stored({})).header).toBe(header);
  expect(buildEvent(config, { h: header }).header).toBe(header);
});

test("buildPatch leaves columns the form has no input for untouched", () => {
  const patch = buildPatch(
    { reportType: "spotrep", fields: [{ id: "h", kind: "event", field: "header" }] },
    { h: "x" },
    stored({ tags: ["from-elsewhere"], location: "Bridge" }),
  );
  expect(patch).not.toHaveProperty("tags");
  expect(patch).not.toHaveProperty("location");
  expect(patch.data).toBeNull();
});

test("buildPatch keeps an untouched event time instead of rewriting it from the lossy input", () => {
  const event = stored({ eventTime: "2026-10-25T01:30:42.000Z" });
  const values = eventToValues(config, event);
  expect(buildPatch(config, values, event)).not.toHaveProperty("eventTime");
  expect(buildPatch(config, { ...values, t: "2026-10-26T12:00" }, event).eventTime).toBe(
    new Date("2026-10-26T12:00").toISOString(),
  );
});

const ref = { eventId: "6f1c0a52-5c1e-4c1b-9a6e-0d6f2f6a1b11", label: "Drone 1" };

const missionForm = descriptor.configSchema.parse({
  reportType: "mission",
  fields: [
    {
      id: "d",
      kind: "data",
      label: "Drone",
      key: "drone",
      input: "event",
      eventSelect: {
        types: "drone",
        writeBack: [
          { id: "w1", field: "status", value: "in-mission" },
          { id: "w2", field: "mission", set: "reference" },
          { id: "w3", field: " " },
        ],
      },
    },
  ],
}) as FormConfig;

test("an event field stores the reference and loads it back for editing", () => {
  const payload = buildEvent(missionForm, { d: ref });
  expect(payload.data).toEqual({ drone: ref });
  const event = { ...payload, data: payload.data, tags: null, eventTime: null } as EventResponse;
  expect(eventToValues(missionForm, event)).toEqual({ d: ref });
});

test("write-back sets text and the submitted reference, keeping other data", () => {
  const rules = pendingWriteBacks(missionForm, { d: ref });
  expect(rules).toHaveLength(1);
  expect(rules[0]?.target).toEqual(ref);
  const mission = { eventId: "01a1-mission", label: "Recon Bravo" };
  expect(writeBackData({ status: "ready", battery: 80 }, rules[0]?.rules ?? [], mission)).toEqual({
    status: "in-mission",
    battery: 80,
    mission,
  });
  expect(pendingWriteBacks(missionForm, {})).toEqual([]);
});

const takField = {
  id: "i",
  kind: "data",
  label: "Item",
  input: "tak",
  options: [],
  takSetsLocation: true,
} as const satisfies FormField;
const takForm: FormConfig = {
  reportType: "sighting",
  fields: [takField, { id: "p", kind: "event", field: "locationPoint" }],
};

const link = {
  uid: "drone-1",
  callsign: "Hawk",
  cotType: "a-f-A",
  observedAt: "2026-10-14T12:00:00.000Z",
};

test("a TAK item field validates", () => {
  expect(descriptor.configSchema.safeParse(takForm).success).toBe(true);
});

test("a TAK item field stores its link under data.tak and loads it back for editing", () => {
  const values = takPickValues(takForm, takField, link, { lat: 60.2, lng: 24.9 });
  expect(values).toEqual({ i: link, p: { lat: 60.2, lng: 24.9 } });
  const payload = buildEvent(takForm, values);
  expect(payload.data).toEqual({ tak: link });
  expect(payload.locationPoint).toEqual({ lat: 60.2, lng: 24.9 });
  expect(eventToValues(takForm, stored(payload))).toEqual(values);
  expect(buildPatch(takForm, { p: values.p }, stored(payload)).data).toBeNull();
});

test("a TAK item pick leaves Coordinates alone unless the field asks for it", () => {
  const point = { lat: 1, lng: 2 };
  expect(takPickValues(takForm, { ...takField, takSetsLocation: undefined }, link, point)).toEqual({
    i: link,
  });
});

test("a TAK item without a position clears the last item's Coordinates; clearing the item keeps them", () => {
  const values = takPickValues(takForm, takField, link, undefined);
  expect(values).toHaveProperty("p", undefined);
  expect(takPickValues(takForm, takField, undefined, undefined)).not.toHaveProperty("p");
});

describe("multiple choice", () => {
  const config = (input: "multiselect" | "radio"): FormConfig => ({
    ...descriptor.defaultConfig,
    fields: [
      {
        id: "crew",
        kind: "data",
        label: "Crew",
        input,
        options: ["Aino", "Pekka"],
        required: true,
      },
    ],
  });
  const event = (crew: unknown) => ({ header: "x", data: { crew } }) as unknown as EventResponse;

  test("stores a list, leaves an empty one out and asks for it when required", () => {
    const multi = config("multiselect");
    expect(descriptor.configSchema.safeParse(multi).success).toBe(true);
    expect(buildEvent(multi, { crew: ["Aino", "Pekka"] }).data).toEqual({
      crew: ["Aino", "Pekka"],
    });
    expect(buildEvent(multi, { crew: [] }).data).toBeUndefined();
    expect(buildPatch(multi, { crew: [] }, event(["Aino"])).data).toBeNull();
    expect(missingRequired(multi, { crew: [] })).toEqual([{ id: "crew", label: "Crew" }]);
  });

  test("loads an older single value as a list, and a radio pick as it is", () => {
    expect(eventToValues(config("multiselect"), event("Aino"))).toEqual({ crew: ["Aino"] });
    expect(eventToValues(config("radio"), event("Aino"))).toEqual({ crew: "Aino" });
  });

  test.each([
    [[{ name: "Pekka" }], undefined],
    [["Aino", null], ["Aino"]],
    [[1, "1"], ["1"]],
  ])("shows only the text items of %j, and saving keeps the stored list", (crew, shown) => {
    const multi = config("multiselect");
    const values = eventToValues(multi, event(crew));
    expect(values.crew).toEqual(shown);
    expect(unshownValues(multi, values, event(crew))).toEqual([{ id: "crew", kept: true }]);
    expect(buildPatch(multi, values, event(crew)).data).toEqual({ crew });
    // A pick of the user's own replaces the stored list.
    const picked = { crew: ["Pekka"] };
    expect(unshownValues(multi, picked, event(crew))).toEqual([{ id: "crew", kept: false }]);
    expect(buildPatch(multi, picked, event(crew)).data).toEqual(picked);
  });

  test("a value the input can show in full is not flagged", () => {
    const multi = config("multiselect");
    const values = eventToValues(multi, event(["Aino", "Pekka"]));
    expect(unshownValues(multi, values, event(["Aino", "Pekka"]))).toEqual([]);
  });
});

describe("a stored value of the wrong type", () => {
  const field = (input: string, options: string[] = []) =>
    descriptor.configSchema.parse({
      fields: [{ id: "v", kind: "data", label: "Value", key: "v", input, options }],
    });
  const event = (v: unknown) => ({ header: "x", data: { v } }) as unknown as EventResponse;

  test.each([
    ["text", 5, "5"],
    ["textarea", true, "true"],
    ["number", "12", 12],
    ["select", 1, "1", ["1", "2"]],
    ["radio", ["2"], "2", ["1", "2"]],
  ] as [string, unknown, unknown, string[]?][])(
    "%s converts %j to %j",
    (input, stored, value, options = []) => {
      const config = field(input, options);
      expect(eventToValues(config, event(stored))).toEqual({ v: value });
      expect(unshownValues(config, { v: value }, event(stored))).toEqual([]);
    },
  );

  test.each([
    ["text", { a: 1 }],
    ["number", "abc"],
    ["select", "gone", ["1"]],
    ["radio", null, ["1"]],
    ["checkbox", "yes"],
    ["event", "not a reference"],
    ["tak", { uid: 1 }],
    ["images", { imageId: "x" }],
  ] as [string, unknown, string[]?][])(
    "%s hides %j and keeps it on save",
    (input, stored, options = []) => {
      const config = field(input, options);
      const values = eventToValues(config, event(stored));
      expect(values).toEqual({});
      const flagged = stored === null ? [] : [{ id: "v", kept: true }];
      expect(unshownValues(config, values, event(stored))).toEqual(flagged);
      expect(buildPatch(config, values, event(stored)).data).toEqual(
        stored === null ? null : { v: stored },
      );
    },
  );
});

describe("Coordinates entered as MGRS", () => {
  const coordinates = { id: "p", kind: "event" as const, field: "locationPoint" as const };
  const mgrs = { ...coordinates, format: "mgrs" as const };
  const mgrsForm: FormConfig = { reportType: "task", fields: [mgrs] };
  const A = "35VLG 85432 72291";
  const B = "35VLH 4444 3333";
  const pointOf = (text: string) => readMgrs(text)!.point;

  test("is off unless set: the default stays latitude and longitude", () => {
    const parsed = descriptor.configSchema.parse({ fields: [coordinates] });
    expect(parsed.fields[0]).not.toHaveProperty("format");
    expect(isMgrsField(parsed.fields[0]!)).toBe(false);
    expect(isMgrsField(mgrs)).toBe(true);
    expect(descriptor.configSchema.safeParse(mgrsForm).success).toBe(true);
    expect(
      descriptor.configSchema.safeParse({ fields: [{ ...mgrs, format: "utm" }] }).success,
    ).toBe(false);
    // A latitude/longitude form is untouched by MGRS rules.
    const latLng: FormConfig = { reportType: "task", fields: [coordinates] };
    expect(buildEvent(latLng, { p: { lat: 1, lng: 2 } }).locationPoint).toEqual({ lat: 1, lng: 2 });
    expect(invalidMgrs(latLng, { p: { lat: 1, lng: 2 } })).toEqual([]);
  });

  test("stores the reference's point, and refuses text that isn't MGRS", () => {
    expect(buildEvent(mgrsForm, { p: " 35v lg 8543272291" }).locationPoint).toEqual(pointOf(A));
    expect(buildEvent(mgrsForm, {}).locationPoint).toBeUndefined();
    expect(invalidMgrs(mgrsForm, { p: "sillan pohjoispää" })).toEqual([
      { id: "p", label: "Coordinates" },
    ]);
    expect(invalidMgrs(mgrsForm, { p: "35V LH 444 333" })).toHaveLength(1); // coarser than 10 m
    expect(invalidMgrs(mgrsForm, { p: "60.17, 24.94" })).toHaveLength(1); // not MGRS
    expect(invalidMgrs(mgrsForm, { p: A })).toEqual([]);
    expect(invalidMgrs(mgrsForm, { p: "  " })).toEqual([]);
    const required = { ...mgrsForm, fields: [{ ...mgrs, required: true }] };
    expect(missingRequired(required, { p: " " })).toEqual([{ id: "p", label: "Coordinates" }]);
    expect(missingRequired(required, { p: A })).toEqual([]);
  });

  test("an event loads as its 1 m reference, and an untouched field keeps the stored point", () => {
    const event = stored({ type: "form-task", locationPoint: { lat: 60.17, lng: 24.94 } });
    const loaded = eventToValues(mgrsForm, event);
    expect(loaded).toEqual({ p: mgrsAt({ lat: 60.17, lng: 24.94 }) });
    expect(unshownValues(mgrsForm, loaded, event)).toEqual([]);
    expect(buildPatch(mgrsForm, loaded, event)).not.toHaveProperty("locationPoint");
    expect(buildPatch(mgrsForm, { p: B }, event).locationPoint).toEqual(pointOf(B));
    expect(buildPatch(mgrsForm, {}, event).locationPoint).toBeNull();
    // An event without a point loads empty and gets one when given.
    const unplaced = stored({ type: "form-task" });
    expect(eventToValues(mgrsForm, unplaced)).toEqual({});
    expect(buildPatch(mgrsForm, {}, unplaced)).not.toHaveProperty("locationPoint");
    expect(buildPatch(mgrsForm, { p: A }, unplaced).locationPoint).toEqual(pointOf(A));
  });

  test("a point MGRS can't write is not shown, and kept while the field is left alone", () => {
    const polar = stored({ type: "form-task", locationPoint: { lat: 89, lng: 0 } });
    expect(eventToValues(mgrsForm, polar)).toEqual({});
    expect(unshownValues(mgrsForm, {}, polar)).toEqual([{ id: "p", kept: true }]);
    expect(buildPatch(mgrsForm, {}, polar)).not.toHaveProperty("locationPoint");
  });

  test("a TAK item pick fills it in as MGRS", () => {
    const form: FormConfig = { ...takForm, fields: [takField, mgrs] };
    const at = { lat: 60.17, lng: 24.94 };
    expect(takPickValues(form, takField, link, at)).toEqual({ i: link, p: mgrsAt(at) });
    expect(takPickValues(form, takField, link, undefined)).toEqual({ i: link, p: undefined });
  });
});
