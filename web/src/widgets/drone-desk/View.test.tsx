import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { type Role, ROLE_LINE, ROLE_NAME, ROLES, useDeskRole } from "./role.ts";
import DroneDeskView from "./View.tsx";

vi.mock("./Board.tsx", () => ({ Board: () => <p>The board</p> }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("./role.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./role.ts")>()),
  useDeskRole: vi.fn(),
}));

const view = (plugins: boolean | null | undefined, role?: Role) => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(plugins);
  vi.mocked(useDeskRole).mockReturnValue([role, () => {}]);
  return renderToStaticMarkup(
    <MantineProvider>
      <DroneDeskView />
    </MantineProvider>,
  );
};

const expectNoBoard = (html: string) => expect(html).not.toContain("The board");

const expectNoRoles = (html: string) => {
  expect(html).not.toContain("Pick your role");
  for (const role of ROLES) expect(html).not.toContain(ROLE_NAME[role]);
};

test("plugins support off says so and shows no role", () => {
  const html = view(false, "team");
  expect(html).toContain("OpenDefence plugins support is off in this deployment");
  expect(html).toContain("Ask an administrator to turn it on.");
  expectNoRoles(html);
  expectNoBoard(html);
});

test("a server that could not be asked says so and offers a reload", () => {
  const html = view(null, "team");
  expect(html).toContain("Could not reach the server");
  expect(html).toContain("BattleOps could not ask the server for its settings.");
  expect(html).toContain("Reload");
  expectNoRoles(html);
  expectNoBoard(html);
});

test("while the server is being asked no role is offered", () => {
  for (const html of [view(undefined, "team"), view(undefined)]) {
    expectNoRoles(html);
    expectNoBoard(html);
  }
});

test("without a role the pick lists every role with its line", () => {
  const html = view(true);
  expect(html).toContain("Pick your role");
  expectNoBoard(html);
  for (const role of ROLES) {
    expect(html).toContain(ROLE_NAME[role]);
    expect(html).toContain(ROLE_LINE[role].replace("'", "&#x27;"));
  }
});

test("with a role the desk shows the role button and the board, not the pick", () => {
  const html = view(true, "team");
  expect(html).toContain("Role: Drone team");
  expect(html).toContain("The board");
  expect(html).not.toContain("Nothing to show yet");
  expect(html).not.toContain("Pick your role");
});
