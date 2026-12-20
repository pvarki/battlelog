// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import ms from "milsymbol";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { type Mark, SEED_FAVOURITES } from "./mark-palette.ts";
import { MarkPalette } from "./MarkPalette.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
});

const Picker = () => {
  const [value, setValue] = useState<Mark | undefined>(SEED_FAVOURITES[0]);
  return <MarkPalette value={value} onPick={setValue} />;
};

const open = async () => {
  localStorage.setItem(
    "battleops.tak.markPalette",
    JSON.stringify({ tab: "2525", affiliation: "f" }),
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root?.render(
      <MantineProvider env="test">
        <Picker />
      </MantineProvider>,
    ),
  );
};

const click = (selector: string) => {
  const el = document.querySelector<HTMLElement>(selector);
  expect(el).not.toBeNull();
  act(() => el!.click());
};
const affiliation = (value: string) => click(`input[type="radio"][value="${value}"]`);
const selected = () =>
  [...document.querySelectorAll('.tak-mark-tile[aria-pressed="true"]')].map((el) =>
    el.getAttribute("title"),
  );

test("the selected symbol follows the affiliation without changing saved favourites", async () => {
  await open();
  expect(selected()).toEqual(["Infantry"]);
  affiliation("h");
  expect(selected()).toEqual(["Infantry"]);
  expect(document.querySelector(".tak-mark-selection")?.textContent).toContain("Hostile infantry");
  click('.tak-mark-tile[title="Armor"]');
  affiliation("n");
  expect(selected()).toEqual(["Armor"]);
  expect(JSON.parse(localStorage.getItem("battleops.tak.markFavourites")!)).toEqual(
    SEED_FAVOURITES,
  );
});

test("search respects the selected affiliation even when favourites include both sides", async () => {
  await open();
  const search = document.querySelector<HTMLInputElement>(
    '[aria-label="Search symbols and icons"]',
  )!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      search,
      "infantry",
    );
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  affiliation("n");
  expect(selected()).toEqual(["Infantry"]);
  expect(document.querySelector('[title="Hostile infantry"]')).toBeNull();
  expect(document.querySelectorAll('.tak-mark-tile[title="Infantry"]')).toHaveLength(1);
});

test("the palette draws the selected affiliation with a light outline on dark", async () => {
  await open();
  affiliation("n");
  const drawn = document.querySelector<HTMLImageElement>('.tak-mark-tile[title="Infantry"] img');
  expect(drawn?.getAttribute("src")).toBe(
    new ms.Symbol("10041000001211000000", {
      size: 28 * 0.6,
      infoColor: "#f6f7f9",
      outlineColor: "#f6f7f9",
      outlineWidth: 2,
    }).toDataURL(),
  );
});
