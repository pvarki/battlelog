// @vitest-environment happy-dom
// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December.
process.env.TZ = "Europe/Helsinki";

// The markup is parsed back into a DOM so that a test reads one element's own text, not a substring of the page.

import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import type { ItemFacts } from "./board/facts.ts";
import type { Copy, CorridorCard } from "./board/history.ts";
import type { Held } from "./board/read.ts";
import { type DeskSetup, NO_SETUP } from "./board/setup.ts";
import type { History } from "./board/use-history.ts";
import { ItemPanel, ItemPanelBody } from "./ItemPanel.tsx";
import type { MissionState, UavopsMission, UavopsQuota } from "./wire/uavops.ts";

const ms = (iso: string): number => Date.parse(iso);
const sec = (iso: string): number => Date.parse(iso) / 1000;

// Friday 18 December 2026, 14:00 in Helsinki.
const NOW = ms("2026-12-18T14:00:00+02:00");

const FACTS: ItemFacts = {
  kind: "mission",
  uid: `uavops.${"4".padStart(32, "0")}`,
  modified: sec("2026-12-18T05:52:00+02:00"),
  title: "Recon 4 on Truck",
  facts: [
    { label: "State", text: "Done" },
    { label: "Team", text: "2R/1J" },
    { label: "Window", text: "0503 to 0700" },
    { label: "Height", text: "120 m" },
    { label: "Corridor", text: "Lehto" },
    { label: "Asked by", text: "ALPHA-1 at 0451" },
    { label: "Result", text: "Done as planned" },
    { label: "Comment", text: "Two trucks under nets by the barn" },
  ],
};

const copy = (
  at: string,
  state: MissionState,
  over: Partial<UavopsMission> = {},
): Held<UavopsMission> => ({
  item: {
    k: "mis",
    uid: FACTS.uid,
    points: [],
    number: 4,
    kind: "recon",
    state,
    start: sec("2026-12-18T04:00:00+02:00"),
    end: sec("2026-12-18T08:00:00+02:00"),
    modified: sec(`2026-12-18T${at}:00+02:00`),
    priority: "normal",
    ...over,
  },
  time: ms(`2026-12-18T${at}:30+02:00`),
  type: "b-m-r",
});

const FOUR = [
  copy("04:58", "acc", { changedBy: "CHARLIE-3" }),
  copy("05:05", "exe", { changedBy: "CHARLIE-3" }),
  copy("05:48", "lnd", { changedBy: "CHARLIE-3" }),
  copy("05:52", "done", { changedBy: "CHARLIE-3" }),
];

const render = (facts: ItemFacts, history: History, setup: DeskSetup = NO_SETUP) => {
  const html = renderToStaticMarkup(
    <MantineProvider theme={theme}>
      <ItemPanelBody facts={facts} history={history} setup={setup} now={NOW} />
    </MantineProvider>,
  );
  const page = document.createElement("div");
  page.innerHTML = html;
  return { html, page };
};

const loaded = (copies: Copy[]): History => ({ state: "loaded", copies });

/** The history's lines as the timeline draws them. */
const lines = (page: HTMLElement): string[] =>
  [...page.querySelectorAll(".mantine-Timeline-itemTitle")].map((el) => el.textContent ?? "");

const heading = (page: HTMLElement): HTMLElement | null =>
  page.querySelector<HTMLElement>("h3.section-heading");

/** What stands in the head over the lines: the heading and, when there is one, its count. */
const head = (page: HTMLElement): string[] =>
  [...(heading(page)?.parentElement?.children ?? [])].map((el) => el.textContent ?? "");

describe("the facts", () => {
  test("stand as a list of label and value, in order", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const list = page.querySelector("dl");
    expect(list).toBeTruthy();
    const dt = [...page.querySelectorAll("dt")].map((el) => el.textContent);
    const dd = [...page.querySelectorAll("dd")].map((el) => el.textContent);
    expect(dt).toEqual([
      "State",
      "Team",
      "Window",
      "Height",
      "Corridor",
      "Asked by",
      "Result",
      "Comment",
    ]);
    expect(dd).toEqual([
      "Done",
      "2R/1J",
      "0503 to 0700",
      "120 m",
      "Lehto",
      "ALPHA-1 at 0451",
      "Done as planned",
      "Two trucks under nets by the barn",
    ]);
    // The order of the page is label, value, label, value.
    expect([...(list?.querySelectorAll("dt, dd") ?? [])].map((el) => el.tagName)).toEqual(
      Array.from({ length: 8 }, () => ["DT", "DD"]).flat(),
    );
  });

  test("keep the label column's width, whatever facts a mission has", () => {
    const columns = (facts: ItemFacts["facts"]) =>
      render({ ...FACTS, facts }, loaded(FOUR))
        .page.querySelector("dl")
        ?.getAttribute("style")
        ?.match(/grid-template-columns:([^;]*)/)?.[1];
    const fixed = "6.5rem minmax(0, 1fr)";
    expect(columns(FACTS.facts)).toBe(fixed);
    expect(columns([{ label: "Window", text: "1000 to 1100" }])).toBe(fixed);
    expect(columns([{ label: "Asked by", text: "ALPHA-1" }])).toBe(fixed);
  });

  test("draw only the facts they are given", () => {
    const { page } = render(
      { ...FACTS, facts: [{ label: "Window", text: "1000 to 1100" }] },
      loaded(FOUR),
    );
    expect([...page.querySelectorAll("dt")].map((el) => el.textContent)).toEqual(["Window"]);
    expect([...page.querySelectorAll("dd")].map((el) => el.textContent)).toEqual(["1000 to 1100"]);
  });

  test("are two columns, the label dimmed and the value wrapping anywhere", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const list = page.querySelector("dl");
    expect(list?.getAttribute("style")).toContain("display:grid");
    expect(list?.getAttribute("style")).toContain("grid-template-columns:6.5rem minmax(0, 1fr)");
    for (const dt of page.querySelectorAll("dt")) {
      expect(dt.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    }
    for (const dd of page.querySelectorAll("dd")) {
      expect(dd.getAttribute("style")).toContain("overflow-wrap:anywhere");
      expect(dd.getAttribute("style")).not.toContain("color:");
    }
  });
});

describe("the body", () => {
  test("starts with the facts: the row's own line is not drawn, for it repeats them", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const [first] = [...(page.querySelector(".mantine-Stack-root")?.children ?? [])];
    expect(first?.tagName).toBe("DL");
    expect(page.querySelector(".mantine-Badge-root")).toBeNull();
    expect([...page.querySelectorAll("p")].some((p) => p.textContent?.includes(", "))).toBe(false);
  });

  test("does not draw the title: that is the drawer's", () => {
    expect(render(FACTS, loaded(FOUR)).html).not.toContain("Recon 4 on Truck");
  });
});

describe("the drawer", () => {
  const onClose = (): void => {};
  /**
   * What the panel returns, called as a function inside a render: the build's compiler memoizes a component by a cache
   * that only a render provides. Nothing is mounted and no DOM is made.
   */
  const drawerOf = (facts: ItemFacts | undefined, close = onClose) => {
    const seen = vi.fn();
    const Probe = () => {
      seen(ItemPanel({ facts, history: loaded(FOUR), setup: NO_SETUP, now: NOW, onClose: close }));
      return null;
    };
    renderToStaticMarkup(<Probe />);
    return seen.mock.calls[0]?.[0] as ReturnType<typeof ItemPanel>;
  };

  test("is open at the right edge, at medium size, while there are facts", () => {
    const drawer = drawerOf(FACTS);
    expect(drawer.props.opened).toBe(true);
    expect(drawer.props.position).toBe("right");
    expect(drawer.props.size).toBe("md");
  });

  test("is not open without facts", () => {
    const drawer = drawerOf(undefined);
    expect(drawer.props.opened).toBe(false);
    expect(drawer.props.position).toBe("right");
    expect(drawer.props.size).toBe("md");
    expect(drawer.props.title).toBeFalsy();
    expect(drawer.props.children).toBeFalsy();
  });

  test("closes through the handler it is given", () => {
    const close = vi.fn();
    const drawer = drawerOf(FACTS, close);
    expect(drawer.props.onClose).toBe(close);
    drawer.props.onClose();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("holds the body of the facts it is given", () => {
    const body = drawerOf(FACTS).props.children;
    expect(body.type).toBe(ItemPanelBody);
    expect(body.props).toEqual({ facts: FACTS, history: loaded(FOUR), setup: NO_SETUP, now: NOW });
  });

  test("is titled with the facts' title, drawn bold at medium size", () => {
    const title = drawerOf(FACTS).props.title;
    expect(title.props.children).toBe("Recon 4 on Truck");
    expect(title.props.fw).toBe(600);
    expect(title.props.fz).toBe("md");
    const page = document.createElement("div");
    page.innerHTML = renderToStaticMarkup(<MantineProvider theme={theme}>{title}</MantineProvider>);
    const text = page.querySelector(".mantine-Text-root");
    expect(text?.textContent).toBe("Recon 4 on Truck");
    const style = text?.getAttribute("style") ?? "";
    expect(style).toContain("font-weight:600");
    expect(style).toContain("font-size:var(--mantine-font-size-md)");
  });

  test("draws a title from the wire as text", () => {
    const nasty = '<img src=x onerror="alert(1)">';
    const title = drawerOf({ ...FACTS, title: nasty }).props.title;
    const html = renderToStaticMarkup(<MantineProvider theme={theme}>{title}</MantineProvider>);
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain("<img");
  });
});

describe("the history", () => {
  test("is headed History from TAK as a section heading, under the facts and a divider", () => {
    const { page, html } = render(FACTS, loaded(FOUR));
    expect(heading(page)?.textContent).toBe("History from TAK");
    expect(page.querySelector(".mantine-Divider-root")).toBeTruthy();
    expect(html.indexOf("<dl")).toBeLessThan(html.indexOf("mantine-Divider-root"));
    expect(html.indexOf("mantine-Divider-root")).toBeLessThan(html.indexOf("History from TAK"));
    expect(html.indexOf("History from TAK")).toBeLessThan(html.indexOf("0458 Accepted"));
  });

  test("while it is read says so with a small loader, and shows no line", () => {
    const { page, html } = render(FACTS, { state: "reading" });
    expect(page.textContent).toContain("Reading the history");
    expect(html).toContain("mantine-Loader-root");
    expect(page.querySelector(".mantine-Timeline-root")).toBeNull();
    expect(head(page)).toEqual(["History from TAK"]);
  });

  test("shows the facts while the history is read", () => {
    const { page } = render(FACTS, { state: "reading" });
    expect(page.querySelectorAll("dt")).toHaveLength(8);
    expect(page.querySelectorAll("dd")).toHaveLength(8);
  });

  test("when TAK did not answer says so in one stale notice, with no line and no count", () => {
    const { page, html } = render(FACTS, { state: "failed" });
    const words = "TAK did not answer. The history is not shown.";
    const notice = [...page.querySelectorAll("p")].find((p) => p.textContent === words);
    expect(notice).toBeTruthy();
    expect(notice?.parentElement?.querySelector("svg.tabler-icon-cloud-off")).toBeTruthy();
    expect(html.split(words)).toHaveLength(2);
    expect(page.querySelector(".mantine-Timeline-root")).toBeNull();
    expect(html).not.toContain("mantine-Loader-root");
    expect(head(page)).toEqual(["History from TAK"]);
    expect(page.querySelectorAll("dt")).toHaveLength(8);
  });

  test("when TAK holds no copy says so in one dimmed line, with no count", () => {
    const { page, html } = render(FACTS, loaded([]));
    const line = [...page.querySelectorAll("p")].find(
      (p) => p.textContent === "TAK holds no earlier versions.",
    );
    expect(line).toBeTruthy();
    expect(line?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    expect(page.querySelector(".mantine-Timeline-root")).toBeNull();
    expect(html).not.toContain("mantine-Loader-root");
    expect(html).not.toContain("did not answer");
    expect(head(page)).toEqual(["History from TAK"]);
  });

  test("when every copy is dropped says it holds none", () => {
    const ahead = copy("05:00", "acc", { modified: sec("2026-12-18T16:00:00+02:00") });
    expect(render(FACTS, loaded([ahead])).page.textContent).toContain(
      "TAK holds no earlier versions.",
    );
  });

  test("draws one timeline item per line, oldest first, the line's text as its title", () => {
    const { page } = render(FACTS, loaded(FOUR));
    expect(lines(page)).toEqual([
      "0458 Accepted by CHARLIE-3",
      "0505 Flying by CHARLIE-3",
      "0548 Landed by CHARLIE-3",
      "0552 Done by CHARLIE-3",
    ]);
    expect(page.querySelectorAll(".mantine-Timeline-item")).toHaveLength(4);
  });

  test("draws a copy's lines as the model gives them: collapsed, with no result in a state's line", () => {
    const { page } = render(
      FACTS,
      loaded([
        copy("05:52", "done", { result: "full", changedBy: "CHARLIE-3" }),
        copy("04:58", "acc"),
        copy("04:59", "acc"),
      ]),
    );
    expect(lines(page)).toEqual(["0458 Accepted", "0552 Done by CHARLIE-3"]);
  });

  test("draws the result as the word of a line whose result changed under the same state", () => {
    const { page } = render(
      FACTS,
      loaded([
        copy("05:48", "lnd", { changedBy: "CHARLIE-3" }),
        copy("05:49", "lnd", { result: "hit", changedBy: "CHARLIE-3" }),
      ]),
    );
    expect(lines(page)).toEqual(["0548 Landed by CHARLIE-3", "0549 Hit, reported by CHARLIE-3"]);
  });

  test("draws a line as text: normal weight, small, with the page's line height", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const titles = [...page.querySelectorAll(".mantine-Timeline-itemTitle")];
    expect(titles).toHaveLength(4);
    for (const title of titles) {
      const text = title.querySelector(".mantine-Text-root");
      expect(text?.textContent).toBe(title.textContent);
      const style = text?.getAttribute("style") ?? "";
      expect(style).toContain("font-weight:400");
      expect(style).toContain("font-size:var(--mantine-font-size-sm)");
      // The line height is the text's own, which a wrapped line needs; the timeline's title would set it to 1.
      expect(style).not.toContain("line-height");
      expect(title.getAttribute("style") ?? "").not.toContain("font-weight");
    }
  });

  test("gives every bullet the same grey look", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const root = page.querySelector(".mantine-Timeline-root");
    expect(root?.getAttribute("style")).toContain("--tl-color:var(--mantine-color-gray-filled)");
    const items = [...page.querySelectorAll(".mantine-Timeline-item")];
    expect(items).toHaveLength(4);
    // Every item is active, so every bullet is filled with the one colour; none is drawn in a colour of its own.
    expect(items.map((item) => item.getAttribute("data-active"))).toEqual([
      "true",
      "true",
      "true",
      "true",
    ]);
    for (const word of ["blue", "green", "red", "orange", "yellow"]) {
      expect(root?.outerHTML).not.toContain(`-${word}-`);
    }
  });

  test("wraps a long line anywhere and cuts none of it", () => {
    const long = "W".repeat(300);
    const { page } = render(FACTS, loaded([copy("05:00", "acc", { changedBy: long })]));
    const title = page.querySelector(".mantine-Timeline-itemTitle");
    expect(title?.textContent).toBe(`0500 Accepted by ${long}`);
    expect(title?.querySelector("p")?.getAttribute("style")).toContain("overflow-wrap:anywhere");
  });

  test("counts one version in the singular", () => {
    const { page } = render(FACTS, loaded([copy("04:58", "acc"), copy("04:59", "acc")]));
    expect(head(page)).toEqual(["History from TAK", "1 version"]);
    expect(lines(page)).toHaveLength(1);
  });

  test("counts several versions in the plural, by the lines it draws", () => {
    const { page } = render(FACTS, loaded(FOUR));
    expect(head(page)).toEqual(["History from TAK", "4 versions"]);
    const withEqual = render(
      FACTS,
      loaded([...FOUR, copy("05:53", "done", { changedBy: "CHARLIE-3" })]),
    );
    expect(head(withEqual.page)).toEqual(["History from TAK", "4 versions"]);
  });

  test("counts in the dimmed small text beside the heading", () => {
    const { page } = render(FACTS, loaded(FOUR));
    const count = heading(page)?.nextElementSibling;
    expect(count?.textContent).toBe("4 versions");
    expect(count?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    expect(count?.getAttribute("style")).toContain("font-size:var(--mantine-font-size-xs)");
  });

  test("has nothing under its heading while idle", () => {
    const { page } = render(FACTS, { state: "idle" });
    expect(head(page)).toEqual(["History from TAK"]);
    expect(page.querySelector(".mantine-Timeline-root")).toBeNull();
    expect(page.textContent).not.toContain("Reading the history");
  });
});

describe("wire text is data", () => {
  const nasty = `<img src=x onerror="alert(1)"> & "quoted" 'single' </dd></dl>`;

  test("comes out escaped in a comment, in a changedBy and in every other fact", () => {
    const facts: ItemFacts = {
      ...FACTS,
      title: nasty,
      facts: [
        { label: "Corridor", text: nasty },
        { label: "Asked by", text: nasty },
        { label: "Comment", text: nasty },
      ],
    };
    const { html, page } = render(facts, loaded([copy("05:00", "acc", { changedBy: nasty })]));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("</dd></dl>&");
    expect(html).toContain(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;quoted&quot; ",
    );
    expect(page.querySelectorAll("img")).toHaveLength(0);
    expect(page.querySelectorAll("dl")).toHaveLength(1);
    expect(page.querySelectorAll("dd")).toHaveLength(3);
    for (const dd of page.querySelectorAll("dd")) expect(dd.textContent).toBe(nasty);
    expect(lines(page)).toEqual([`0500 Accepted by ${nasty}`]);
  });

  test("a hostile comment alone comes out escaped", () => {
    const comment = "<img src=x onerror=alert(1)>";
    const { html, page } = render(
      { ...FACTS, facts: [{ label: "Comment", text: comment }] },
      { state: "reading" },
    );
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img");
    expect(page.querySelector("dd")?.textContent).toBe(comment);
  });

  test("a hostile changedBy alone comes out escaped", () => {
    const by = "<img src=x onerror=a()>";
    const { html, page } = render(FACTS, loaded([copy("05:00", "acc", { changedBy: by })]));
    expect(html).toContain("&lt;img src=x onerror=a()&gt;");
    expect(html).not.toContain("<img");
    expect(lines(page)).toEqual([`0500 Accepted by ${by}`]);
  });
});

// A corridor's and a quota's panel.

const CORRIDOR = `uavops.cor.${"1".padStart(32, "0")}`;
// The first 32 hex of the SHA-256 of `KILO-4|1j-2`.
const QUOTA = "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e";

const READY: DeskSetup = {
  kind: "ready",
  path: (id) => ({ "1j-2": "2R/1J" })[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

const corridorCopy = (at: string, over: Partial<CorridorCard> = {}): Held<CorridorCard> => ({
  item: {
    k: "cor",
    uid: CORRIDOR,
    name: "Lehto",
    on: "1j-2",
    start: sec("2026-12-18T06:00:00+02:00"),
    end: sec("2026-12-18T18:00:00+02:00"),
    by: "HQ-1",
    modified: sec(`2026-12-18T${at}:00+02:00`),
    ...over,
  },
  time: ms(`2026-12-18T${at}:30+02:00`),
  type: "u-d-f",
});

const quotaCopy = (at: string, over: Partial<UavopsQuota> = {}): Held<UavopsQuota> => ({
  item: {
    k: "quo",
    uid: QUOTA,
    to: "KILO-4",
    on: "1j-2",
    perDay: 3,
    start: sec("2026-12-18T06:00:00+02:00"),
    end: sec("2026-12-18T18:00:00+02:00"),
    by: "HQ-1",
    modified: sec(`2026-12-18T${at}:00+02:00`),
    ...over,
  },
  time: ms(`2026-12-18T${at}:30+02:00`),
  type: "b-m-p-s-m",
});

const CORRIDOR_FACTS: ItemFacts = {
  kind: "corridor",
  uid: CORRIDOR,
  modified: sec("2026-12-18T06:14:00+02:00"),
  title: "Lehto",
  lead: "For 2R/1J, 0600 to 1800",
  facts: [],
};

const QUOTA_FACTS: ItemFacts = {
  kind: "quota",
  uid: QUOTA,
  modified: sec("2026-12-18T06:13:00+02:00"),
  title: "Quota KILO-4 on 2R/1J",
  facts: [
    { label: "Who may ask", text: "KILO-4" },
    { label: "Team that flies", text: "2R/1J" },
    { label: "Requests a day", text: "3" },
    { label: "Valid from", text: "0600" },
    { label: "Valid until", text: "1800" },
  ],
};

/** The body's children, in order, as the stack draws them. */
const stackOf = (page: HTMLElement): Element[] => [
  ...(page.querySelector(".mantine-Stack-root")?.children ?? []),
];

describe("a corridor's body", () => {
  const history = loaded([
    corridorCopy("06:12"),
    corridorCopy("06:14", { start: sec("2026-12-18T07:00:00+02:00") }),
  ]);

  test("has the lead line, no list of facts, a divider and the history, in that order", () => {
    const { page, html } = render(CORRIDOR_FACTS, history, READY);
    const [first, second] = stackOf(page);
    expect(first?.tagName).toBe("P");
    expect(first?.textContent).toBe("For 2R/1J, 0600 to 1800");
    expect(second?.classList.contains("mantine-Divider-root")).toBe(true);
    expect(page.querySelector("dl")).toBeNull();
    expect(page.querySelector("dt")).toBeNull();
    expect(html.indexOf("For 2R/1J")).toBeLessThan(html.indexOf("mantine-Divider-root"));
    expect(html.indexOf("mantine-Divider-root")).toBeLessThan(html.indexOf("History from TAK"));
  });

  test("draws the lead dimmed, small and wrapping anywhere", () => {
    const style = render(CORRIDOR_FACTS, history, READY)
      .page.querySelector("p")
      ?.getAttribute("style");
    expect(style).toContain("color:var(--mantine-color-dimmed)");
    expect(style).toContain("font-size:var(--mantine-font-size-sm)");
    expect(style).toContain("overflow-wrap:anywhere");
  });

  test("does not draw the title: that is the drawer's", () => {
    expect(render(CORRIDOR_FACTS, history, READY).html).not.toContain(">Lehto<");
  });

  test("says the history in the corridor's words, with the unit words of the setup", () => {
    const { page } = render(CORRIDOR_FACTS, history, READY);
    expect(lines(page)).toEqual([
      "0612 Lehto, 2R/1J, 0600 to 1800 by HQ-1",
      "0614 Lehto, 2R/1J, 0700 to 1800 by HQ-1",
    ]);
    expect(head(page)).toEqual(["History from TAK", "2 versions"]);
    expect(lines(render(CORRIDOR_FACTS, history).page)[0]).toBe(
      "0612 Lehto, Unit not known, 0600 to 1800 by HQ-1",
    );
  });

  test("says the three states of the history under the same lead", () => {
    const reading = render(CORRIDOR_FACTS, { state: "reading" }, READY).page;
    expect(reading.textContent).toContain("Reading the history");
    expect(stackOf(reading)[0]?.textContent).toBe("For 2R/1J, 0600 to 1800");
    const failed = render(CORRIDOR_FACTS, { state: "failed" }, READY).page;
    expect(failed.textContent).toContain("TAK did not answer. The history is not shown.");
    const none = render(CORRIDOR_FACTS, loaded([]), READY).page;
    expect(none.textContent).toContain("TAK holds no earlier versions.");
    expect(head(none)).toEqual(["History from TAK"]);
  });

  test("a hostile name and a hostile by come out escaped, in the history and nowhere else", () => {
    const nasty = '<img src=x onerror="alert(1)"> & </p></li>';
    const { html, page } = render(
      CORRIDOR_FACTS,
      loaded([corridorCopy("06:12", { name: nasty.slice(0, 32), by: nasty.slice(0, 24) })]),
      READY,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(page.querySelectorAll("img")).toHaveLength(0);
    expect(lines(page)).toEqual([
      `0612 ${nasty.slice(0, 32)}, 2R/1J, 0600 to 1800 by ${nasty.slice(0, 24)}`,
    ]);
  });

  test("a hostile lead comes out escaped", () => {
    const nasty = '<img src=x onerror="alert(1)">';
    const { html, page } = render({ ...CORRIDOR_FACTS, lead: nasty }, loaded([]), READY);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(stackOf(page)[0]?.textContent).toBe(nasty);
  });
});

describe("a quota's body", () => {
  const ended: ItemFacts = { ...QUOTA_FACTS, lead: "Ended 1330" };
  const history = loaded([quotaCopy("06:13"), quotaCopy("06:40", { perDay: 5 })]);

  test("has the five facts as a list of label and value, then the divider and the history", () => {
    const { page } = render(QUOTA_FACTS, history, READY);
    expect([...page.querySelectorAll("dt")].map((el) => el.textContent)).toEqual([
      "Who may ask",
      "Team that flies",
      "Requests a day",
      "Valid from",
      "Valid until",
    ]);
    expect([...page.querySelectorAll("dd")].map((el) => el.textContent)).toEqual([
      "KILO-4",
      "2R/1J",
      "3",
      "0600",
      "1800",
    ]);
    expect(page.querySelectorAll("dl")).toHaveLength(1);
    const [first, second] = stackOf(page);
    expect(first?.tagName).toBe("DL");
    expect(second?.classList.contains("mantine-Divider-root")).toBe(true);
  });

  test("has no lead line while it runs", () => {
    const { page } = render(QUOTA_FACTS, history, READY);
    expect(page.querySelector(".mantine-Stack-root > p")).toBeNull();
    expect(stackOf(page)).toHaveLength(4);
  });

  test("has the lead line before the facts once it ended", () => {
    const { page } = render(ended, history, READY);
    const [first, second] = stackOf(page);
    expect(first?.tagName).toBe("P");
    expect(first?.textContent).toBe("Ended 1330");
    expect(first?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    expect(second?.tagName).toBe("DL");
    expect(page.querySelectorAll("dd")).toHaveLength(5);
  });

  test("says the history in the quota's words", () => {
    const { page } = render(QUOTA_FACTS, history, READY);
    expect(lines(page)).toEqual([
      "0613 3 a day, 0600 to 1800 by HQ-1",
      "0640 5 a day, 0600 to 1800 by HQ-1",
    ]);
    expect(head(page)).toEqual(["History from TAK", "2 versions"]);
  });

  test("a hostile holder and a hostile by come out escaped", () => {
    const nasty = '<img src=x onerror="a()">';
    const { html, page } = render(
      { ...QUOTA_FACTS, facts: [{ label: "Who may ask", text: nasty }] },
      loaded([quotaCopy("06:13", { by: nasty })]),
      READY,
    );
    expect(html).not.toContain("<img");
    expect(page.querySelectorAll("img")).toHaveLength(0);
    expect(page.querySelector("dd")?.textContent).toBe(nasty);
    expect(lines(page)).toEqual([`0613 3 a day, 0600 to 1800 by ${nasty}`]);
  });
});

describe("a body with nothing above the history", () => {
  const bare: ItemFacts = { ...FACTS, facts: [] };

  test("has no divider, and starts with the heading", () => {
    const { page, html } = render(bare, loaded(FOUR));
    expect(page.querySelector(".mantine-Divider-root")).toBeNull();
    expect(html).not.toContain("Divider");
    expect(page.querySelector("dl")).toBeNull();
    expect(stackOf(page)[0]?.contains(heading(page))).toBe(true);
    expect(lines(page)).toHaveLength(4);
  });

  test("has the divider with a lead and no facts, and with facts and no lead", () => {
    expect(
      render({ ...bare, lead: "For 2R/1J, 0600 to 1800" }, loaded(FOUR)).page.querySelector(
        ".mantine-Divider-root",
      ),
    ).toBeTruthy();
    expect(render(FACTS, loaded(FOUR)).page.querySelector(".mantine-Divider-root")).toBeTruthy();
  });
});

describe("the drawer of a corridor and a quota", () => {
  const drawerOf = (facts: ItemFacts) => {
    const seen = vi.fn();
    const Probe = () => {
      seen(
        ItemPanel({ facts, history: { state: "idle" }, setup: READY, now: NOW, onClose: () => {} }),
      );
      return null;
    };
    renderToStaticMarkup(<Probe />);
    return seen.mock.calls[0]?.[0] as ReturnType<typeof ItemPanel>;
  };

  test("is open and titled with the item's own title", () => {
    for (const facts of [CORRIDOR_FACTS, QUOTA_FACTS]) {
      const drawer = drawerOf(facts);
      expect(drawer.props.opened).toBe(true);
      expect(drawer.props.title.props.children).toBe(facts.title);
      expect(drawer.props.children.type).toBe(ItemPanelBody);
      expect(drawer.props.children.props).toEqual({
        facts,
        history: { state: "idle" },
        setup: READY,
        now: NOW,
      });
    }
  });
});
