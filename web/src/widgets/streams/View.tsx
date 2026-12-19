import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { Player } from "../../media/Player.tsx";
import { resolveType, type StreamsConfig, streamUrl } from "./widget.ts";

const StreamsView = ({ config, onConfigure }: WidgetViewProps<StreamsConfig>) => {
  const url = streamUrl(config);
  if (!url) {
    return (
      <Placeholder
        title="No stream set"
        detail="Point this widget at a MediaMTX stream or an external video URL."
        action={{ label: "Choose stream", onClick: onConfigure }}
      />
    );
  }
  const type = resolveType(config);
  // key: a new URL or player type tears the old player down completely.
  return (
    <Player
      key={`${type}:${url}`}
      url={url}
      type={type}
      integrated={config.sourceType === "mediamtx"}
    />
  );
};

export default StreamsView;
