import { beforeEach, expect, test, vi } from "vitest";
import { api } from "../../api.ts";
import { drone } from "./fixtures.ts";
import { dataOf } from "./model.ts";
import { createRecord, editRecord, type Plan } from "./records.ts";

vi.mock("../../api.ts", () => ({
  api: { events: { $post: vi.fn(), ":eventId": { $get: vi.fn(), $patch: vi.fn() } } },
}));

const response = (status: number, body: unknown) =>
  ({ ok: status < 300, status, json: async () => body }) as never;
const get = vi.mocked(api.events[":eventId"].$get);
const patch = vi.mocked(api.events[":eventId"].$patch);

beforeEach(() => vi.resetAllMocks());

test("an edit is planned on the latest version and saved against it; a 409 plans again", async () => {
  const v1 = drone("DR-01", "vapaa");
  const v2 = { ...v1, id: "v2", data: { tunnus: "DR-01", tila: "huolto" } };
  get.mockResolvedValueOnce(response(200, v1)).mockResolvedValueOnce(response(200, v2));
  patch.mockResolvedValueOnce(response(409, {})).mockResolvedValueOnce(response(200, {}));
  const plan = vi.fn<Plan>((row) => ({ data: { ...dataOf(row), x: 1 } }));
  expect(await editRecord(v1.eventId, plan)).toEqual({ ok: true });
  expect(plan).toHaveBeenCalledTimes(2);
  expect(patch.mock.calls[1]![0]).toEqual({
    param: { eventId: v1.eventId },
    json: { data: { tunnus: "DR-01", tila: "huolto", x: 1 }, baseId: "v2" },
  });
});

test("a refused plan saves nothing; failures come back as a message", async () => {
  get.mockResolvedValue(response(200, drone("DR-01", "vapaa")));
  expect(await editRecord("x", () => ({ error: "Ei" }))).toEqual({ ok: false, message: "Ei" });
  expect(patch).not.toHaveBeenCalled();
  patch.mockRejectedValue(new Error("offline"));
  expect(await editRecord("x", (r) => ({ data: dataOf(r) }))).toEqual({
    ok: false,
    message: "Tallennus epäonnistui",
  });
  vi.mocked(api.events.$post).mockResolvedValue(response(400, { error: "header puuttuu" }));
  expect(await createRecord({ header: "", type: "drone", data: {} })).toEqual({
    ok: false,
    message: "header puuttuu",
  });
});
