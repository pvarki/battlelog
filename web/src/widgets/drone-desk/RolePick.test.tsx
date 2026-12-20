import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Role } from "./role.ts";
import { RolePick } from "./RolePick.tsx";

const pick = (value: Role | undefined, onBack?: () => void) =>
  renderToStaticMarkup(
    <MantineProvider>
      <RolePick value={value} onPick={() => {}} onBack={onBack} />
    </MantineProvider>,
  );

test("only the picked role's row is pressed", () => {
  const html = pick("toc");
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html.match(/aria-pressed="false"/g)).toHaveLength(4);
  const pressed = html.match(/<button[^>]*aria-pressed="true"[^>]*>.*?<\/button>/s)?.[0];
  expect(pressed).toContain("TOC");
  expect(pressed).not.toContain("HQ");
});

test("no role picked leaves every row unpressed", () => {
  expect(pick(undefined)).not.toContain('aria-pressed="true"');
});

test("Back shows only when onBack is given", () => {
  expect(pick("toc")).not.toContain("Back");
  expect(pick("toc", () => {})).toContain("Back");
});
