import { expect, test } from "vitest";
import { GUIDE_ORDER, GUIDES } from "./guides.ts";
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

test("leaving a page drops its waiting guide and closes the one on screen", () => {
  const s = { open: "basics" as const, queue: ["events" as const] };
  expect(withdraw(s, "events")).toEqual({ open: "basics", queue: [] });
  expect(withdraw(s, "basics")).toEqual({ open: "events", queue: [] });
  expect(withdraw(s, "rss")).toBe(s);
});

test("every guide step has a title and a short text", () => {
  for (const guide of Object.values(GUIDES)) {
    expect(guide.steps.length, guide.id).toBeGreaterThan(0);
    for (const step of guide.steps) {
      expect(step.title && step.body, guide.id).toBeTruthy();
      // Longer texts make the card grow and shrink from step to step.
      expect(step.body.length, step.title).toBeLessThanOrEqual(170);
    }
  }
});

test("a guide starts on a welcome card and ends on the button that reopens it", () => {
  for (const guide of Object.values(GUIDES)) {
    // The page may still be loading when a guide opens on a first visit.
    expect(guide.steps[0]?.target, guide.id).toBeUndefined();
    expect(guide.steps.at(-1)?.title, guide.id).toBe("Help");
  }
});

test("a step that changes the screen also changes it back", () => {
  for (const guide of Object.values(GUIDES)) {
    for (const step of guide.steps) {
      if (step.enter) expect(step.leave, step.title).toBeDefined();
    }
  }
});

test("every guide has a place in the queue", () => {
  expect([...GUIDE_ORDER].sort()).toEqual(Object.keys(GUIDES).sort());
});
