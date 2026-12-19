import {
  Badge,
  Button,
  Group,
  Kbd,
  Menu,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowBackUp,
  IconCheck,
  IconChecks,
  IconChevronDown,
  IconChevronRight,
  IconFence,
  IconFile,
  IconMapPin,
  IconPackage,
  IconPlayerPlay,
  IconTrash,
  IconUsersPlus,
} from "@tabler/icons-react";
import ms from "milsymbol";
import { useEffect, useRef, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { useIsMobile } from "../../viewport.ts";
import type { RecipientGroup } from "../contacts/SendTo.tsx";
import type { CotEvent, Position, TakItem } from "../cot.ts";
import { distance } from "../geo.ts";
import type { Sender } from "../identity.ts";
import { isOnTak } from "../inbox/fileshare.ts";
import { useImported } from "../inbox/import.ts";
import { formatSize, importAndReport } from "../inbox/InboxSection.tsx";
import { anchorOf, count, hasPosition, sidcOf } from "../items.ts";
import type { Mission } from "../missions/missions.ts";
import { PanelActions, PanelFooter, PanelMenu } from "../panel.tsx";
import { contentHashes, takBaseUrl, takPublicUrl } from "../rest.ts";
import { useUnits } from "../settings.ts";
import { type DistanceUnit, formatRange } from "../units.ts";
import {
  chipKey,
  inChip,
  isUnreadNotice,
  type Notice,
  type NoticeChip,
  noticeChips,
  stepNotice,
} from "./notices.ts";
import { isProcessable, nextToProcess } from "./process.ts";
import { ProcessView } from "./ProcessView.tsx";
import { clearHandledNotices, handleNotice, markNoticesRead, useNotices } from "./store.ts";

const CHIP_LABELS = {
  received: "New items",
  package: "Packages",
  invite: "Invitations",
  geofence: "Geofence",
} as const;

const chipLabel = (chip: NoticeChip) =>
  chip.kind === "all" ? "All" : chip.kind === "feed" ? chip.feed : CHIP_LABELS[chip.source];

const SOURCE_ICON = {
  received: IconMapPin,
  feed: IconMapPin,
  package: IconPackage,
  invite: IconUsersPlus,
  geofence: IconFence,
} as const;

/** The item's symbol in its affiliation's frame, or an icon for what has none. */
export const NoticeSymbol = ({ notice, item }: { notice: Notice; item: TakItem | undefined }) => {
  const sidc = item
    ? sidcOf(item)
    : notice.itemType && sidcOf({ type: notice.itemType } as TakItem);
  if (sidc && notice.source !== "geofence")
    return (
      <img
        className="tak-notice-symbol"
        alt=""
        src={new ms.Symbol(sidc, { size: 14 }).toDataURL()}
      />
    );
  const Icon = notice.source === "feed" && notice.hash ? IconFile : SOURCE_ICON[notice.source];
  return (
    <span className="tak-notice-symbol">
      <Icon size={18} stroke={1.5} />
    </span>
  );
};

const KNOWN_TAK = () => [takBaseUrl(), takPublicUrl()];

/** The second line: where it came from, who sent it, how far and what is with it. */
const describe = (
  notice: Notice,
  item: TakItem | undefined,
  by: string | undefined,
  from: Position | undefined,
  distanceUnit: DistanceUnit,
): string => {
  if (notice.source === "package") {
    if (notice.senderUrl && !isOnTak(notice.senderUrl, KNOWN_TAK()))
      return "Offered from the sender's device, not through TAK Server";
    return ["Package", by && `from ${by}`, notice.size && formatSize(notice.size)]
      .filter(Boolean)
      .join(" · ");
  }
  if (notice.source === "invite") return "Feed invitation";
  const at = from && item && hasPosition(item) ? anchorOf(item) : undefined;
  const photos = new Set(contentHashes(item?.remarks)).size;
  return [
    notice.source === "feed" ? notice.feed : notice.source === "geofence" ? "Geofence" : undefined,
    notice.hash && "file",
    by && `by ${by}`,
    at && from && formatRange(distance(from, at), distanceUnit),
    photos > 0 && count(photos, "photo"),
  ]
    .filter(Boolean)
    .join(" · ");
};

type RowProps = {
  notice: Notice;
  item: TakItem | undefined;
  now: number;
  by: string | undefined;
  from: Position | undefined;
  selected: boolean;
  onOpen: () => void;
};

const NoticeRow = ({ notice, item, now, by, from, selected, onOpen }: RowProps) => {
  const unread = isUnreadNotice(notice);
  const handled = notice.handled !== undefined;
  const imported = useImported(notice.hash ?? "");
  const units = useUnits();
  return (
    <Group
      className="tak-row tak-notice-row"
      data-unread={unread || undefined}
      data-faded={handled || undefined}
      data-selected={selected || undefined}
      data-notice={notice.id}
      gap={4}
      wrap="nowrap"
    >
      <UnstyledButton
        className="tak-notice-open"
        onClick={onOpen}
        aria-current={selected || undefined}
      >
        <Group gap="xs" wrap="nowrap">
          <NoticeSymbol notice={notice} item={item} />
          <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
            <Group gap={6} wrap="nowrap">
              <Text
                fz="max(12px, var(--mantine-font-size-sm))"
                fw={unread ? 700 : 500}
                truncate
                style={{ minWidth: 0 }}
              >
                {notice.name}
              </Text>
              {imported && (
                <Badge size="xs" variant="outline" color="gray" tt="none" style={{ flexShrink: 0 }}>
                  Imported
                </Badge>
              )}
            </Group>
            <Text fz="xs" c="dimmed" truncate>
              {describe(notice, item, by, from, units.distance)}
            </Text>
          </Stack>
          <Text fz="xs" c="dimmed" className="tak-mono" style={{ flexShrink: 0 }}>
            {formatAge(now - notice.time)}
          </Text>
        </Group>
      </UnstyledButton>
      <Button
        className="tak-notice-handle"
        size="compact-xs"
        variant="default"
        leftSection={handled ? <IconArrowBackUp size={14} /> : <IconCheck size={14} />}
        aria-label={`${handled ? "Back to queue" : "Handled"}: ${notice.name}`}
        onClick={() => handleNotice(notice.id, !handled)}
      >
        {handled ? "Back" : "Handled"}
      </Button>
    </Group>
  );
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** What processing an observation needs: who and where it can go, and how changes are written. */
export type ProcessProps = {
  contacts: RecipientGroup[];
  missions: Mission[];
  clientUid: string | undefined;
  sender: Sender;
  readOnlyReason: (item: TakItem) => string | undefined;
  sendReason: string | undefined;
  planActive: boolean;
  onSubmit: (event: CotEvent) => void;
};

/**
 * Everything that wants the user's attention, as one review queue: items sent
 * to me, new content in subscribed feeds, received packages, feed invitations
 * and geofence crossings. Newest first; J and K move, H handles, Enter
 * processes an observation (or opens anything else).
 */
export const NotificationsDrawer = ({
  subscribed,
  active,
  callsignOf,
  itemOf,
  from,
  onOpen,
  onShow,
  onOpenPlan,
  process,
}: {
  /** Whether any feed is subscribed here, i.e. whether feed updates can arrive. */
  subscribed: boolean;
  /** Shown and in front, so its keys are live. */
  active: boolean;
  callsignOf: (uid: string) => string | undefined;
  /** The map item as it is now, if it is on the map. */
  itemOf: (uid: string) => TakItem | undefined;
  /** The user's own position, for distances. */
  from: Position | undefined;
  /** Opens what the notice is about: the item's details, or the feed. */
  onOpen: (notice: Notice) => void;
  /** Shows the notice's item on the map without opening it. */
  onShow: (notice: Notice) => void;
  onOpenPlan: (id: string) => void;
  process: ProcessProps;
}) => {
  const notices = useNotices();
  const now = useNow(30_000);
  const isMobile = useIsMobile();
  const units = useUnits();
  const [showHandled, setShowHandled] = useState(false);
  const [chipId, setChipId] = useState("all");
  const [cursor, setCursor] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const chips = noticeChips(notices);
  const chip = chips.find((c) => chipKey(c.chip) === chipId)?.chip ?? { kind: "all" };
  const shown = notices.filter((n) => inChip(chip, n));
  const queue = shown.filter((n) => n.handled === undefined);
  const handled = shown.filter((n) => n.handled !== undefined);
  const rows = showHandled ? [...queue, ...handled] : queue;
  const [processingId, setProcessingId] = useState<string>();
  const itemFor = (n: Notice) => (n.uid ? itemOf(n.uid) : undefined);
  const processable = (n: Notice) => isProcessable(n, itemFor(n));
  const processing = queue.find((n) => n.id === processingId);
  const processingItem = processing && itemFor(processing);
  const atCursor = queue.find((n) => n.id === cursor);
  const toProcess =
    atCursor && processable(atCursor) ? atCursor : nextToProcess(queue, undefined, processable);
  const byOf = (n: Notice) => n.by ?? (n.creatorUid && (callsignOf(n.creatorUid) ?? n.creatorUid));

  const open = (notice: Notice) => {
    setCursor(notice.id);
    markNoticesRead((n) => n.id === notice.id);
    if (notice.source !== "package") return onOpen(notice);
    const pkg = { hash: notice.hash ?? "", name: notice.name, size: notice.size ?? 0 };
    if (notice.hash && !(notice.senderUrl && !isOnTak(notice.senderUrl, KNOWN_TAK())))
      void importAndReport(pkg, onOpenPlan);
  };

  const moveTo = (notice: Notice | undefined) => {
    if (!notice) return;
    setCursor(notice.id);
    markNoticesRead((n) => n.id === notice.id);
    onShow(notice);
    list.current
      ?.querySelector(`[data-notice="${CSS.escape(notice.id)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };

  const startProcessing = (notice: Notice | undefined) => {
    if (!notice) return setProcessingId(undefined);
    setProcessingId(notice.id);
    setCursor(notice.id);
    markNoticesRead((n) => n.id === notice.id);
    onShow(notice);
  };

  useEffect(() => {
    if (!active || processing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
      const current = rows.find((n) => n.id === cursor);
      const key = e.key.toLowerCase();
      if (key === "j" || key === "k") moveTo(stepNotice(rows, cursor, key === "j" ? 1 : -1));
      else if (key === "h" && current) {
        handleNotice(current.id, current.handled === undefined);
        if (current.handled === undefined)
          setCursor(stepNotice(queue, current.id, 1)?.id ?? current.id);
      } else if (
        e.key === "Enter" &&
        current &&
        !(e.target instanceof Element && e.target.closest(".tak-notice-row"))
      ) {
        if (processable(current)) startProcessing(current);
        else open(current);
      } else if (e.key === "Enter" && !current && toProcess) startProcessing(toProcess);
      else return;
      // Before the map page's own keys: H is Replay there.
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  });

  const row = (notice: Notice) => {
    const item = notice.uid ? itemOf(notice.uid) : undefined;
    return (
      <NoticeRow
        key={notice.id}
        notice={notice}
        item={item}
        now={now}
        by={byOf(notice)}
        from={from}
        selected={notice.id === cursor}
        onOpen={() => open(notice)}
      />
    );
  };

  if (processing && isProcessable(processing, processingItem)) {
    const next = nextToProcess(queue, processing.id, processable);
    const at = hasPosition(processingItem) ? anchorOf(processingItem) : undefined;
    return (
      <ProcessView
        key={processing.id}
        item={processingItem}
        active={active}
        place={{ at: queue.indexOf(processing) + 1, of: queue.length }}
        by={byOf(processing)}
        distance={at && from ? formatRange(distance(from, at), units.distance) : undefined}
        now={now}
        contacts={process.contacts}
        missions={process.missions}
        clientUid={process.clientUid}
        sender={process.sender}
        readOnlyReason={process.readOnlyReason(processingItem)}
        sendReason={process.sendReason}
        planActive={process.planActive}
        hasNext={!!next}
        onSubmit={process.onSubmit}
        onBack={() => setProcessingId(undefined)}
        onHandled={() => {
          handleNotice(processing.id, true);
          startProcessing(next);
        }}
        onSkip={() => startProcessing(next)}
      />
    );
  }

  return (
    <>
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconChecks size={14} />}
            disabled={!notices.some(isUnreadNotice)}
            onClick={() => markNoticesRead(() => true)}
          >
            Mark all read
          </Menu.Item>
          <Menu.Item
            leftSection={<IconTrash size={14} />}
            disabled={!notices.some((n) => n.handled !== undefined)}
            onClick={clearHandledNotices}
          >
            Clear handled
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      {notices.length > 0 && (
        <PanelFooter>
          <Group gap="sm" wrap="nowrap">
            <Button
              size="xs"
              leftSection={<IconPlayerPlay size={14} />}
              rightSection={!isMobile && <Kbd size="xs">Enter</Kbd>}
              disabled={!toProcess}
              title={toProcess ? undefined : "Nothing in the queue to process"}
              onClick={() => startProcessing(toProcess)}
            >
              Process
            </Button>
            {!isMobile && (
              <Text fz="xs" c="dimmed" className="tak-notice-keys">
                <kbd>J</kbd> <kbd>K</kbd> move · <kbd>H</kbd> handled
              </Text>
            )}
          </Group>
        </PanelFooter>
      )}
      {notices.length === 0 ? (
        <Placeholder
          title="No updates"
          detail={
            subscribed
              ? "New map items, feed changes and packages sent to you show up here."
              : "New map items and packages sent to you show up here. Show a feed on the map in Data Sync to get its updates too."
          }
        />
      ) : (
        <ScrollArea style={{ flex: 1 }} viewportRef={list}>
          <Group gap={6} px={4} pb={6} role="group" aria-label="Show updates from">
            {chips.map(({ chip: c, count: n }) => {
              const key = chipKey(c);
              return (
                <Button
                  key={key}
                  size="compact-xs"
                  radius="xl"
                  variant={key === chipKey(chip) ? "light" : "default"}
                  aria-pressed={key === chipKey(chip)}
                  onClick={() => setChipId(key)}
                  rightSection={
                    <Text span fz="xs" c="dimmed">
                      {n}
                    </Text>
                  }
                >
                  {chipLabel(c)}
                </Button>
              );
            })}
          </Group>
          <Stack gap={2} className="tak-notice-headings">
            {queue.length > 0 ? (
              <SectionHeading>To handle {queue.length}</SectionHeading>
            ) : (
              <Text fz="sm" c="dimmed" ta="center" p="sm">
                All handled.
              </Text>
            )}
            {queue.map(row)}
            {handled.length > 0 && (
              <Button
                size="xs"
                fz="max(12px, var(--mantine-font-size-xs))"
                variant="subtle"
                color="gray"
                justify="start"
                leftSection={
                  showHandled ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />
                }
                onClick={() => setShowHandled((open) => !open)}
              >
                Handled {handled.length}
              </Button>
            )}
            {showHandled && handled.map(row)}
          </Stack>
        </ScrollArea>
      )}
    </>
  );
};
