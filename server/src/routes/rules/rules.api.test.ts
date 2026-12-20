import "varlock/auto-load";
import { eq, inArray } from "drizzle-orm";
import { v7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { eventRules, events, reservations, ruleAudit } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventResponseSchema } from "../events/events.apiSchema.ts";

const app = createApp(),
  actor = "rules-" + v7(),
  sourceType = actor + "-request",
  targetType = actor + "-item";
const json = { "Content-Type": "application/json", "x-clientcert-dn": "CN=" + actor };
const body = (path: string, data: unknown, method = "POST") =>
  app.request("/api/v1/" + path, { method, headers: json, body: JSON.stringify(data) });
const rule = {
  name: actor,
  sourceType,
  field: "state",
  active: "assigned",
  completed: "returned",
  enabled: true,
  targets: ["item", "other"].map((reference) => ({
    reference,
    targetType,
    field: "status",
    eligible: ["free"],
    active: "booked",
    released: "free",
    completed: reference === "item" ? "charging" : "free",
    exclusive: true,
  })),
};
const manage = (preview: boolean) =>
  app.request("/api/v1/event-rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rule, preview }),
  });
const create = async (header: string, type: string, data: unknown) => {
  const res = await body("events", { header, type, data });
  expect(res.status).toBe(201);
  return eventResponseSchema.parse(await res.json());
};
const get = async (id: string) =>
  eventResponseSchema.parse(await (await app.request("/api/events/" + id)).json());
describe.runIf(await checkDbUp("reservation rules"))("event reservation rules", () => {
  afterAll(async () => {
    const owned = db.select({ id: events.id }).from(events).where(eq(events.createdBy, actor));
    await db.delete(ruleAudit).where(inArray(ruleAudit.sourceVersion, owned));
    await db.delete(reservations).where(inArray(reservations.sourceId, owned));
    await db.delete(events).where(eq(events.createdBy, actor));
    await db.delete(eventRules).where(eq(eventRules.name, actor));
    await pool.end();
  });
  test("preview rolls back, activation reconciles, conflicting claims and reference swaps are atomic", async () => {
    const first = await create("First", targetType, { status: "free", keep: 7 });
    const second = await create("Second", targetType, { status: "free" });
    const third = await create("Third", targetType, { status: "free" });
    const blocked = await create("Unavailable", targetType, { status: "repair" });
    const ref = (e: typeof first) => ({ eventId: e.eventId, label: e.header });
    const data = { state: "assigned", item: ref(first) };
    const original = await create("Existing", sourceType, data);
    expect((await body("event-rules", { rule, preview: false })).status).toBe(403);
    const preview = await manage(true);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ count: 1 });
    expect((await get(first.eventId)).data.status).toBe("free");
    expect((await manage(false)).status).toBe(200);
    expect((await get(first.eventId)).data).toEqual({ status: "booked", keep: 7 });
    const patch = (id: string, data: unknown) => body("events/" + id, { data }, "PATCH");
    expect((await patch(first.eventId, { status: "free" })).status).toBe(409);
    expect(
      (await patch(original.eventId, { state: "assigned", item: ref(second), other: ref(blocked) }))
        .status,
    ).toBe(409);
    expect((await get(original.eventId)).id).toBe(original.id);
    expect((await get(first.eventId)).data.status).toBe("booked");
    expect((await get(second.eventId)).data.status).toBe("free");
    expect((await patch(original.eventId, { state: "assigned", item: ref(second) })).status).toBe(
      200,
    );
    expect((await get(first.eventId)).data.status).toBe("free");
    const booked = await get(second.eventId);
    expect(
      (await patch(original.eventId, { state: "assigned", item: ref(second), note: "edited" }))
        .status,
    ).toBe(200);
    expect((await get(second.eventId)).id).toBe(booked.id);
    const attempts = await Promise.all(
      ["A", "B"].map(
        async (header) =>
          await body("events", {
            type: sourceType,
            header,
            data: { state: "assigned", item: ref(first), other: ref(third) },
          }),
      ),
    );
    expect(attempts.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await attempts.find((r) => r.status === 409)!.json()).toMatchObject({
      code: "rule_conflict",
      resourceId: first.eventId,
    });
    const winner = eventResponseSchema.parse(await attempts.find((r) => r.status === 201)!.json());
    expect((await patch(winner.eventId, { state: "returned", other: ref(third) })).status).toBe(
      200,
    );
    expect((await get(first.eventId)).data.status).toBe("charging");
    expect((await get(third.eventId)).data.status).toBe("free");
    expect((await patch(original.eventId, { state: "assigned", item: null })).status).toBe(200);
    expect((await get(second.eventId)).data.status).toBe("free");
    expect((await patch(original.eventId, { state: "assigned", item: ref(second) })).status).toBe(
      200,
    );
    const [saved] = await db.select().from(eventRules).where(eq(eventRules.sourceType, sourceType));
    const disable = (preview: boolean) =>
      app.request("/api/v1/event-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: saved!.id,
          version: saved!.version,
          preview,
          rule: { ...rule, enabled: false },
        }),
      });
    // What the list returns, saved back as it is, changes nothing.
    const listed = async () => {
      const res = await app.request("/api/v1/event-rules", {
        headers: { "x-clientcert-dn": "CN=" + actor },
      });
      const { rules } = (await res.json()) as { rules: (typeof saved & { held: unknown })[] };
      return rules.find((r) => r!.id === saved!.id)!;
    };
    const { held, id, version, ...found } = (await listed()) as typeof saved & { held: unknown };
    const { name, sourceType: from, field, active, completed, targets, enabled } = found;
    const stored = { name, sourceType: from, field, active, completed, targets, enabled };
    expect(held).toEqual({ reservations: 1, events: 1 });
    const before = await get(second.eventId);
    const again = await app.request("/api/v1/event-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, version, rule: stored, preview: false }),
    });
    expect(await again.json()).toMatchObject({ count: 0 });
    expect((await get(second.eventId)).id).toBe(before.id);
    Object.assign(saved!, await listed());
    expect((await disable(true)).status).toBe(200);
    expect((await get(second.eventId)).data.status).toBe("booked");
    expect((await disable(false)).status).toBe(200);
    expect((await get(second.eventId)).data.status).toBe("free");
  });
  test("cascades typed values, then rolls a circular change back", async () => {
    const a = actor + "-switch",
      b = actor + "-count",
      c = actor + "-indicator";
    const configure = async (
      from: string,
      when: string,
      to: string,
      active: string,
      released: string,
      valueType: string,
    ) => {
      const response = await app.request("/api/v1/event-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule: {
            name: actor,
            enabled: true,
            sourceType: from,
            field: "data.value",
            active: when,
            completed: "",
            targets: [
              {
                reference: "next",
                targetType: to,
                field: "value",
                eligible: [],
                active,
                released,
                completed: "",
                exclusive: false,
                valueType,
              },
            ],
          },
        }),
      });
      expect(response.status).toBe(200);
    };
    const indicator = await create("Indicator", c, { value: false });
    const count = await create("Count", b, { value: 0, next: indicator.eventId });
    const toggle = await create("Switch", a, { value: "off", next: count.eventId });
    const patch = (id: string, data: unknown) => body("events/" + id, { data }, "PATCH");
    await patch(indicator.eventId, { value: false, next: toggle.eventId });
    await configure(a, "on", b, "1", "0", "number");
    await configure(b, "1", c, "true", "false", "boolean");
    expect((await patch(toggle.eventId, { value: "on", next: count.eventId })).status).toBe(200);
    expect((await get(count.eventId)).data.value).toBe(1);
    expect((await get(indicator.eventId)).data.value).toBe(true);
    await patch(toggle.eventId, { value: "off", next: count.eventId });
    await configure(c, "true", a, "on", "", "text");
    expect((await patch(toggle.eventId, { value: "on", next: count.eventId })).status).toBe(409);
    expect((await get(toggle.eventId)).data.value).toBe("off");
    expect((await get(count.eventId)).data.value).toBe(0);
    expect((await get(indicator.eventId)).data.value).toBe(false);
  });
});
