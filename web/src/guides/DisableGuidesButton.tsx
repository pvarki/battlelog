import { Button } from "@mantine/core";
import { IconEyeOff } from "@tabler/icons-react";
import { t } from "../i18n/index.ts";
import { turnOffAutoOpen, useGuidesAutoOpen } from "./store.ts";

/**
 * Ported from the Deploy App (react-rasenmaeher-ui-v3, components/guides/
 * DisableGuidesButton). Opt out of guides opening by themselves, from inside
 * the guide that just opened, so whoever is onboarding a group can say "press
 * that button" on the first screen. It closes the guide too: pressing it means
 * now, not on the next page.
 *
 * The help buttons keep working afterwards. Renders nothing once guides are
 * already off, so a guide opened by hand does not offer to turn off something
 * that is off.
 */
export const DisableGuidesButton = () => {
  const autoOpen = useGuidesAutoOpen();
  if (!autoOpen) return null;
  return (
    <Button
      variant="subtle"
      color="gray"
      size="compact-xs"
      fw={400}
      c="dimmed"
      leftSection={<IconEyeOff size={14} stroke={1.5} />}
      justify="flex-start"
      onClick={turnOffAutoOpen}
      style={{ alignSelf: "flex-start" }}
    >
      {t("guides.disableGuidesButton.donTOpenGuidesAutomatically")}
    </Button>
  );
};
