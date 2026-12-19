import { Pill } from "@mantine/core";
import { getRouteApi } from "@tanstack/react-router";
import type { EventResponse } from "../../api.ts";
import { t } from "../../i18n/index.ts";
import { linkOfEvent } from "../../tak/links.ts";

const dashboardRoute = getRouteApi("/d/$dashboardId");

/** Shows which map selection a widget follows, and lets go of it. */
export const TakSelectionPill = ({
  uid,
  events,
}: {
  uid: string;
  events: EventResponse[] | null;
}) => {
  const navigate = dashboardRoute.useNavigate();
  const callsign = events?.map(linkOfEvent).find((link) => link?.callsign)?.callsign;
  return (
    <Pill
      withRemoveButton
      removeButtonProps={{ "aria-label": t("widgets.feed.clearTheMapSelection") }}
      onRemove={() => navigate({ search: (prev) => ({ ...prev, tak: undefined }), replace: true })}
      mb={4}
    >
      {t("widgets.feed.linkedTo", { name: callsign ?? uid })}
    </Pill>
  );
};
