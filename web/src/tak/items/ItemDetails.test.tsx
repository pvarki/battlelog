// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import type { TakItem } from "../cot.ts";
import { ItemDetails } from "./ItemDetails.tsx";

// The fields list reads BattleOps's event stream, which has no place in a test of the buttons.
vi.mock("./ItemFields.tsx", () => ({ ItemFields: () => null }));
// The header's symbol paints on a canvas, which the test DOM lacks.
vi.mock("../map/symbols.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../map/symbols.ts")>()),
  iconUrl: () => undefined,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const area: TakItem = {
  uid: "uavops.cor.00000000000000000000000000000001",
  type: "u-d-f",
  callsign: "K1",
  time: 0,
  stale: 1,
  geometry: { type: "Polygon", coordinates: [] },
  event: {} as TakItem["event"],
  corridor: { unit: "k-j1", t0: 0, t1: 1, by: "HQ", mod: 1, type: "air" },
};

let root: Root;
const render = (areaTool: boolean, item: TakItem = area) =>
  act(async () =>
    root.render(
      <MantineProvider env="test" theme={theme}>
        <ItemDetails
          item={item}
          coordFormat="dd"
          readOnlyReason={undefined}
          callsign="me"
          contacts={[]}
          sendReason={undefined}
          onSubmit={vi.fn()}
          submitLabel="Save to TAK"
          onEditShape={() => {}}
          editShapeLoading={false}
          localPhotos={undefined}
          onKeepPhoto={vi.fn()}
          tracking={false}
          onToggleTrack={undefined}
          onOpenTrack={vi.fn()}
          missions={[]}
          allMissions={[]}
          clientUid="BattleOps-me"
          onOpenEvent={vi.fn()}
          items={[item]}
          onSelectItem={vi.fn()}
          onTag={vi.fn()}
          corridorEdits={{ onEdit: vi.fn(), onReopen: vi.fn(), onEnd: vi.fn() }}
          areaTool={areaTool}
          onCenter={vi.fn()}
          following={false}
          onFollow={vi.fn()}
          onChat={vi.fn()}
          from={undefined}
          onClose={vi.fn()}
        />
      </MantineProvider>,
    ),
  );
const buttons = () =>
  [...document.querySelectorAll("button")].map((b) => b.textContent?.trim()).filter(Boolean);

beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("with the area tool on, an area offers Edit, Edit area and End now or Reopen", async () => {
  await render(true);
  expect(buttons()).toEqual(expect.arrayContaining(["Edit", "Edit area"]));
  expect(buttons().some((b) => b === "End now" || b === "Reopen")).toBe(true);
});

test("with the area tool off, an area has none of them, and still centres and sends", async () => {
  await render(false);
  for (const label of ["Edit area", "End now", "Reopen"]) expect(buttons()).not.toContain(label);
  // Every item keeps its three buttons in the same places; an area's generic Edit stays shut.
  const edit = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === "Edit",
  );
  expect(edit?.disabled).toBe(true);
  expect(buttons()).toEqual(expect.arrayContaining(["Centre", "Send to…"]));
});

test("the tool changes nothing for an item that is not an area", async () => {
  const marker: TakItem = { ...area, uid: "m", type: "a-f-G", corridor: undefined };
  await render(false, marker);
  expect(buttons()).toContain("Edit");
  expect(buttons()).not.toContain("Edit area");
});
