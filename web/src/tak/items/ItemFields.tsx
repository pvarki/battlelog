import { Anchor, CopyButton, Group, Image, Text, UnstyledButton } from "@mantine/core";
import {
  IconBattery2,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconDeviceMobile,
  IconGauge,
  IconNavigation,
  IconPlus,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { formatAge, formatDateTime } from "../../time.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { TakItem } from "../cot.ts";
import { isImage, useAttachments } from "../inbox/import.ts";
import { anchorOf, hasPosition, labelOf, shortDevice, UNIT_STATUSES } from "../items.ts";
import { type LocationErrorCat, locationErrorCat } from "../location-error.ts";
import { contentLinks } from "../rest.ts";
import { useUnits } from "../settings.ts";
import { formatRange } from "../units.ts";
import { localPhotoUrl } from "./attachments.ts";
import { CasevacFields } from "./CasevacFields.tsx";
import { remarksParts } from "./hashtags.ts";
import { isTakUser, unitStatusOfItem } from "./item-actions.ts";
import { staleText } from "./item-summary.ts";
import { ItemLogEntries } from "./ItemLog.tsx";
import { VideoFeed } from "./VideoFeed.tsx";

const Field = ({
  label,
  wide,
  children,
}: {
  label: string;
  /** Takes the whole row of the grid. */
  wide?: boolean;
  children: ReactNode;
}) => (
  <div data-wide={wide || undefined}>
    <Text fz="xs" c="dimmed">
      {label}
    </Text>
    <Text fz="sm" component="div">
      {children}
    </Text>
  </div>
);

/** Another item by name, selected on click; just its uid when the picture doesn't hold it. */
const ItemLink = ({
  uid,
  items,
  onSelect,
}: {
  uid: string;
  items: TakItem[];
  onSelect: (uid: string) => void;
}) => {
  const target = items.find((i) => i.uid === uid);
  if (!target) return <span className="tak-mono">{uid}</span>;
  return (
    <Anchor component="button" type="button" fz="sm" onClick={() => onSelect(uid)}>
      {labelOf(target)}
    </Anchor>
  );
};

/** ATAK's TLECategory colours; the rest keep the text colour. */
const CAT_COLOR: Partial<Record<LocationErrorCat, string>> = {
  CAT1: "green.5",
  CAT2: "yellow.5",
  CAT3: "red.5",
};

/** Remarks with each hashtag a link that lists the items carrying it. */
const Remarks = ({ text, onTag }: { text: string; onTag: (tag: string) => void }) => (
  <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
    {remarksParts(text).map((part, i) =>
      part.tag ? (
        <Anchor
          key={i}
          component="button"
          type="button"
          fz="inherit"
          title={`Show items tagged ${part.text}`}
          style={{ textAlign: "left", overflowWrap: "anywhere", maxWidth: "100%" }}
          onClick={() => onTag(part.text)}
        >
          {part.text}
        </Anchor>
      ) : (
        part.text
      ),
    )}
  </span>
);

const absoluteTime = (ms: number) => formatDateTime(ms);

type Props = {
  item: TakItem;
  /** Now, or the moment shown when replaying history. */
  now: number;
  coordFormat: CoordFormat;
  /** The picture, for naming and selecting a drone's operator and its sensor point. */
  items: TakItem[];
  onSelectItem: (uid: string) => void;
  onTag: (tag: string) => void;
  /** Names of the missions (Data Sync) that hold this item. */
  missions: string[];
  /** Opens a BattleLog log entry linked to the item. */
  onOpenEvent: (eventId: string) => void;
  /** Shown after the facts, before the log entries. */
  geofence: ReactNode;
  /** The show-track switch, beside the age; nothing for items without a track. */
  track: ReactNode;
  /** Opens the photo picker; undefined when photos can't be attached. */
  onAddPhoto: (() => void) | undefined;
  /** Photos kept with the item's draft in this browser only. */
  localPhotos?: File[];
};

/** A TAK user's live state at a glance: value over label. */
const Tile = ({ icon, value, label }: { icon: ReactNode; value: string; label: string }) => (
  <div className="tak-tile">
    {icon}
    <Text fz="sm" fw={700} truncate>
      {value}
    </Text>
    <Text fz="xs" c="dimmed" truncate>
      {label}
    </Text>
  </div>
);

const UserTiles = ({ item }: { item: TakItem }) => {
  const device = item.device ? shortDevice(item.device) : undefined;
  const [app, version] = device?.match(/^(\S+)\s+(.+)$/)?.slice(1) ?? [device];
  return (
    <div className="tak-tiles">
      <Tile
        icon={<IconBattery2 size={14} />}
        value={item.battery !== undefined ? `${item.battery} %` : "–"}
        label="Battery"
      />
      <Tile
        icon={<IconGauge size={14} />}
        value={item.speed !== undefined ? `${(item.speed * 3.6).toFixed(0)} km/h` : "–"}
        label="Speed"
      />
      <Tile
        icon={<IconNavigation size={14} />}
        value={item.course !== undefined ? `${Math.round(item.course)}°` : "–"}
        label="Course"
      />
      <Tile icon={<IconDeviceMobile size={14} />} value={app ?? "–"} label={version ?? "Device"} />
    </div>
  );
};

/**
 * Everything known about the item, read only: what the observer wrote and
 * photographed first, then the facts in a grid, then the technical ids folded.
 */
export const ItemFields = ({
  item,
  now,
  coordFormat,
  items,
  onSelectItem,
  onTag,
  missions,
  onOpenEvent,
  geofence,
  track,
  onAddPhoto,
  localPhotos = [],
}: Props) => {
  const units = useUnits();
  const received = useAttachments(item.uid);
  const photos = [
    ...contentLinks(item.remarks),
    ...received.filter((f) => isImage(f.name)).map((f) => f.url),
    ...localPhotos.map(localPhotoUrl),
  ];
  const files = received.filter((f) => !isImage(f.name));
  const status2525 = unitStatusOfItem(item);
  const position = anchorOf(item);
  const coordinate = formatCoord(position, coordFormat);
  const secondary = formatCoord(position, coordFormat === "dd" ? "mgrs" : "dd");
  const errorCat = locationErrorCat(item.event.ce);
  const spi = item.sensor || item.vehicle ? items.find((i) => i.sensorUid === item.uid) : undefined;
  const user = isTakUser(item);

  return (
    <>
      {item.remarks && (
        <section>
          <SectionHeading>Remarks</SectionHeading>
          <div className="tak-remarks">
            <Remarks text={item.remarks} onTag={onTag} />
          </div>
        </section>
      )}
      {photos.length > 0 && (
        <section>
          <Group justify="space-between" wrap="nowrap">
            <SectionHeading>Photos {photos.length}</SectionHeading>
            {localPhotos.length > 0 && (
              <Text fz="xs" c="dimmed">
                {localPhotos.length} only in this browser
              </Text>
            )}
            {onAddPhoto && (
              <Anchor component="button" type="button" fz="xs" onClick={onAddPhoto}>
                Add
              </Anchor>
            )}
          </Group>
          <div className="tak-photos">
            {photos.map((url) => (
              <Anchor key={url} href={url} target="_blank" rel="noreferrer">
                <Image src={url} alt={`Photo of ${labelOf(item)}`} radius="sm" fit="cover" />
              </Anchor>
            ))}
            {onAddPhoto && (
              <UnstyledButton
                className="tak-photo-add"
                onClick={onAddPhoto}
                aria-label="Attach photo"
              >
                <IconPlus size={16} />
              </UnstyledButton>
            )}
          </div>
        </section>
      )}
      {files.length > 0 && (
        <Field label="Files">
          {files.map((file) => (
            <Anchor key={file.url} href={file.url} download={file.name} display="block">
              {file.name}
            </Anchor>
          ))}
        </Field>
      )}
      {user && <UserTiles item={item} />}
      {item.medevac && (
        <CasevacFields
          medevac={item.medevac}
          location={hasPosition(item) ? coordinate : "–"}
          callsign={item.callsign}
        />
      )}
      {item.video && (
        <Field label={item.video.alias ? `Video · ${item.video.alias}` : "Video"}>
          <VideoFeed item={{ ...item, video: item.video }} />
        </Field>
      )}
      {item.vehicle && (
        <>
          <SectionHeading>Aircraft</SectionHeading>
          <Field label="State">
            {[
              item.vehicle.make,
              item.vehicle.flying ? "Flying" : "On the ground",
              item.vehicle.battery !== undefined && `${item.vehicle.battery} % battery`,
              item.vehicle.flightTime !== undefined &&
                `${formatAge(item.vehicle.flightTime * 1000)} flown`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Field>
        </>
      )}

      <div className="tak-facts">
        {hasPosition(item) ? (
          <Field wide label={item.geometry.type === "Point" ? "Position" : "First point"}>
            <CopyButton value={coordinate}>
              {({ copied, copy }) => (
                <UnstyledButton
                  onClick={copy}
                  className="tak-copy"
                  title={copied ? "Copied" : "Copy coordinate"}
                  aria-label={`Copy coordinate ${coordinate}`}
                >
                  <span className="tak-mono">{coordinate}</span>
                  {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                </UnstyledButton>
              )}
            </CopyButton>
            <Text fz="xs" c="dimmed" className="tak-mono">
              {secondary}
            </Text>
          </Field>
        ) : (
          <Field wide label="Position">
            No position fix
          </Field>
        )}
        {errorCat && (
          <Field label="Location error">
            {Math.round(item.event.ce)} m ·{" "}
            <Text span inherit fw={600} c={CAT_COLOR[errorCat]}>
              {errorCat}
            </Text>
          </Field>
        )}
        {item.creator && <Field label="Placed by">{item.creator}</Field>}
        {missions.length > 0 && <Field label="Feeds">{missions.join(", ")}</Field>}
        <Field label={user ? "Last report" : "Updated"}>
          <span title={absoluteTime(item.time)}>{formatAge(now - item.time)} ago</span>
          <Text fz="xs" c="dimmed">
            {staleText(item, now)}
          </Text>
        </Field>
        {track && <div className="tak-facts-control">{track}</div>}
        {status2525 && status2525 !== "present" && (
          <Field label="Status">{UNIT_STATUSES[status2525].label}</Field>
        )}
        {item.hae !== undefined && <Field label="Altitude (HAE)">{Math.round(item.hae)} m</Field>}
        {!user && item.speed !== undefined && item.speed > 0 && (
          <Field label="Speed and course">
            {(item.speed * 3.6).toFixed(0)} km/h
            {item.course !== undefined ? ` · ${Math.round(item.course)}°` : ""}
          </Field>
        )}
        {item.ellipse && (
          <Field label="Size">
            {item.ellipse.major === item.ellipse.minor
              ? `${Math.round(item.ellipse.major)} m radius`
              : `${Math.round(item.ellipse.major)} × ${Math.round(item.ellipse.minor)} m, ${Math.round(item.ellipse.angle)}°`}
          </Field>
        )}
        {item.sensor && (
          <Field wide label={item.vehicle ? "Camera" : "Sensor"}>
            {item.sensor.model ? `${item.sensor.model} · ` : ""}
            {Math.round(item.sensor.azimuth)}° · {Math.round(item.sensor.fov)}° wide ·{" "}
            {formatRange(item.sensor.range, units.distance)}
          </Field>
        )}
        {item.vehicle?.operatorUid && (
          <Field label="Operator">
            <ItemLink uid={item.vehicle.operatorUid} items={items} onSelect={onSelectItem} />
          </Field>
        )}
        {spi && (
          <Field label="Looking at">
            <ItemLink uid={spi.uid} items={items} onSelect={onSelectItem} />
          </Field>
        )}
        {!user && item.battery !== undefined && <Field label="Battery">{item.battery} %</Field>}
        {!user && item.device && <Field label="Device">{shortDevice(item.device)}</Field>}
      </div>
      {geofence}
      <ItemLogEntries uid={item.uid} onOpenEvent={onOpenEvent} />
      <details className="tak-tech">
        <summary>
          <IconChevronRight size={14} className="tak-tech-chevron" />
          Technical details
          <Text span fz="xs" c="dimmed">
            UID{item.sidc ? ", symbol code" : ""}
          </Text>
        </summary>
        <div className="tak-facts">
          <Field wide label="UID">
            <span className="tak-mono" style={{ overflowWrap: "anywhere" }}>
              {item.uid}
            </span>
          </Field>
          <Field label="CoT type">
            <span className="tak-mono">{item.type}</span>
          </Field>
          {item.sidc && (
            <Field label="Symbol code">
              <span className="tak-mono" style={{ overflowWrap: "anywhere" }}>
                {item.sidc}
              </span>
            </Field>
          )}
        </div>
      </details>
    </>
  );
};
