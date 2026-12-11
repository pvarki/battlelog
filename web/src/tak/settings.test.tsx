import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { useMapSettings } from "./settings.ts";

const ShownMissions = () => <>{JSON.stringify([...useMapSettings().shownMissions])}</>;

test("the Map page shows the Deploy App's RECON feed until the user changes it", () => {
  const markup = renderToStaticMarkup(
    <MantineProvider>
      <ShownMissions />
    </MantineProvider>,
  );
  expect(markup).toContain(JSON.stringify(["RECON"]).replaceAll('"', "&quot;"));
});
