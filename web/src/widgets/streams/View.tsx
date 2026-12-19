import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { t } from "../../i18n/index.ts";
import { Player } from "../../media/Player.tsx";
import { resolveType, type StreamsConfig } from "./widget.ts";

const StreamsView = ({ config, onConfigure }: WidgetViewProps<StreamsConfig>) => {
  const url = config.url.trim();
  if (!url) {
    return (
      <Placeholder
        title={t("stream.noStream")}
        detail={t("stream.noStreamDetail")}
        action={{ label: t("stream.setUrl"), onClick: onConfigure }}
      />
    );
  }
  const type = resolveType(config);
  // key: a new URL or player type tears the old player down completely.
  return <Player key={`${type}:${url}`} url={url} type={type} />;
};

export default StreamsView;
