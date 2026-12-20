// @vitest-environment happy-dom
// The markup is parsed back into a DOM so that a test reads one element's own attribute, not a substring of the page.

import { MantineProvider } from "@mantine/core";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import type { Opened } from "./board/facts.ts";
import type { Board, Group, Row, Tone } from "./board/types.ts";
import { part } from "./board/types.ts";
import { BoardLists, OpenRow } from "./BoardLists.tsx";

const row = (
  key: string,
  title: string,
  parts: [string, Tone][] = [],
  flag?: [string, Tone],
): Row => ({
  key,
  title,
  flag: flag && part(...flag),
  parts: parts.map(([text, tone]) => part(text, tone)),
});

/** A board with every list empty, each with an empty text of its own, the corridors and the quotas on. */
const emptyBoard = (): Board & {
  corridors: NonNullable<Board["corridors"]>;
  quotas: NonNullable<Board["quotas"]>;
} => ({
  requests: { waiting: 0, groups: [], empty: "E-requests" },
  missions: {
    numbers: "N-numbers",
    active: [],
    finished: [],
    emptyActive: "E-active",
    emptyFinished: "E-finished",
  },
  corridors: { live: 0, running: [], ended: [], empty: "E-corridors" },
  quotas: { live: 0, running: [], ended: [], empty: "E-quotas" },
});

/** Which feeds were read: both, unless a test says otherwise; and whether a mission, corridor or quota row opens. */
const render = (
  board: Board,
  {
    fires = true,
    drone = true,
    onOpen,
  }: { fires?: boolean; drone?: boolean; onOpen?: (opened: Opened) => void } = {},
) => {
  const html = renderToStaticMarkup(
    // The app's theme: `warning` and `success` mean something to Mantine only when the theme names them.
    <MantineProvider theme={theme}>
      <BoardLists board={board} fires={fires} drone={drone} onOpen={onOpen} />
    </MantineProvider>,
  );
  const page = document.createElement("div");
  page.innerHTML = html;
  return { html, page };
};

const section = (page: HTMLElement, title: string): HTMLElement => {
  const found = page.querySelector<HTMLElement>(`section[aria-label="${title}"]`);
  if (!found) throw new Error(`no panel ${title}`);
  return found;
};

const titles = (page: HTMLElement): string[] =>
  [...page.querySelectorAll("section")].map((s) => s.getAttribute("aria-label") ?? "");

/** The panel's head: its title and, when it has one, its count. */
const head = (panel: HTMLElement): string[] =>
  [...(panel.firstElementChild?.children ?? [])].map((el) => el.textContent ?? "");

/** The panel's own lines of text: its headings, its numbers and its empty texts, not its rows. */
const lines = (panel: HTMLElement): string[] =>
  [...panel.children].filter((el) => el.tagName === "P").map((el) => el.textContent ?? "");

const items = (panel: HTMLElement): HTMLElement[] => [...panel.querySelectorAll("li")];

const titleOf = (li: HTMLElement): string => li.querySelector("p")?.textContent ?? "";

describe("panels", () => {
  test("all four are drawn in order, each with its title as a section heading", () => {
    const { page } = render(emptyBoard());
    expect(titles(page)).toEqual(["Requests", "Missions", "Corridors", "Quotas"]);
    for (const title of titles(page)) {
      const heading = section(page, title).querySelector("h3");
      expect(heading?.className).toContain("section-heading");
      expect(heading?.textContent).toBe(title);
    }
  });

  test("corridors and quotas are drawn only when the model has them", () => {
    const board = emptyBoard();
    expect(titles(render({ ...board, corridors: null }).page)).toEqual([
      "Requests",
      "Missions",
      "Quotas",
    ]);
    expect(titles(render({ ...board, quotas: null }).page)).toEqual([
      "Requests",
      "Missions",
      "Corridors",
    ]);
    const { page, html } = render({ ...board, corridors: null, quotas: null });
    expect(titles(page)).toEqual(["Requests", "Missions"]);
    expect(html).not.toContain("E-corridors");
    expect(html).not.toContain("E-quotas");
  });

  test("each panel is a bordered box around its section", () => {
    const { page } = render(emptyBoard());
    for (const title of titles(page)) {
      expect(section(page, title).parentElement?.getAttribute("data-with-border")).toBe("true");
    }
  });

  test("the widget's width sets the columns: one, then two from 560 px, by container query", () => {
    const { html } = render(emptyBoard());
    expect(html).toContain("@container simple-grid (min-width: 560px){");
    expect(html).toContain("--sg-cols:1;");
    expect(html).toContain("--sg-cols:2;");
    expect(html).not.toContain("@media (min-width: 560px)");
    expect(html).toContain("mantine-SimpleGrid-container");
  });

  test("each feed that was read draws its own panels, and one that was not draws none", () => {
    const board = emptyBoard();
    expect(titles(render(board, { fires: true, drone: true }).page)).toEqual([
      "Requests",
      "Missions",
      "Corridors",
      "Quotas",
    ]);
    expect(titles(render(board, { fires: true, drone: false }).page)).toEqual(["Requests"]);
    expect(titles(render(board, { fires: false, drone: true }).page)).toEqual([
      "Missions",
      "Corridors",
      "Quotas",
    ]);
    expect(titles(render(board, { fires: false, drone: false }).page)).toEqual([]);
  });

  test("a panel of a feed that was not read leaves out its empty text too", () => {
    const board = emptyBoard();
    const firesOnly = render(board, { fires: true, drone: false }).html;
    expect(firesOnly).toContain("E-requests");
    for (const text of ["E-active", "E-finished", "E-corridors", "E-quotas", "N-numbers"]) {
      expect(firesOnly).not.toContain(text);
    }
    const droneOnly = render(board, { fires: false, drone: true }).html;
    expect(droneOnly).not.toContain("E-requests");
    expect(droneOnly).toContain("E-active");
    expect(droneOnly).toContain("E-corridors");
  });

  test("with neither feed read nothing is drawn: no grid, no box", () => {
    const { html, page } = render(emptyBoard(), { fires: false, drone: false });
    expect(html).not.toContain("mantine-SimpleGrid");
    expect(html).not.toContain("mantine-Paper");
    expect(page.querySelectorAll("section, ul, p, h3")).toHaveLength(0);
  });

  test("corridors and quotas stay out with the drone feed unread, even when the model has them", () => {
    const board = emptyBoard();
    board.corridors = { ...board.corridors, live: 2 };
    expect(titles(render(board, { fires: true, drone: false }).page)).not.toContain("Corridors");
  });

  test("rows are plain list items: no button, no link", () => {
    const board = emptyBoard();
    board.requests.groups = [{ rows: [row("a", "A", [["p", "plain"]], ["High", "warning"])] }];
    board.missions.active = [row("b", "B")];
    board.corridors = { ...board.corridors, running: [row("c", "C")], ended: [row("d", "D")] };
    board.quotas = { ...board.quotas, running: [row("e", "E")] };
    const { page } = render(board);
    expect(page.querySelectorAll("ul > li")).toHaveLength(5);
    expect(page.querySelectorAll("li")).toHaveLength(5);
    expect(page.querySelectorAll("button, a, input, [role], [onclick], [tabindex]")).toHaveLength(
      0,
    );
  });

  test("a row after the first has a divider above it, the first has none", () => {
    const board = emptyBoard();
    board.missions.active = [row("a", "A"), row("b", "B"), row("c", "C")];
    const [first, second, third] = items(section(render(board).page, "Missions"));
    expect(first?.getAttribute("style") ?? "").not.toContain("border");
    expect(second?.getAttribute("style")).toContain("border-top:1px solid");
    expect(third?.getAttribute("style")).toContain("border-top:1px solid");
  });
});

describe("counts", () => {
  test("requests say how many wait, when any do", () => {
    const board = emptyBoard();
    expect(head(section(render(board).page, "Requests"))).toEqual(["Requests"]);
    board.requests.waiting = 3;
    expect(head(section(render(board).page, "Requests"))).toEqual(["Requests", "3 waiting"]);
  });

  test("corridors and quotas say how many are live, when any are", () => {
    const board = emptyBoard();
    const none = render(board).page;
    expect(head(section(none, "Corridors"))).toEqual(["Corridors"]);
    expect(head(section(none, "Quotas"))).toEqual(["Quotas"]);
    board.corridors = { ...board.corridors, live: 2 };
    const some = render(board).page;
    expect(head(section(some, "Corridors"))).toEqual(["Corridors", "2 live"]);
    expect(head(section(some, "Quotas"))).toEqual(["Quotas"]);
    board.quotas = { ...board.quotas, live: 1 };
    expect(head(section(render(board).page, "Quotas"))).toEqual(["Quotas", "1 live"]);
  });

  test("missions have no count", () => {
    const board = emptyBoard();
    board.requests.waiting = 3;
    board.corridors = { ...board.corridors, live: 2 };
    board.missions.active = [row("a", "A"), row("b", "B")];
    expect(head(section(render(board).page, "Missions"))).toEqual(["Missions"]);
  });

  test("a count is dimmed", () => {
    const board = emptyBoard();
    board.requests.waiting = 3;
    const count = section(render(board).page, "Requests").querySelectorAll("p")[0];
    expect(count?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
  });
});

describe("requests", () => {
  const group = (heading: string | undefined, ...titles: string[]): Group => ({
    heading,
    rows: titles.map((title) => row(title, title)),
  });

  test("a group's heading is a dimmed line above its rows; a group without one has none", () => {
    const board = emptyBoard();
    board.requests.groups = [
      group(undefined, "R1"),
      group("With a team", "R2"),
      group(undefined, "R3"),
    ];
    const panel = section(render(board).page, "Requests");
    expect(lines(panel)).toEqual(["With a team"]);
    const heading = [...panel.children].find((el) => el.textContent === "With a team");
    expect(heading?.tagName).toBe("P");
    expect(heading?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    expect(heading?.className).not.toContain("section-heading");
    expect(heading?.nextElementSibling?.tagName).toBe("UL");
    expect(titleOf(heading?.nextElementSibling?.firstElementChild as HTMLElement)).toBe("R2");
    expect(items(panel).map(titleOf)).toEqual(["R1", "R2", "R3"]);
  });

  test("a group without a heading, after the first, goes on the list above it", () => {
    const board = emptyBoard();
    board.requests.groups = [
      group(undefined, "A"),
      group("With a team", "B"),
      group(undefined, "C"),
    ];
    const panel = section(render(board).page, "Requests");
    const lists = [...panel.querySelectorAll("ul")];
    expect(lists.map((list) => [...list.children].map((li) => titleOf(li as HTMLElement)))).toEqual(
      [["A"], ["B", "C"]],
    );
    const [first, second] = lists;
    // The divider sits between B and C, as between the rows of any list; the first row of a list has none.
    expect(second?.children[0]?.getAttribute("style") ?? "").not.toContain("border");
    expect(second?.children[1]?.getAttribute("style")).toContain("border-top:1px solid");
    expect(first?.children[0]?.getAttribute("style") ?? "").not.toContain("border");
  });

  test("a group with a heading always starts a list; so does the first group", () => {
    const board = emptyBoard();
    board.requests.groups = [group("One", "A"), group("Two", "B"), group(undefined, "C")];
    const panel = section(render(board).page, "Requests");
    expect(
      [...panel.querySelectorAll("ul")].map((list) =>
        [...list.children].map((li) => titleOf(li as HTMLElement)),
      ),
    ).toEqual([["A"], ["B", "C"]]);
    expect(lines(panel)).toEqual(["One", "Two"]);
  });

  test("a headless group after a group with no rows starts the list, as the first drawn", () => {
    const board = emptyBoard();
    board.requests.groups = [group("Empty"), group(undefined, "A"), group(undefined, "B")];
    const panel = section(render(board).page, "Requests");
    expect(panel.querySelectorAll("ul")).toHaveLength(1);
    expect(items(panel).map(titleOf)).toEqual(["A", "B"]);
    expect(lines(panel)).toEqual([]);
  });

  test("a group with no rows draws nothing, not even its heading", () => {
    const board = emptyBoard();
    board.requests.groups = [group(undefined, "R1"), group("With a team")];
    const panel = section(render(board).page, "Requests");
    expect(lines(panel)).toEqual([]);
    expect(items(panel).map(titleOf)).toEqual(["R1"]);
  });

  test("the empty text shows when no group has a row, and not otherwise", () => {
    const board = emptyBoard();
    expect(lines(section(render(board).page, "Requests"))).toEqual(["E-requests"]);
    board.requests.groups = [group(undefined), group("With a team")];
    expect(lines(section(render(board).page, "Requests"))).toEqual(["E-requests"]);
    board.requests.groups = [group("With a team", "R1")];
    expect(render(board).html).not.toContain("E-requests");
  });
});

describe("missions", () => {
  test("the numbers line, then each list under its title, in order", () => {
    const board = emptyBoard();
    board.missions.active = [row("a", "A1")];
    board.missions.finished = [row("f", "F1")];
    const panel = section(render(board).page, "Missions");
    expect(lines(panel)).toEqual(["N-numbers", "Active missions", "Finished missions"]);
    const [numbers] = [...panel.children].filter((el) => el.tagName === "P");
    expect(numbers?.getAttribute("style")).toContain("color:var(--mantine-color-dimmed)");
    expect(items(panel).map(titleOf)).toEqual(["A1", "F1"]);
  });

  test("each list says it is empty on its own", () => {
    const board = emptyBoard();
    const both = render(board);
    expect(lines(section(both.page, "Missions"))).toEqual([
      "N-numbers",
      "Active missions",
      "E-active",
      "Finished missions",
      "E-finished",
    ]);
    board.missions.active = [row("a", "A1")];
    expect(lines(section(render(board).page, "Missions"))).toEqual([
      "N-numbers",
      "Active missions",
      "Finished missions",
      "E-finished",
    ]);
    board.missions.active = [];
    board.missions.finished = [row("f", "F1")];
    expect(lines(section(render(board).page, "Missions"))).toEqual([
      "N-numbers",
      "Active missions",
      "E-active",
      "Finished missions",
    ]);
  });
});

describe("a row that opens", () => {
  const open = (): void => {};

  /** A board with a row in every list of every panel, so that a test sees where a button stands and where it does not. */
  const fullBoard = (): Board => {
    const board = emptyBoard();
    board.requests.groups = [
      { rows: [row("r1", "Request 1", [["asked by ALPHA-1 at 1316", "dimmed"]])] },
      { heading: "With a team", rows: [row("r2", "Request 2")] },
    ];
    board.requests.waiting = 1;
    board.missions.active = [
      row(
        "m1",
        "Strike 1 on Bunker",
        [["Flying since 1323", "plain"]],
        ["High priority", "warning"],
      ),
      row("m2", "Recon 5", [
        ["Accepted", "plain"],
        ["1R/1J", "dimmed"],
      ]),
    ];
    board.missions.finished = [row("m3", "Recon 4 on Truck", [["Done as planned", "plain"]])];
    board.corridors = {
      live: 1,
      running: [row("c1", "Lehto", [["2R/1J", "dimmed"]])],
      ended: [row("c2", "Suo")],
      empty: "",
    };
    board.quotas = {
      live: 1,
      running: [row("q1", "ALPHA-1")],
      ended: [row("q2", "2J")],
      empty: "",
    };
    return board;
  };

  const buttons = (el: ParentNode): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>("button"),
  ];

  test("holds exactly one button in each row of each of the three lists", () => {
    const { page } = render(fullBoard(), { onOpen: open });
    for (const [title, rows] of [
      ["Missions", 3],
      ["Corridors", 2],
      ["Quotas", 2],
    ] as const) {
      const panel = section(page, title);
      expect(items(panel)).toHaveLength(rows);
      for (const li of items(panel)) {
        expect(buttons(li)).toHaveLength(1);
        expect(li.children).toHaveLength(1);
        expect(li.children[0]).toBe(buttons(li)[0]);
      }
      expect(buttons(panel)).toHaveLength(rows);
    }
  });

  test("is a dialog button, of no form", () => {
    const { page } = render(fullBoard(), { onOpen: open });
    for (const title of ["Missions", "Corridors", "Quotas"]) {
      expect(buttons(section(page, title))).not.toHaveLength(0);
      for (const button of buttons(section(page, title))) {
        expect(button.getAttribute("aria-haspopup")).toBe("dialog");
        expect(button.getAttribute("type")).toBe("button");
      }
    }
  });

  test("fills the row's width and keeps its text on the left", () => {
    const { page } = render(fullBoard(), { onOpen: open });
    for (const title of ["Missions", "Corridors", "Quotas"]) {
      for (const button of buttons(section(page, title))) {
        const style = button.getAttribute("style") ?? "";
        expect(style).toContain("width:100%");
        expect(style).toContain("text-align:left");
        expect(style).toContain("display:block");
      }
    }
  });

  test("is in the rows of the ended lists too, under their heading", () => {
    const { page } = render(fullBoard(), { onOpen: open });
    for (const [title, ended] of [
      ["Corridors", "Suo"],
      ["Quotas", "2J"],
    ] as const) {
      const li = items(section(page, title)).find((item) => titleOf(item) === ended);
      expect(li).toBeDefined();
      expect(buttons(li as HTMLElement)).toHaveLength(1);
    }
  });

  test("is in no request row", () => {
    const { page } = render(fullBoard(), { onOpen: open });
    expect(buttons(section(page, "Requests"))).toHaveLength(0);
    expect(items(section(page, "Requests"))).toHaveLength(2);
    expect(items(section(page, "Corridors"))).toHaveLength(2);
    expect(items(section(page, "Quotas"))).toHaveLength(2);
    expect(buttons(page)).toHaveLength(7);
  });

  test("is in no row, of any panel, when the board is not given a way to open one", () => {
    const { page, html } = render(fullBoard());
    expect(buttons(page)).toHaveLength(0);
    expect(html).not.toContain("aria-haspopup");
    expect(html).not.toContain("<button");
  });

  test("adds no text of its own: a row says what it said without the button", () => {
    const board = fullBoard();
    const without = render(board).page;
    const withButton = render(board, { onOpen: open }).page;
    const texts = (page: HTMLElement) =>
      items(section(page, "Missions")).map((li) => li.textContent);
    expect(texts(withButton)).toEqual(texts(without));
    expect(texts(withButton)).toEqual([
      "Strike 1 on BunkerHigh priorityFlying since 1323",
      "Recon 5Accepted, 1R/1J",
      "Recon 4 on TruckDone as planned",
    ]);
    for (const li of items(section(withButton, "Missions"))) {
      expect(buttons(li)[0]?.textContent).toBe(li.textContent);
      expect(buttons(li)[0]?.getAttribute("aria-label")).toBeNull();
      expect(buttons(li)[0]?.getAttribute("title")).toBeNull();
    }
  });

  test("keeps the li, its divider and the two text lines as they are", () => {
    const board = fullBoard();
    const without = items(section(render(board).page, "Missions"));
    const withButton = items(section(render(board, { onOpen: open }).page, "Missions"));
    expect(withButton).toHaveLength(without.length);
    withButton.forEach((li, i) => {
      expect(li.getAttribute("style")).toBe(without[i]?.getAttribute("style"));
      expect(li.className).toBe(without[i]?.className);
    });
    expect(withButton[0]?.getAttribute("style")).not.toContain("border-top");
    expect(withButton[1]?.getAttribute("style")).toContain("border-top:1px solid");
    const button = buttons(withButton[0] as HTMLElement)[0] as HTMLElement;
    // The title line (with the flag) and the parts line, each as before, now inside the button.
    expect(button.children).toHaveLength(2);
    expect(button.querySelector("p")?.textContent).toBe("Strike 1 on Bunker");
    expect(button.querySelector(".mantine-Badge-root")?.textContent).toBe("High priority");
    expect((button.children[1] as HTMLElement).textContent).toBe("Flying since 1323");
    expect(button.children[0]?.innerHTML).toBe(without[0]?.children[0]?.innerHTML);
    expect(button.children[1]?.outerHTML).toBe(without[0]?.children[1]?.outerHTML);
  });

  test("is in no row of a list that is empty, whose text is not a row", () => {
    const { page } = render(emptyBoard(), { onOpen: open });
    expect(buttons(page)).toHaveLength(0);
    expect(lines(section(page, "Missions"))).toContain("E-active");
  });

  test("is in the three drone panels, when only the drone feed was read", () => {
    const { page } = render(fullBoard(), { onOpen: open, fires: false });
    expect(titles(page)).toEqual(["Missions", "Corridors", "Quotas"]);
    expect(buttons(page)).toHaveLength(7);
    expect(buttons(section(page, "Missions"))).toHaveLength(3);
    expect(buttons(section(page, "Corridors"))).toHaveLength(2);
    expect(buttons(section(page, "Quotas"))).toHaveLength(2);
  });

  test("is in no row of a panel that is not drawn: only the fires feed was read", () => {
    const { page } = render(fullBoard(), { onOpen: open, drone: false });
    expect(titles(page)).toEqual(["Requests"]);
    expect(buttons(page)).toHaveLength(0);
  });

  test("draws wire text in a row as plain text, as before", () => {
    const nasty = `<img src=x onerror="alert(1)"> & </button></li>`;
    const board = emptyBoard();
    board.missions.active = [row("m", nasty, [[nasty, "warning"]], [nasty, "dimmed"])];
    board.corridors = {
      live: 0,
      running: [row("c", nasty, [[nasty, "dimmed"]])],
      ended: [],
      empty: "",
    };
    board.quotas = {
      live: 0,
      running: [],
      ended: [row("q", nasty, [[nasty, "dimmed"]])],
      empty: "",
    };
    const { html, page } = render(board, { onOpen: open });
    expect(html).not.toContain("<img");
    expect(page.querySelectorAll("img")).toHaveLength(0);
    expect(buttons(page)).toHaveLength(3);
    expect(items(page)).toHaveLength(3);
    for (const button of buttons(page)) {
      expect(button.querySelector("p")?.textContent).toBe(nasty);
    }
  });
});

describe("the button of a row", () => {
  /**
   * What the component returns, called as a function inside a render: the build's compiler memoizes a component by a
   * cache that only a render provides. Nothing is mounted and no DOM is made.
   */
  const buttonOf = (props: Parameters<typeof OpenRow>[0]) => {
    const seen = vi.fn();
    const Probe = () => {
      seen(OpenRow(props));
      return null;
    };
    renderToStaticMarkup(<Probe />);
    return seen.mock.calls[0]?.[0] as ReturnType<typeof OpenRow>;
  };

  test("calls onOpen with the row's key when it is clicked", () => {
    const onOpen = vi.fn();
    const button = buttonOf({ rowKey: "uavops.0001", onOpen, children: "Strike 7" });
    expect(onOpen).not.toHaveBeenCalled();
    button.props.onClick();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("uavops.0001");
  });

  test("calls it with the key of its own row, and with nothing else", () => {
    const onOpen = vi.fn();
    buttonOf({ rowKey: "uavops.0001", onOpen, children: null }).props.onClick();
    buttonOf({ rowKey: "uavops.0002", onOpen, children: null }).props.onClick();
    expect(onOpen.mock.calls).toEqual([["uavops.0001"], ["uavops.0002"]]);
  });

  test("is a dialog button that holds the row's content", () => {
    const button = buttonOf({ rowKey: "k", onOpen: vi.fn(), children: "Strike 7" });
    expect(button.props["aria-haspopup"]).toBe("dialog");
    expect(button.props.children).toBe("Strike 7");
  });

  /**
   * The `OpenRow` elements a list draws, in order. The list's own components are called inside a render, as `buttonOf`
   * does; Mantine's are not drawn, their children are read. Nothing is mounted and no DOM is made.
   */
  const openRowsOf = (list: ReactElement) => {
    const found: ReactElement<Parameters<typeof OpenRow>[0]>[] = [];
    const walk = (node: ReactNode): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (isValidElement<{ children?: ReactNode }>(node)) {
        if (node.type === OpenRow) {
          found.push(node as ReactElement<Parameters<typeof OpenRow>[0]>);
        } else if (typeof node.type === "function") {
          walk((node.type as (props: object) => ReactNode)(node.props));
        } else {
          walk(node.props.children);
        }
      }
    };
    const Probe = () => {
      walk(list);
      return null;
    };
    renderToStaticMarkup(
      <MantineProvider theme={theme}>
        <Probe />
      </MantineProvider>,
    );
    return found;
  };

  test("is handed the kind and the key of its mission row, not its title", () => {
    const board = emptyBoard();
    board.missions.active = [row(`uavops.${"a1".repeat(16)}`, "Strike 1 on Bunker")];
    board.missions.finished = [row(`uavops.${"b2".repeat(16)}`, "Recon 4 on Truck")];
    const onOpen = vi.fn();
    const rows = openRowsOf(<BoardLists board={board} fires drone onOpen={onOpen} />);
    expect(rows).toHaveLength(2);
    expect(onOpen).not.toHaveBeenCalled();
    for (const { props } of rows) buttonOf(props).props.onClick();
    expect(onOpen.mock.calls).toEqual([
      [{ kind: "mission", uid: `uavops.${"a1".repeat(16)}` }],
      [{ kind: "mission", uid: `uavops.${"b2".repeat(16)}` }],
    ]);
  });

  test("is handed the kind and the key of its corridor row and of its quota row, running and ended", () => {
    const board = emptyBoard();
    board.corridors = {
      live: 1,
      running: [row(`uavops.cor.${"c1".repeat(16)}`, "Lehto")],
      ended: [row(`uavops.cor.${"c2".repeat(16)}`, "Suo")],
      empty: "",
    };
    board.quotas = {
      live: 1,
      running: [row(`uavops.quo.${"d1".repeat(16)}`, "KILO-4")],
      ended: [row(`uavops.quo.${"d2".repeat(16)}`, "2J")],
      empty: "",
    };
    const onOpen = vi.fn();
    const rows = openRowsOf(<BoardLists board={board} fires drone onOpen={onOpen} />);
    expect(rows).toHaveLength(4);
    expect(onOpen).not.toHaveBeenCalled();
    for (const { props } of rows) buttonOf(props).props.onClick();
    expect(onOpen.mock.calls).toEqual([
      [{ kind: "corridor", uid: `uavops.cor.${"c1".repeat(16)}` }],
      [{ kind: "corridor", uid: `uavops.cor.${"c2".repeat(16)}` }],
      [{ kind: "quota", uid: `uavops.quo.${"d1".repeat(16)}` }],
      [{ kind: "quota", uid: `uavops.quo.${"d2".repeat(16)}` }],
    ]);
  });

  test("is handed no request row: only the rows of the three drone lists are buttons", () => {
    const board = emptyBoard();
    board.requests.groups = [
      { rows: [row("r1", "Request 1")] },
      { heading: "With a team", rows: [row("r2", "Request 2")] },
    ];
    board.missions.active = [row("m1", "Strike 1")];
    board.corridors = { live: 0, running: [row("c1", "Lehto")], ended: [], empty: "" };
    board.quotas = { live: 0, running: [], ended: [row("q1", "2J")], empty: "" };
    const onOpen = vi.fn();
    const rows = openRowsOf(<BoardLists board={board} fires drone onOpen={onOpen} />);
    expect(rows.map(({ props }) => props.rowKey)).toEqual(["m1", "c1", "q1"]);
    for (const { props } of rows) buttonOf(props).props.onClick();
    expect(onOpen.mock.calls.map(([opened]) => opened)).toEqual([
      { kind: "mission", uid: "m1" },
      { kind: "corridor", uid: "c1" },
      { kind: "quota", uid: "q1" },
    ]);
  });

  test("is drawn for no row at all without the handler", () => {
    const board = emptyBoard();
    board.missions.active = [row("m1", "Strike 1")];
    board.corridors = { live: 0, running: [row("c1", "Lehto")], ended: [], empty: "" };
    board.quotas = { live: 0, running: [row("q1", "KILO-4")], ended: [], empty: "" };
    expect(openRowsOf(<BoardLists board={board} fires drone />)).toHaveLength(0);
  });
});

describe("corridors and quotas", () => {
  for (const [title, key, empty] of [
    ["Corridors", "corridors", "E-corridors"],
    ["Quotas", "quotas", "E-quotas"],
  ] as const) {
    describe(title, () => {
      const withRows = (running: Row[], ended: Row[]): Board => {
        const board = emptyBoard();
        board[key] = { ...board[key], running, ended };
        return board;
      };

      test("with no row at all the empty text shows", () => {
        expect(lines(section(render(withRows([], [])).page, title))).toEqual([empty]);
      });

      test("running rows alone show no ended heading and no empty text", () => {
        const panel = section(render(withRows([row("r", "R1")], [])).page, title);
        expect(lines(panel)).toEqual([]);
        expect(items(panel).map(titleOf)).toEqual(["R1"]);
      });

      test("ended rows alone show the ended heading above them, and no empty text", () => {
        const panel = section(render(withRows([], [row("e", "E1")])).page, title);
        expect(lines(panel)).toEqual(["Ended"]);
        expect(items(panel).map(titleOf)).toEqual(["E1"]);
      });

      test("both show running rows first, then the heading, then the ended rows", () => {
        const panel = section(render(withRows([row("r", "R1")], [row("e", "E1")])).page, title);
        expect([...panel.children].slice(1).map((el) => el.tagName + el.textContent)).toEqual([
          "ULR1",
          "PEnded",
          "ULE1",
        ]);
      });
    });
  }
});

describe("a row", () => {
  const board = (r: Row): Board => {
    const b = emptyBoard();
    b.missions.active = [r];
    return b;
  };
  const li = (r: Row): HTMLElement => {
    const [first] = items(section(render(board(r)).page, "Missions"));
    if (!first) throw new Error("the board has no row");
    return first;
  };
  const badge = (r: Row): Element | null => li(r).querySelector(".mantine-Badge-root");

  test("has its title on the first line, in the small medium-weight text", () => {
    const style = li(row("a", "Strike 1 on Bunker")).querySelector("p")?.getAttribute("style");
    expect(titleOf(li(row("a", "Strike 1 on Bunker")))).toBe("Strike 1 on Bunker");
    expect(style).toContain("font-size:var(--mantine-font-size-sm)");
    expect(style).toContain("font-weight:500");
  });

  test("has a flag only when the model gives one", () => {
    expect(badge(row("a", "A"))).toBeNull();
    const flagged = badge(row("a", "A", [], ["High priority", "warning"]));
    expect(flagged?.textContent).toBe("High priority");
    expect(flagged?.getAttribute("data-variant")).toBe("outline");
    expect(flagged?.getAttribute("style")).toContain("text-transform:none");
  });

  // A badge's colour is the `--badge-color` variable of its root element.
  test.each([
    ["warning", "var(--mantine-color-warning-outline)"],
    ["dimmed", "var(--mantine-color-gray-outline)"],
    ["plain", "var(--mantine-color-gray-outline)"],
    ["success", "var(--mantine-color-success-outline)"],
  ] as const)("a %s flag is drawn in %s", (tone, color) => {
    const style = badge(row("a", "A", [], ["Flag", tone]))?.getAttribute("style") ?? "";
    expect(style).toContain(`--badge-color:${color};`);
    for (const other of ["warning", "gray", "success"]) {
      if (!color.includes(`-${other}-`)) expect(style).not.toContain(`-${other}-`);
    }
  });

  // A part's colour is the inline `color:` of its own span (Mantine's `c` prop); plain sets none.
  test.each([
    ["plain", null],
    ["dimmed", "color:var(--mantine-color-dimmed)"],
    ["warning", "color:var(--mantine-color-warning-text)"],
    ["success", "color:var(--mantine-color-success-text)"],
  ] as const)("a %s part has this colour and no other", (tone, style) => {
    const spans = li(row("a", "A", [["P1", tone]])).querySelectorAll("span");
    expect(spans).toHaveLength(1);
    expect(spans[0]?.textContent).toBe("P1");
    expect(spans[0]?.getAttribute("style")).toBe(style);
  });

  test("has its parts on a second line, joined by a dimmed comma, in order", () => {
    const parts: [string, Tone][] = [
      ["With 2R/1J", "plain"],
      ["Strike", "dimmed"],
      ["mark seen 5 min ago", "warning"],
      ["Done", "success"],
    ];
    const item = li(row("a", "A", parts));
    expect(item.children).toHaveLength(2);
    const second = item.children[1] as HTMLElement;
    expect(second.getAttribute("style")).toContain("font-size:var(--mantine-font-size-xs)");
    expect(second.textContent).toBe("With 2R/1J, Strike, mark seen 5 min ago, Done");
    const spans = [...second.querySelectorAll("span")];
    expect(spans.map((s) => s.textContent)).toEqual([
      "With 2R/1J",
      ", ",
      "Strike",
      ", ",
      "mark seen 5 min ago",
      ", ",
      "Done",
    ]);
    for (const comma of spans.filter((s) => s.textContent === ", ")) {
      expect(comma.getAttribute("style")).toBe("color:var(--mantine-color-dimmed)");
    }
  });

  test("one part has no comma", () => {
    expect(li(row("a", "A", [["Only", "plain"]])).textContent).toBe("AOnly");
  });

  test("with no part has no second line", () => {
    const item = li(row("a", "A", [], ["High priority", "warning"]));
    expect(item.children).toHaveLength(1);
    expect(item.querySelectorAll("p")).toHaveLength(1);
  });

  test("wraps long text anywhere and cuts none of it", () => {
    const long = "W".repeat(300);
    const item = li(row("a", long, [[long, "plain"]], [long, "warning"]));
    expect(item.querySelector("p")?.getAttribute("style")).toContain("overflow-wrap:anywhere");
    expect((item.children[1] as HTMLElement).getAttribute("style")).toContain(
      "overflow-wrap:anywhere",
    );
    const label = item.querySelector(".mantine-Badge-label");
    expect(label?.getAttribute("style")).toContain("white-space:normal");
    expect(label?.getAttribute("style")).toContain("overflow-wrap:anywhere");
    expect(item.querySelector(".mantine-Badge-root")?.getAttribute("style")).toContain(
      "height:auto",
    );
    expect(item.textContent?.split(long)).toHaveLength(4);
  });
});

describe("wire text is data", () => {
  const nasty = `<img src=x onerror="alert(1)"> & "quoted" 'single' </li></ul>`;

  test("it comes out escaped in every place the board draws text", () => {
    const board = emptyBoard();
    board.requests.groups = [
      { heading: nasty, rows: [row("a", nasty, [[nasty, "warning"]], [nasty, "dimmed"])] },
    ];
    board.missions.numbers = nasty;
    board.missions.emptyActive = nasty;
    board.missions.emptyFinished = nasty;
    board.corridors = { live: 0, running: [], ended: [], empty: nasty };
    board.quotas = { live: 0, running: [row("q", nasty)], ended: [row("e", nasty)], empty: nasty };
    const { html, page } = render(board);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("</li></ul>&");
    expect(html).toContain(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;quoted&quot; ",
    );
    expect(page.querySelectorAll("img")).toHaveLength(0);
    expect(page.querySelectorAll("li")).toHaveLength(3);
    const texts = [...page.querySelectorAll("p, span")].map((el) => el.textContent);
    expect(texts.filter((text) => text === nasty).length).toBeGreaterThanOrEqual(10);
    expect(page.querySelector(".mantine-Badge-label")?.textContent).toBe(nasty);
  });
});
