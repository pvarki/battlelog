import { ActionIcon, Menu } from "@mantine/core";
import { IconBolt, IconRss, IconSettings } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { type ComponentPropsWithRef, createContext, useContext } from "react";
import { useIsMobile } from "../viewport.ts";

/** Opens Event rules. The dialog itself is held by the shell, above every layout. */
export const ShowRulesContext = createContext<() => void>(() => {});

type Variant = "subtle" | "default";

const RssItem = () => (
  <Menu.Item
    leftSection={<IconRss size={14} />}
    renderRoot={(props) => <Link to="/settings/rss-feeds" {...props} />}
  >
    RSS Feeds
  </Menu.Item>
);

// Menu.Target hands its click handler and ref to this, so both must reach the button.
const Cog = ({ variant, ...target }: ComponentPropsWithRef<"button"> & { variant: Variant }) => (
  <ActionIcon
    {...target}
    aria-label="Settings"
    title="Settings"
    variant={variant}
    color="gray"
    // Among buttons it takes their height.
    size={variant === "default" ? "input-sm" : undefined}
  >
    <IconSettings size={19} />
  </ActionIcon>
);

/** The cog. Event rules are managed on a desktop screen only. */
export const SettingsMenu = ({ variant = "subtle" }: { variant?: Variant }) => {
  const isMobile = useIsMobile();
  const showRules = useContext(ShowRulesContext);
  return (
    <Menu position="bottom-end" shadow="md">
      <Menu.Target>
        <Cog variant={variant} />
      </Menu.Target>
      <Menu.Dropdown>
        {!isMobile && (
          <Menu.Item leftSection={<IconBolt size={14} />} onClick={showRules}>
            Event rules
          </Menu.Item>
        )}
        <RssItem />
      </Menu.Dropdown>
    </Menu>
  );
};
