import { expect, test } from "vitest";
import type { EventResponse } from "../api.ts";
import { dataValue, type EventFilter, matchesEventFilter, queryFor } from "./filter.ts";

test("dataValue resolves dot paths and blanks missing or non-scalar values", () => {
  const data = { casualties: { total: 3, list: [1, 2] }, ok: false, note: "hi" };
  expect(dataValue(data, "note")).toBe("hi");
  expect(dataValue(data, "casualties.total")).toBe("3");
  expect(dataValue(data, "ok")).toBe("false");
  expect(dataValue(data, "casualties")).toBe("");
  expect(dataValue(data, "casualties.list")).toBe("");
  expect(dataValue(data, "missing.path")).toBe("");
  expect(dataValue(null, "anything")).toBe("");
});

const base: EventFilter = {};
const row = (over: Partial<EventResponse>): EventResponse =>
  ({
    header: "Contact at bridge",
    type: "foe-movement",
    tags: ["1.K"],
    createdBy: "cn",
    eventTime: "2026-08-20T10:00:00.000Z",
    createdAt: "2026-08-20T11:00:00.000Z",
    ...over,
  }) as EventResponse;

test("matchesEventFilter mirrors the query semantics", () => {
  expect(matchesEventFilter(row({}), base)).toBe(true);
  expect(matchesEventFilter(row({}), { ...base, types: ["foe-movement"] })).toBe(true);
  expect(matchesEventFilter(row({ type: null }), { ...base, types: ["foe-movement"] })).toBe(false);
  expect(matchesEventFilter(row({}), { ...base, tags: ["2.K", "1.K"] })).toBe(true);
  expect(matchesEventFilter(row({ tags: null }), { ...base, tags: ["1.K"] })).toBe(false);
  expect(matchesEventFilter(row({}), { ...base, search: "AT BRIDGE" })).toBe(true);
  expect(matchesEventFilter(row({}), { ...base, search: "mortar" })).toBe(false);
  expect(matchesEventFilter(row({}), { ...base, createdBy: "someone-else" })).toBe(false);
});

test("matchesEventFilter extras narrow on top of config filters", () => {
  const config = { ...base, types: ["foe-movement", "own-movement"], tags: ["1.K"] };
  // extras narrow types within the config set
  expect(matchesEventFilter(row({}), config, { types: ["foe-movement"] })).toBe(true);
  expect(matchesEventFilter(row({}), config, { types: ["own-movement"] })).toBe(false);
  // extra tags are a second any-of group ANDed with the config's
  expect(matchesEventFilter(row({ tags: ["1.K", "2.K"] }), config, { tags: ["2.K"] })).toBe(true);
  expect(matchesEventFilter(row({}), config, { tags: ["2.K"] })).toBe(false);
  // extra search and createdBy apply alongside config
  expect(matchesEventFilter(row({}), base, { search: "bridge" })).toBe(true);
  expect(matchesEventFilter(row({}), base, { search: "mortar" })).toBe(false);
  expect(matchesEventFilter(row({}), base, { createdBy: "cn" })).toBe(true);
  expect(matchesEventFilter(row({}), base, { createdBy: "other" })).toBe(false);
});

test("matchesEventFilter extras filter on time ranges", () => {
  // datetime-local strings parse as local time; use explicit offsets here to stay hermetic
  expect(matchesEventFilter(row({}), base, { eventTimeFrom: "2026-08-20T09:00Z" })).toBe(true);
  expect(matchesEventFilter(row({}), base, { eventTimeFrom: "2026-08-20T12:00Z" })).toBe(false);
  expect(matchesEventFilter(row({}), base, { eventTimeTo: "2026-08-20T09:00Z" })).toBe(false);
  // rows without an eventTime are excluded when an eventTime bound is set
  expect(
    matchesEventFilter(row({ eventTime: null }), base, { eventTimeFrom: "2026-08-20T09:00Z" }),
  ).toBe(false);
  expect(matchesEventFilter(row({}), base, { createdAtFrom: "2026-08-20T10:30Z" })).toBe(true);
  expect(matchesEventFilter(row({}), base, { createdAtTo: "2026-08-20T10:30Z" })).toBe(false);
});

test("queryFor emits csv params and omits empty filters", () => {
  expect(queryFor(base)).toEqual({});
  expect(queryFor({ ...base, types: ["a", "b"], tags: ["x"], search: "s" })).toEqual({
    types: "a,b",
    tags: "x",
    search: "s",
  });
});

test("queryFor sends config filters plus extras' time ranges and gap-fillers", () => {
  // config filters stay authoritative server-side; extras narrow client-side,
  // except time ranges (extras-only) and search/createdBy when config left them empty
  expect(
    queryFor({ ...base, types: ["a"], search: "cfg" }, { types: ["b"], search: "extra" }),
  ).toEqual({ types: "a", search: "cfg" });
  expect(queryFor(base, { search: "extra", createdBy: "cn" })).toEqual({
    search: "extra",
    createdBy: "cn",
  });
  expect(
    queryFor(base, { eventTimeFrom: "2026-08-20T09:00", createdAtTo: "2026-08-21T00:00" }),
  ).toEqual({
    eventTimeFrom: "2026-08-20T09:00",
    createdAtTo: "2026-08-21T00:00",
  });
});

test("data filters apply only with a type and skip half-typed rows", () => {
  const filters = [
    { id: "a", path: "status", value: "inside" },
    { id: "b", path: "pax", value: "" },
  ];
  const inside = row({ type: "form-presence", data: { status: "inside", pax: 3 } });
  const left = row({ type: "form-presence", data: { status: "left" } });

  const untyped = { ...base, dataFilters: filters };
  expect(queryFor(untyped)).not.toHaveProperty("data");
  expect(matchesEventFilter(left, untyped)).toBe(true);

  const typed = { ...untyped, types: ["form-presence"] };
  expect(JSON.parse(queryFor(typed).data as string)).toEqual({ status: "inside" });
  expect(matchesEventFilter(inside, typed)).toBe(true);
  expect(matchesEventFilter(left, typed)).toBe(false);
});

test("a data filter matches a list that contains its value", () => {
  const filter: EventFilter = {
    types: ["form-report"],
    dataFilters: [{ id: "d1", path: "crew", value: "Pekka" }],
  };
  const row = (crew: unknown) =>
    ({ type: "form-report", header: "x", data: { crew } }) as unknown as EventResponse;
  expect(matchesEventFilter(row(["Aino", "Pekka"]), filter)).toBe(true);
  expect(matchesEventFilter(row(["Aino"]), filter)).toBe(false);
  expect(dataValue({ crew: ["Aino", "Pekka"] }, "crew")).toBe("Aino, Pekka");
});
