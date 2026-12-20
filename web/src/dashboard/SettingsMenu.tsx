import { ActionIcon, Menu } from "@mantine/core";
import {
  IconArrowDown,
  IconBolt,
  IconBook,
  IconRss,
  IconSettings,
  IconUserShield,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import {
  type ComponentPropsWithRef,
  createContext,
  lazy,
  Suspense,
  useContext,
  useState,
} from "react";
import type { GuideId } from "../guides/guides.ts";
import { openGuide, useBookInMenu } from "../guides/store.ts";
import { useIsMobile } from "../viewport.ts";
import { useEditMode } from "./panel-state.ts";

/** Opens Event rules. The dialog itself is held by the shell, above every layout. */
export const ShowRulesContext = createContext<() => void>(() => {});

// The TAK client's code loads only when asked for.
const PhoneTakSettings = lazy(() => import("../tak/PhoneTakSettings.tsx"));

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

/**
 * The cog. Event rules are managed on a desktop screen only. `guide` is the guide the
 * book opens here, listed when the book has been moved into this menu.
 */
export const SettingsMenu = ({
  variant = "subtle",
  guide,
}: {
  variant?: Variant;
  guide?: GuideId;
}) => {
  const isMobile = useIsMobile();
  const showRules = useContext(ShowRulesContext);
  const [bookInMenu, setBookInMenu] = useBookInMenu();
  // Moving the book is arranging the screen, so it goes back in edit mode, as it came.
  const editing = useEditMode();
  const [takSettings, setTakSettings] = useState(false);
  return (
    <>
      <Menu position="bottom-end" shadow="md">
        <Menu.Target>
          <Cog variant={variant} />
        </Menu.Target>
        <Menu.Dropdown>
          {bookInMenu && guide && (
            <Menu.Item leftSection={<IconBook size={14} />} onClick={() => openGuide(guide)}>
              Guide
            </Menu.Item>
          )}
          {bookInMenu && guide && editing && (
            <Menu.Item
              leftSection={<IconArrowDown size={14} />}
              onClick={() => setBookInMenu(false)}
            >
              Put the book back in the corner
            </Menu.Item>
          )}
          {!isMobile && (
            <Menu.Item leftSection={<IconBolt size={14} />} onClick={showRules}>
              Event rules
            </Menu.Item>
          )}
          <RssItem />
          {/* A desktop screen has these on the Map page. */}
          {isMobile && (
            <Menu.Item
              leftSection={<IconUserShield size={14} />}
              onClick={() => setTakSettings(true)}
            >
              TAK settings
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
      {takSettings && (
        <Suspense>
          <PhoneTakSettings onClose={() => setTakSettings(false)} />
        </Suspense>
      )}
    </>
  );
};
