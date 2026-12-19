import { notifications } from "@mantine/notifications";
import type { Map as MapLibreMap } from "maplibre-gl";
import { isBrowserPlayable } from "../../media/source.ts";
import type { RecipientGroup } from "../contacts/SendTo.tsx";
import type { CoordFormat } from "../coords.ts";
import type { Position, TakItem } from "../cot.ts";
import { newMarkerEvent } from "../drawing/new-items.ts";
import type { Sender } from "../identity.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import { publicContentUrl, uploadFile } from "../rest.ts";
import { sendCot } from "../session.ts";
import { aliasEvent } from "./aliases.ts";
import { FloatingPlayer, itemPoint } from "./FloatingPlayer.tsx";
import {
  closeVideo,
  closeVideoList,
  openVideo,
  removeAlias,
  saveAlias,
  useVideoState,
} from "./store.ts";
import { VideoList } from "./VideoList.tsx";

// ATAK's default spot marker colour for a new point.
const SNAPSHOT_COLOR = "#ffffff";

type Props = {
  items: TakItem[];
  contacts: RecipientGroup[];
  sender: Sender;
  /** Why links can't be sent to TAK users now. */
  sendReason: string | undefined;
  /** Why a new marker can't be written now (plan mode takes it as a draft). */
  submitReason: string | undefined;
  onSubmit: (event: CotEvent) => void;
  onShowItem: (item: TakItem) => void;
  coordFormat: CoordFormat;
  map: MapLibreMap | undefined;
  isMobile: boolean;
};

/** The floating video player and ATAK's Video tool list, over the map. */
export const VideoDock = ({
  items,
  contacts,
  sender,
  sendReason,
  submitReason,
  onSubmit,
  onShowItem,
  coordFormat,
  map,
  isMobile,
}: Props) => {
  const { aliases, listOpen, playing } = useVideoState();
  const shown = playing && isBrowserPlayable(playing.url) ? playing : undefined;
  if (!shown && !listOpen) return null;
  const item = shown?.itemUid ? items.find((i) => i.uid === shown.itemUid) : undefined;

  const snapshotMarker = async (photo: File) => {
    if (!shown) return;
    const centre = map?.getCenter();
    const position: Position | undefined =
      itemPoint(item) ?? (centre ? [centre.lng, centre.lat] : undefined);
    if (!position) return;
    try {
      const hash = await uploadFile(photo, photo.name, sender.uid);
      onSubmit(
        newMarkerEvent(
          {
            kind: "spot",
            color: SNAPSHOT_COLOR,
            name: `${shown.name} snapshot`,
            remarks: `Snapshot from ${shown.name}\nPhoto: ${publicContentUrl(hash)}`,
            position,
          },
          sender,
        ),
      );
      notifications.show({
        color: "success",
        message: item
          ? `Snapshot marker placed at ${item.callsign ?? "the camera"}`
          : "Snapshot marker placed at the map centre",
      });
    } catch (err) {
      notifications.show({
        color: "danger",
        title: "Snapshot not uploaded",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div className="tak-video-dock" data-mobile={isMobile || undefined}>
      {shown && (
        <FloatingPlayer
          key={shown.url}
          video={shown}
          item={item}
          coordFormat={coordFormat}
          onShowItem={onShowItem}
          onSnapshotMarker={(photo) => void snapshotMarker(photo)}
          snapshotMarkerReason={submitReason}
          onClose={closeVideo}
          movable={!isMobile}
        />
      )}
      {listOpen && (
        <VideoList
          aliases={aliases}
          items={items}
          playingUrl={shown?.url}
          contacts={contacts}
          sendReason={sendReason}
          onPlay={openVideo}
          onShowItem={onShowItem}
          onAdd={saveAlias}
          onRemove={removeAlias}
          onSend={(alias, callsigns) => {
            if (!sendCot(aliasEvent(alias, sender, callsigns), { local: false }))
              throw new Error("Not connected to TAK");
          }}
          onClose={closeVideoList}
        />
      )}
    </div>
  );
};
