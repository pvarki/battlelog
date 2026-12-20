import { beforeEach, expect, test, vi } from "vitest";

// What is known is kept for the page, so each test loads the module afresh.
let clock: typeof import("./server-clock.ts");
beforeEach(async () => {
  vi.resetModules();
  clock = await import("./server-clock.ts");
});

const NOW = Date.parse("2026-12-19T12:00:00Z");
/** An answer the server gave when its own clock read `serverTime`. */
const answer = (serverTime: number | undefined) => ({
  headers: new Headers(
    serverTime === undefined ? {} : { Date: new Date(serverTime).toUTCString() },
  ),
});

test("with no time from the server yet, nothing says the clock is right", () => {
  expect(clock.clockProblem()).toMatch(/server hasn't given its time yet/);
  clock.noteServerDate(answer(undefined), NOW);
  expect(clock.clockProblem()).toMatch(/server hasn't given its time yet/);
});

test("a clock within five minutes of the server's is fine either way", () => {
  clock.noteServerDate(answer(NOW + clock.MAX_CLOCK_OFFSET_MS), NOW);
  expect(clock.clockProblem()).toBeUndefined();
  clock.noteServerDate(answer(NOW - clock.MAX_CLOCK_OFFSET_MS), NOW);
  expect(clock.clockProblem()).toBeUndefined();
});

test("a computer running ahead says so, and by how much", () => {
  clock.noteServerDate(answer(NOW - 7 * 60_000), NOW);
  expect(clock.clockProblem()).toMatch(/computer's clock is 7 min ahead of BattleOps's server/);
});

test("a computer running behind says so in whole minutes, never hours", () => {
  clock.noteServerDate(answer(NOW + 90 * 60_000), NOW);
  expect(clock.clockProblem()).toMatch(/computer's clock is 90 min behind BattleOps's server/);
  clock.noteServerDate(answer(NOW + 150 * 60_000 + 20_000), NOW);
  expect(clock.clockProblem()).toMatch(/is 150 min behind/);
});

test("an answer without a time leaves what was known, and a later one corrects it", () => {
  clock.noteServerDate(answer(NOW + 10 * 60_000), NOW);
  clock.noteServerDate(answer(undefined), NOW);
  expect(clock.clockProblem()).toMatch(/10 min behind/);
  clock.noteServerDate(answer(NOW + 1000), NOW);
  expect(clock.clockProblem()).toBeUndefined();
});

test("a header that is no date changes nothing", () => {
  clock.noteServerDate(answer(NOW + 10 * 60_000), NOW);
  clock.noteServerDate({ headers: new Headers({ Date: "yesterday-ish" }) }, NOW);
  expect(clock.clockProblem()).toMatch(/10 min behind/);
});
