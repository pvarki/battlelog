import {
  Badge,
  Button,
  CloseButton,
  Group,
  ScrollArea,
  Stack,
  Switch,
  Text,
  Title,
} from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type ComponentProps, useState } from "react";
import { useNow } from "../../use-now.ts";
import { useWrites, type WriteState } from "../commands.ts";
import type { RecipientGroup } from "../contacts/SendTo.tsx";
import type { CoordFormat } from "../coords.ts";
import type { CotEvent, Position, TakItem } from "../cot.ts";
import type { RingsKind } from "../drawing/rings-look.ts";
import { canBeFence } from "../geofence/geofence.ts";
import { GeofenceSection } from "../geofence/GeofenceSection.tsx";
import { labelOf, STATUS_LABEL, statusOf, type UnitStatus } from "../items.ts";
import { ElevationProfile } from "../map/ElevationProfile.tsx";
import { iconUrl } from "../map/symbols.ts";
import type { Dem } from "../map/terrain.ts";
import type { Mission } from "../missions/missions.ts";
import { useUnits } from "../settings.ts";
import { AttachPhoto } from "./AttachPhoto.tsx";
import { EditItem } from "./EditItem.tsx";
import { isPointItem, itemActions } from "./item-actions.ts";
import { headerFacts, typeLine } from "./item-summary.ts";
import { type CorridorEdits, ItemActionBar } from "./ItemActionBar.tsx";
import { ItemFields } from "./ItemFields.tsx";
import { LogThis } from "./LogThis.tsx";
import { RouteSection } from "./RouteSection.tsx";

type Props = {
  dem?: Dem;
  map?: MapLibreMap;
  item: TakItem;
  coordFormat: CoordFormat;
  /** Why the item can't be changed from here, or undefined when it can. */
  readOnlyReason: string | undefined;
  /** The user's callsign, which uploads are credited to. */
  callsign: string | null | undefined;
  /** TAK users, for sending the item or photos to chosen people. */
  contacts: RecipientGroup[];
  /** Why the item can't be sent to people, or undefined when it can. */
  sendReason: string | undefined;
  onSubmit: (event: CotEvent) => void;
  submitLabel: string;
  /** Starts moving or reshaping the item on the map; undefined when its geometry can't be edited. */
  onEditShape: (() => void) | undefined;
  /** The drawing tools are still loading, so editing can't start yet. */
  editShapeLoading: boolean;
  /** Photos kept with the item's local draft. */
  localPhotos: File[] | undefined;
  /** Keeps a photo with the item's local draft; nothing is uploaded. */
  onKeepPhoto: (photo: File) => void;
  /** Whether the map shows where this item has been. */
  tracking: boolean;
  /** Undefined when tracks can't be switched per item (all are shown). */
  onToggleTrack: (() => void) | undefined;
  /** Opens the track's details: line, span, export, replay. */
  onOpenTrack: () => void;
  /** Names of the missions (Data Sync) that hold this item. */
  missions: string[];
  /** Every mission the item could be added to. */
  allMissions: Mission[];
  /** Who this browser writes to TAK as; undefined without a callsign. */
  clientUid: string | undefined;
  /** The moment shown when replaying history; undefined when live. */
  replayAt?: number;
  /** Opens a BattleLog log entry linked to the item. */
  onOpenEvent: (eventId: string) => void;
  /** The picture, for naming and selecting a drone's operator and its sensor point. */
  items: TakItem[];
  onSelectItem: (uid: string) => void;
  /** Lists the items carrying a hashtag. */
  onTag: (tag: string) => void;
  /** For a corridor: its form and ending it. */
  corridorEdits?: CorridorEdits;
  /** Whether the area tool is on: without it a corridor has no edits of its own here. */
  areaTool: boolean;
  onCenter: () => void;
  /** Whether the map is locked on this item. */
  following: boolean;
  onFollow: () => void;
  /** Opens a chat with a TAK user. */
  onChat: () => void;
  /** Where I am, for the item's distance and bearing; undefined without a fix. */
  from: Position | undefined;
  bloodhound?: { active: boolean; onToggle: () => void };
  /** Opens the range rings or bullseye card on the item; undefined where it can't have them. */
  onRings?: (kind: RingsKind) => void;
  onClose: () => void;
} & Pick<ComponentProps<typeof ItemActionBar>, "onRangeBearing" | "request" | "onRequestHandled">;

const WRITE_BADGE: Record<WriteState, { label: string; color: string }> = {
  sending: { label: "Sending…", color: "gray" },
  confirmed: { label: "Saved to TAK", color: "success" },
  unconfirmed: { label: "Not confirmed by TAK", color: "warning" },
  failed: { label: "Not sent to TAK", color: "danger" },
};

/** Everything known about the selected item, and what can be done to it. */
export const ItemDetails = ({
  dem,
  map,
  item,
  coordFormat,
  readOnlyReason,
  callsign,
  contacts,
  sendReason,
  onSubmit,
  submitLabel,
  onEditShape,
  editShapeLoading,
  localPhotos,
  onKeepPhoto,
  tracking,
  onToggleTrack,
  onOpenTrack,
  missions,
  allMissions,
  clientUid,
  replayAt,
  onOpenEvent,
  items,
  onSelectItem,
  onTag,
  corridorEdits,
  areaTool,
  onCenter,
  following,
  onFollow,
  onChat,
  from,
  bloodhound,
  onRings,
  onClose,
  ...fromMap
}: Props) => {
  const liveNow = useNow(10_000);
  const now = replayAt ?? liveNow;
  const [editing, setEditing] = useState<false | { status?: UnitStatus }>(false);
  const [loggingAt, setLoggingAt] = useState<number>();
  const write = useWrites().get(item.uid);
  const units = useUnits();
  const status = statusOf(item, now);
  const icon = iconUrl(item, status !== "online");
  const [photo, setPhoto] = useState<File | null>(null);
  const photoDialog = useFileDialog({
    accept: "image/*",
    multiple: false,
    resetOnOpen: true,
    onChange: (files) => setPhoto(files?.[0] ?? null),
  });
  const actions = itemActions(item, {
    readOnlyReason,
    callsign,
    clientUid,
    missionCount: allMissions.length,
    areaTool,
  });

  if (loggingAt !== undefined)
    return (
      <LogThis
        item={item}
        at={loggingAt}
        coordFormat={coordFormat}
        chat={{ callsign, items, reason: sendReason }}
        onBack={() => setLoggingAt(undefined)}
        onClose={() => setLoggingAt(undefined)}
      />
    );

  return (
    <Stack gap="sm" h="100%">
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="sm">
        {icon && <img src={icon} alt="" className="tak-item-icon" />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <Text fz="xs" c="dimmed" tt="uppercase" fw={600} truncate>
            {typeLine(item)}
          </Text>
          <Title order={3} fz="lg" style={{ overflowWrap: "anywhere" }}>
            {labelOf(item)}
          </Title>
          <Group gap={6} wrap="nowrap">
            <Badge
              variant="outline"
              tt="none"
              style={{ flexShrink: 0 }}
              color={status === "online" ? "success" : status === "stale" ? "warning" : "gray"}
            >
              {STATUS_LABEL[status]}
            </Badge>
            <Text fz="xs" c="dimmed" className="tak-mono" truncate>
              {headerFacts(item, now, from, units)}
            </Text>
          </Group>
        </div>
        <CloseButton size="sm" onClick={onClose} aria-label="Close details" />
      </Group>

      {write && (
        <Badge variant="light" color={WRITE_BADGE[write].color} role="status">
          {WRITE_BADGE[write].label}
        </Badge>
      )}

      <ItemActionBar
        hidden={!!editing}
        item={item}
        actions={actions}
        write={write}
        callsign={callsign}
        contacts={contacts}
        sendReason={sendReason}
        localPhotos={localPhotos}
        allMissions={allMissions}
        clientUid={clientUid}
        replayAt={replayAt}
        onSubmit={onSubmit}
        onCenter={onCenter}
        following={following}
        onFollow={onFollow}
        bloodhound={bloodhound}
        onRings={onRings}
        onChat={onChat}
        readOnlyReason={readOnlyReason}
        onAttachPhoto={photoDialog.open}
        onLog={setLoggingAt}
        onEdit={() => setEditing({})}
        onMarkDestroyed={() => setEditing({ status: "destroyed" })}
        onEditShape={onEditShape}
        editShapeLoading={editShapeLoading}
        {...fromMap}
        corridor={corridorEdits && { ...corridorEdits, readOnlyReason }}
      />
      {readOnlyReason && !editing && (
        <Text fz="xs" c="dimmed" role="note">
          Read only: {readOnlyReason}
        </Text>
      )}

      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        <Stack gap="sm">
          {dem && map && item.geometry.type === "LineString" && (
            <ElevationProfile dem={dem} map={map} points={item.geometry.coordinates} />
          )}
          {item.type === "b-m-r" && !editing && (
            <RouteSection item={item} readOnly={!!readOnlyReason} onSubmit={onSubmit} />
          )}
          <ItemFields
            item={item}
            now={now}
            coordFormat={coordFormat}
            items={items}
            onSelectItem={onSelectItem}
            onTag={onTag}
            missions={missions}
            onOpenEvent={onOpenEvent}
            onAddPhoto={actions.attachPhoto && !editing ? photoDialog.open : undefined}
            localPhotos={localPhotos}
            track={
              isPointItem(item) &&
              !editing && (
                <Group justify="space-between" gap="xs" align="flex-start">
                  <Switch
                    size="xs"
                    label="Show track"
                    description={onToggleTrack ? undefined : "All tracks are shown (Layers)"}
                    checked={tracking}
                    disabled={!onToggleTrack}
                    onChange={onToggleTrack}
                  />
                  <Button size="compact-xs" variant="default" onClick={onOpenTrack}>
                    Track details
                  </Button>
                </Group>
              )
            }
            geofence={
              canBeFence(item) &&
              !editing && (
                <GeofenceSection
                  item={item}
                  readOnly={!!readOnlyReason}
                  onSubmit={onSubmit}
                  submitLabel={submitLabel}
                />
              )
            }
          />
        </Stack>
      </ScrollArea>
      {actions.attachPhoto && (
        <AttachPhoto
          item={item}
          photo={photo}
          onKeep={onKeepPhoto}
          onClose={() => setPhoto(null)}
        />
      )}

      {editing ? (
        <EditItem
          item={item}
          status={editing.status}
          onSubmit={onSubmit}
          submitLabel={submitLabel}
          onDone={() => setEditing(false)}
        />
      ) : null}
    </Stack>
  );
};
