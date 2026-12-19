import { ActionIcon, Alert, Anchor, Button, Group, Tooltip } from "@mantine/core";
import { IconExternalLink, IconRefresh } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { t, tx } from "../../i18n/index.ts";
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
        title={t("iframe.noPage")}
        detail={t("iframe.noPageDetail")}
        action={{ label: t("iframe.setPage"), onClick: onConfigure }}
      />
    );
  }
  const url = embeddableUrl(config.url);
  if (!url) {
    return (
      <Placeholder
        title={t("iframe.cantEmbed")}
        detail={t("iframe.cantEmbedDetail")}
        action={{ label: t("iframe.fixUrl"), onClick: onConfigure }}
      />
    );
  }

  if (isAppOrigin(url, window.location.origin)) {
    return (
      <Placeholder
        title={t("iframe.self")}
        detail={t("iframe.selfDetail")}
        action={{ label: t("iframe.fixUrl"), onClick: onConfigure }}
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
          {t("widgets.iframe.pageNotShowing")}
        </Button>
        <Tooltip label={t("common.reload")}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("common.reload")}
            onClick={reload}
          >
            <IconRefresh size={14} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("iframe.openInNewTab")}>
          <ActionIcon
            component="a"
            href={url.href}
            target="_blank"
            rel="noopener noreferrer"
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("iframe.openInNewTab")}
          >
            <IconExternalLink size={14} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {help && (
        <Alert title={t("widgets.iframe.pageNotShowing")} p="xs">
          {tx("widgets.iframe.blockedHelp", {
            link: (
              <Anchor href={url.href} target="_blank" rel="noopener noreferrer">
                {t("widgets.iframe.openInNewTab", { host: url.host })}
              </Anchor>
            ),
          })}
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
