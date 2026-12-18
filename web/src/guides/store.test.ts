import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { GUIDES } from "./guides.ts";
import { dequeue, enqueue, withdraw } from "./store.ts";

const empty = { open: null, queue: [] };

test("the first request opens; later ones wait in tour order", () => {
  // The Events page's effect runs before the shell's on a first visit there.
  const s = enqueue(empty, ["events", "basics"]);
  expect(s).toEqual({ open: "basics", queue: ["events"] });
  expect(enqueue(s, ["edit"])).toEqual({ open: "basics", queue: ["edit", "events"] });
});

test("a guide on screen or already waiting is not queued twice", () => {
  const s = { open: "basics" as const, queue: ["events" as const] };
  expect(enqueue(s, ["basics", "events"])).toBe(s);
});

test("closing shows the next waiting guide", () => {
  expect(dequeue({ open: "basics", queue: ["edit", "events"] })).toEqual({
    open: "edit",
    queue: ["events"],
  });
  expect(dequeue({ open: "events", queue: [] })).toEqual(empty);
});

test("leaving a page drops its waiting guide but never the one on screen", () => {
  const s = { open: "basics" as const, queue: ["events" as const] };
  expect(withdraw(s, "events")).toEqual({ open: "basics", queue: [] });
  expect(withdraw(s, "basics")).toBe(s);
});

test("every guide step has a title, a text and a screenshot", () => {
  for (const guide of Object.values(GUIDES)) {
    expect(guide.steps.length, guide.id).toBeGreaterThan(0);
    for (const step of guide.steps) {
      expect(step.title && step.body, guide.id).toBeTruthy();
      // Two lines of the dialog: longer texts make it grow and shrink per step.
      expect(step.body.length, step.title).toBeLessThanOrEqual(170);
      expect(step.image, step.title).toMatch(new RegExp(`^${guide.id}-\\d+\\.jpg$`));
      expect(existsSync(new URL(`../../public/guide/${step.image}`, import.meta.url))).toBe(true);
    }
  }
});
