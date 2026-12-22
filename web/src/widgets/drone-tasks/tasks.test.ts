import { expect, test } from "vitest";
import { task } from "../drone-shared/fixtures.ts";
import { sentBy } from "../drone-shared/model.ts";
import { ageOf, chipOf, ownRows, queueRows, sentAt, waitedLong } from "./tasks.ts";

const at = (hhmm: string) => `2026-12-20T${hhmm}:00.000Z`;
const sent = (hhmm: string, data: Record<string, unknown>, createdBy = "HQ-1") =>
  task(data, { eventTime: at(hhmm), createdAt: at("23:00"), createdBy });

test("the send time is the event time; createdAt (the latest version's) only without one", () => {
  expect(sentAt(sent("17:00", {}))).toBe(Date.parse(at("17:00")));
  expect(sentAt(task({}, { eventTime: null, createdAt: at("16:00") }))).toBe(
    Date.parse(at("16:00")),
  );
  expect(ageOf(sent("17:00", {}), Date.parse(at("17:06")))).toBe(6 * 60_000);
  // A clock behind the server never shows a negative age.
  expect(ageOf(sent("17:00", {}), Date.parse(at("16:59")))).toBe(0);
});

test("the queue lists requests only, urgent first, then the longest waiting", () => {
  const old = sent("17:00", { tila: "Pyyntö", prioriteetti: "normaali" });
  const fresh = sent("17:30", { tila: "Pyyntö" });
  const urgentNew = sent("17:40", { tila: "Pyyntö", prioriteetti: "Kiireellinen" });
  const urgentOld = sent("17:20", { tila: "Pyyntö", prioriteetti: "kiireellinen" });
  const assigned = sent("16:00", { tila: "Kohdistettu" });
  expect(queueRows([fresh, assigned, urgentNew, old, urgentOld])).toEqual([
    urgentOld,
    urgentNew,
    old,
    fresh,
  ]);
});

test("chips: Odottaa is Pyyntö, Valmiit Raportoitu, Aktiiviset the rest; Peruttu is in none", () => {
  expect(chipOf("Pyyntö")).toBe("Odottaa");
  expect(chipOf("Kohdistettu")).toBe("Aktiiviset");
  expect(chipOf("Valmis lähtöön")).toBe("Aktiiviset");
  expect(chipOf("Lennossa")).toBe("Aktiiviset");
  expect(chipOf("Raportoitu")).toBe("Valmiit");
  expect(chipOf("Peruttu")).toBeUndefined();
  expect(chipOf(undefined)).toBeUndefined();
});

test("own tasks are those the callsign sent, by chip, newest first, with counts", () => {
  const a = sent("17:00", { tila: "Lennossa" }, "hq-1");
  const b = sent("17:30", { tila: "Kohdistettu" });
  const c = sent("17:10", { tila: "Pyyntö" });
  const d = sent("16:00", { tila: "Raportoitu" });
  const cancelled = sent("16:30", { tila: "Peruttu" });
  const others = sent("17:50", { tila: "Pyyntö" }, "HQ-2");
  const { rows, counts } = ownRows([a, b, c, d, cancelled, others], " HQ-1 ");
  expect(rows).toEqual({ Aktiiviset: [b, a], Odottaa: [c], Valmiit: [d] });
  expect(counts).toEqual({ Aktiiviset: 2, Odottaa: 1, Valmiit: 1 });
  expect(sentBy(a, "")).toBe(false);
});

test("a request's age turns long at the threshold; other statuses never do", () => {
  const now = Date.parse(at("17:30"));
  const request = sent("17:00", { tila: "Pyyntö" });
  expect(waitedLong(request, now, 30)).toBe(true);
  expect(waitedLong(request, now, 31)).toBe(false);
  expect(waitedLong(sent("16:00", { tila: "Lennossa" }), now, 30)).toBe(false);
});
