import { Box } from "@mantine/core";
import { Placeholder } from "../components/Placeholder.tsx";
import { HelpButton } from "../guides/GuideHost.tsx";
import { useIsMobile } from "../viewport.ts";

/**
 * "Views" is the view itself: the route's loader sends you to the one this
 * screen had open last, or the first in the list. The list is the side panel
 * (a slide-in sheet on a phone), so a page of its own would only repeat it, and
 * the log it used to show is the Events page. This is what is left when there
 * is no view to open.
 */
export const DashboardsPage = () => {
  const isMobile = useIsMobile();
  return (
    <Box h="calc(100dvh - 48px)">
      <Placeholder
        title="No views yet"
        detail={
          isMobile
            ? "Views are created and managed on a desktop screen."
            : "A view is a screen of widgets over the event log. Create one with the icons at the top of the side panel."
        }
      />
      {!isMobile && <HelpButton guide="basics" movable />}
    </Box>
  );
};
