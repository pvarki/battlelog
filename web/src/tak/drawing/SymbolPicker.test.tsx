// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import ms from "milsymbol";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { QUICK_SYMBOLS, sidcOf, type SymbolChoice } from "./symbol-catalogue.ts";
import { DEFAULT_SYMBOL, ON_DARK_STYLE, SymbolPicker } from "./SymbolPicker.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const Picker = () => {
  const [value, setValue] = useState<SymbolChoice>(DEFAULT_SYMBOL);
  return <SymbolPicker value={value} onChange={setValue} />;
};

const open = () => {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  act(() =>
    root?.render(
      <MantineProvider>
        <Picker />
      </MantineProvider>,
    ),
  );
};

const click = (el: Element | null) => {
  if (!el) throw new Error("not found");
  act(() => (el as HTMLElement).click());
};
const quick = (label: string) => click(document.querySelector(`[aria-label="${label}"]`));
const affiliation = (value: string) =>
  click(document.querySelector(`input[type="radio"][value="${value}"]`));
const selected = () =>
  [...document.querySelectorAll('[aria-pressed="true"][aria-label]')].map((el) =>
    el.getAttribute("aria-label"),
  );

test("switching to Hostile keeps one quick symbol selected", () => {
  open();
  expect(selected()).toEqual(["Infantry"]);
  affiliation("h");
  expect(selected()).toEqual(["Infantry"]);
});

test("every quick symbol is drawn in the chosen affiliation", () => {
  open();
  affiliation("n");
  const drawn = [...document.querySelectorAll("[aria-label] img")].map((img) =>
    img.getAttribute("src"),
  );
  const neutral = QUICK_SYMBOLS.map(({ symbol, headquarters }) =>
    new ms.Symbol(
      sidcOf({ ...DEFAULT_SYMBOL, symbol, affiliation: "n", headquarters: !!headquarters }),
      { size: 16, uniqueDesignation: "", ...ON_DARK_STYLE },
    ).toDataURL(),
  );
  expect(drawn).toEqual(neutral);
});

test("the quick symbol clicked stays selected across affiliations", () => {
  open();
  quick("Armour");
  affiliation("n");
  expect(selected()).toEqual(["Armour"]);
  affiliation("h");
  expect(selected()).toEqual(["Armour"]);
});
