import { ActionIcon, Alert, Anchor, Button, Group, Tooltip } from "@mantine/core";
import { IconExternalLink, IconRefresh } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { embeddableUrl, type IframeConfig, isAppOrigin, sandboxFor } from "./widget.ts";

const IframeView = ({ config, editMode, onConfigure }: WidgetViewProps<IframeConfig>) => {
  const [help, setHelp] = useState(false);
  const [reloads, setReloads] = useState(0);
  const reload = () => setReloads((n) => n + 1);

  useEffect(() => {
    if (!config.refreshSeconds) return;
    const timer = setInterval(reload, config.refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [config.refreshSeconds]);

  if (!config.url.trim()) {
    return (
      <Placeholder
        title="No page set"
        detail="Point this widget at a web page to embed it here."
        action={{ label: "Set page URL", onClick: onConfigure }}
      />
    );
  }
  const url = embeddableUrl(config.url);
  if (!url) {
    return (
      <Placeholder
        title="This address can't be embedded"
        detail="Only absolute http:// or https:// URLs are shown."
        action={{ label: "Fix URL", onClick: onConfigure }}
      />
    );
  }

  if (isAppOrigin(url, window.location.origin)) {
    return (
      <Placeholder
        title="BattleLog can't embed itself"
        detail="Pages from BattleLog's own address are blocked so they can't act as you."
        action={{ label: "Fix URL", onClick: onConfigure }}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Group gap={4} px="xs" py={2} wrap="nowrap" className="screen-only">
        <Button
          size="compact-xs"
          variant="subtle"
          mr="auto"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
        >
          Page not showing?
        </Button>
        <Tooltip label="Reload">
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Reload" onClick={reload}>
            <IconRefresh size={14} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Open in new tab">
          <ActionIcon
            component="a"
            href={url.href}
            target="_blank"
            rel="noopener noreferrer"
            variant="subtle"
            color="gray"
            size="sm"
            aria-label="Open in new tab"
          >
            <IconExternalLink size={14} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {help && (
        <Alert title="Page not showing?" p="xs">
          The site may block embedding or require sign-in.{" "}
          <Anchor href={url.href} target="_blank" rel="noopener noreferrer">
            Open {url.host} in a new tab
          </Anchor>{" "}
          or use Reload to try again.
        </Alert>
      )}
      <iframe
        // key: a reload or a sandbox change needs a fresh browsing context.
        key={`${reloads}:${config.sandbox}`}
        src={url.href}
        title={config.title?.trim() || url.host}
        sandbox={sandboxFor(config.sandbox)}
        referrerPolicy="no-referrer"
        loading="lazy"
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          border: 0,
          display: "block",
          // Iframes swallow pointer events, which would break grid drag/resize.
          pointerEvents: editMode ? "none" : undefined,
        }}
      />
    </div>
  );
};

export default IframeView;
