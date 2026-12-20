import {
  ActionIcon,
  Anchor,
  Badge,
  Box,
  Button,
  FileButton,
  Group,
  Loader,
  Menu,
  PasswordInput,
  ScrollArea,
  Stack,
  Tabs,
  TagsInput,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowLeft,
  IconDownload,
  IconFile,
  IconFolders,
  IconLogout,
  IconMapPin,
  IconPhoto,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge, formatDate } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { download } from "../download.ts";
import { labelOf } from "../items.ts";
import { deletable } from "../items/item-actions.ts";
import { ItemRow } from "../items/ItemRow.tsx";
import type { Notice } from "../notifications/notices.ts";
import { NoticeSymbol } from "../notifications/NotificationsDrawer.tsx";
import { markNoticesRead, useNotices } from "../notifications/store.ts";
import { PanelActions, PanelMenu, ToggleRow } from "../panel.tsx";
import { CopyMission } from "./CopyMission.tsx";
import { FEED_NOTIFY_KEY, notifiesByDefault, splitFiles, unreadIn } from "./dashboard.ts";
import { MissionFamily } from "./MissionFamily.tsx";
import { MissionLayers } from "./MissionLayers.tsx";
import { MissionLog, NewLogEntry } from "./MissionLog.tsx";
import { MissionMembers } from "./MissionMembers.tsx";
import {
  fetchMissionExport,
  fileUrl,
  type Mission,
  type MissionExport,
  type MissionFile,
  type MissionRole,
} from "./missions.ts";
import type { MissionsDrawerProps } from "./MissionsDrawer.tsx";
import { RemoveButton, Section, useWrite } from "./shared.tsx";
import {
  addFile,
  addLogEntry,
  canDelete,
  canWriteAs,
  deleteMission,
  loadSubscription,
  removeFile,
  removeItem,
  setKeywords,
  subscribe,
  unsubscribe,
  useSubscriptions,
} from "./writes.ts";

const formatSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1_048_576
      ? `${Math.round(bytes / 1024)} kB`
      : `${(bytes / 1_048_576).toFixed(1)} MB`;

type Tab = "items" | "photos" | "files" | "log" | "members";

const TABS: { id: Tab; label: string }[] = [
  { id: "items", label: "Items" },
  { id: "photos", label: "Photos" },
  { id: "files", label: "Files" },
  { id: "log", label: "Log" },
  { id: "members", label: "Members" },
];

const standing = (subscribed: boolean, role: MissionRole | undefined) =>
  !subscribed
    ? "Not subscribed"
    : role === "MISSION_OWNER"
      ? "You own it"
      : role === "MISSION_READONLY_SUBSCRIBER"
        ? "Read-only for you"
        : "You can add";

/** One of ATAK's dashboard tiles: how many, and how many of those are new. */
const Tile = ({
  icon,
  count,
  label,
  unread,
  onClick,
}: {
  icon: ReactNode;
  count: number;
  label: string;
  unread: number;
  onClick: () => void;
}) => (
  <UnstyledButton
    className="tak-feed-tile"
    onClick={onClick}
    aria-label={`${count} ${label}${unread ? `, ${unread} new` : ""}`}
  >
    {icon}
    <Text fw={700} fz="lg" lh={1.2}>
      {count}
    </Text>
    <Text fz="xs" c="dimmed">
      {label}
    </Text>
    {unread > 0 && <span className="tak-feed-unread tak-feed-tile-unread">{unread}</span>}
  </UnstyledButton>
);

const changeLine = (notice: Notice, by: string | undefined, photo: boolean) =>
  `${notice.hash ? (photo ? "photo added" : "file added") : "added"}${by ? ` by ${by}` : ""}`;

const UploadButton = ({
  label,
  accept,
  disabled,
  onFile,
}: {
  label: string;
  accept?: string;
  disabled: boolean;
  onFile: (file: File) => void;
}) => (
  <FileButton accept={accept} onChange={(file) => file && onFile(file)}>
    {(fileProps) => (
      <Button
        {...fileProps}
        size="xs"
        variant="default"
        leftSection={<IconUpload size={14} />}
        disabled={disabled}
      >
        {label}
      </Button>
    )}
  </FileButton>
);

export const MissionDetail = ({
  mission,
  ...props
}: MissionsDrawerProps & { mission: Mission }) => {
  const now = useNow(10_000);
  const [tab, setTab] = useState<Tab>("items");
  const changed = unreadIn(useNotices(), mission.name);
  const unread = new Set(changed.flatMap((n) => n.uid ?? n.hash ?? []));
  const markRead = (key?: string) =>
    markNoticesRead(
      (n) => n.feed === mission.name && (key === undefined || n.uid === key || n.hash === key),
    );
  const { busy, run } = useWrite();
  const [logKey, setLogKey] = useState(0);
  const [password, setPasswordText] = useState("");
  const [keywordDraft, setKeywordDraft] = useState<string[]>();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [notifyChoices, setNotifyChoices] = useStoredSetting<Record<string, boolean>>({
    key: FEED_NOTIFY_KEY,
    defaultValue: {},
  });
  const notify = notifyChoices[mission.name] ?? notifiesByDefault(mission.name);
  const { clientUid } = props;
  const subscription = useSubscriptions().get(mission.name);
  const subscribed = !!subscription;
  const role = subscription?.role;
  const owner = role === "MISSION_OWNER";
  const writable = !!clientUid && subscribed && canWriteAs(role);
  const canWrite = writable && !busy;
  useEffect(() => {
    if (clientUid)
      void loadSubscription(mission.name, clientUid, { fresh: true }).catch(() => undefined);
  }, [mission.name, clientUid]);
  const contents = props.state.contents.get(mission.name);
  const items = contents?.kind === "loaded" ? contents.items : [];
  const itemOf = (uid: string | undefined) => items.find((i) => i.uid === uid);
  const { photos, others } = splitFiles(mission.files);
  const photoHashes = new Set(photos.map((f) => f.hash));
  const unreadOf = (files: MissionFile[]) => files.filter((f) => unread.has(f.hash)).length;
  const creator =
    mission.creatorUid && (props.callsignOf(mission.creatorUid) ?? mission.creatorUid);
  const exportAs = (kind: MissionExport, fileName: string) =>
    void run("Couldn't export the feed", async () =>
      download(await fetchMissionExport(mission.name, kind), fileName),
    );
  const upload = (file: File) =>
    clientUid && void run("File not added", () => addFile(mission.name, file, clientUid));
  const removeFileButton = (file: MissionFile) =>
    writable && (
      <RemoveButton
        label={`Remove ${file.name} from the feed`}
        disabled={!canWrite}
        onClick={() =>
          void run("File not removed", () => removeFile(mission.name, file.hash, clientUid))
        }
      />
    );
  const openChange = (notice: Notice) => {
    markRead(notice.uid ?? notice.hash);
    const item = itemOf(notice.uid);
    if (item) props.onPick(item);
    else if (notice.hash) setTab(photoHashes.has(notice.hash) ? "photos" : "files");
  };

  const contentsState = (
    <>
      {contents?.kind === "no-access" && (
        <Box py="md">
          <Placeholder
            title="TAK didn't let you read this feed"
            detail={
              mission.passwordProtected || mission.inviteOnly
                ? "Password or invitation needed."
                : "Your TAK user has no access to it."
            }
          />
        </Box>
      )}
      {contents?.kind === "failed" && (
        <Box py="md">
          <Placeholder
            title="Couldn't load the items"
            detail="They are fetched again automatically."
          />
        </Box>
      )}
      {(contents === undefined || contents.kind === "loading") && <Loader size="xs" m="xs" />}
    </>
  );

  const itemsTab = (
    <Stack gap="sm">
      <div className="tak-feed-tiles">
        <Tile
          icon={<IconMapPin size={16} />}
          count={mission.itemUids.length}
          label="Map items"
          unread={changed.filter((n) => n.uid).length}
          onClick={() => document.getElementById(`feed-all-${mission.name}`)?.scrollIntoView()}
        />
        <Tile
          icon={<IconPhoto size={16} />}
          count={photos.length}
          label="Photos"
          unread={unreadOf(photos)}
          onClick={() => setTab("photos")}
        />
        <Tile
          icon={<IconFile size={16} />}
          count={others.length}
          label="Files"
          unread={unreadOf(others)}
          onClick={() => setTab("files")}
        />
      </div>
      {changed.length > 0 && (
        <section aria-label="Changed since you looked">
          <Group justify="space-between" wrap="nowrap" className="tak-feed-heading">
            <Text fz="xs" fw={700} c="dimmed" tt="uppercase">
              Changed since you looked {changed.length}
            </Text>
            <Button size="compact-xs" variant="subtle" onClick={() => markRead()}>
              Mark all read
            </Button>
          </Group>
          {changed.map((notice) => (
            <UnstyledButton
              key={notice.id}
              className="tak-row tak-feed-change"
              onClick={() => openChange(notice)}
            >
              <Group gap={8} wrap="nowrap">
                <NoticeSymbol notice={notice} item={itemOf(notice.uid)} />
                <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                  <Text fz="sm" fw={600} c="danger.4" truncate>
                    {notice.name}
                  </Text>
                  <Text fz="xs" c="dimmed" truncate>
                    {changeLine(
                      notice,
                      notice.by ?? (notice.creatorUid && props.callsignOf(notice.creatorUid)),
                      !!notice.hash && photoHashes.has(notice.hash),
                    )}
                  </Text>
                </Stack>
                <Text fz="xs" c="dimmed" style={{ flexShrink: 0 }}>
                  {formatAge(now - notice.time)}
                </Text>
              </Group>
            </UnstyledButton>
          ))}
        </section>
      )}
      <section id={`feed-all-${mission.name}`} aria-label="Everything in the feed">
        <Text fz="xs" fw={700} c="dimmed" tt="uppercase" className="tak-feed-heading">
          Everything {contents?.kind === "loaded" ? items.length : mission.itemUids.length}
        </Text>
        {contentsState}
        {contents?.kind === "loaded" && items.length < mission.itemUids.length && (
          <Text fz="xs" c="dimmed" px="xs">
            {mission.itemUids.length - items.length} more entries aren't map items (e.g. chat
            messages).
          </Text>
        )}
        {items.map((item) => (
          <Group key={item.uid} gap={4} wrap="nowrap">
            <div style={{ flex: 1, minWidth: 0 }}>
              <ItemRow
                item={item}
                now={now}
                selected={item.uid === props.selectedUid}
                unread={unread.has(item.uid)}
                onPick={() => {
                  markRead(item.uid);
                  props.onPick(item);
                }}
              />
            </div>
            {writable && deletable(item) && (
              <RemoveButton
                label={`Remove ${labelOf(item)} from the feed`}
                disabled={!canWrite}
                onClick={() =>
                  void run("Item not removed", () => removeItem(mission.name, item, clientUid))
                }
              />
            )}
          </Group>
        ))}
        {contents?.kind === "loaded" && items.length === 0 && writable && (
          <Text fz="xs" c="dimmed" p="xs">
            Add items from their details on the map.
          </Text>
        )}
      </section>
      <Stack gap={0}>
        <ToggleRow
          label="Notify me about changes"
          hint="Changes always reach Updates; this also tells you as they arrive"
          checked={notify}
          onChange={() => setNotifyChoices((all) => ({ ...all, [mission.name]: !notify }))}
        />
        <ToggleRow
          label="Show on the map"
          checked={props.shown.has(mission.name)}
          onChange={() => props.onToggleShown(mission.name)}
        />
        <ToggleRow
          label="Show only this feed on the map"
          hint="Hides every item that isn't in this feed"
          checked={props.onlyFeed === mission.name}
          onChange={() => props.onOnlyFeed(props.onlyFeed === mission.name ? null : mission.name)}
        />
      </Stack>
      <Section title="About">
        <Stack gap="xs" px="xs">
          {mission.description && (
            <Text fz="sm" style={{ whiteSpace: "pre-wrap" }}>
              {mission.description}
            </Text>
          )}
          <Text fz="xs" c="dimmed">
            Created {formatDate(mission.createTime)}
            {creator ? ` by ${creator}` : ""}
            {mission.inviteOnly ? " · invite-only" : ""}
            {mission.passwordProtected ? " · password-protected" : ""}
          </Text>
          {writable ? (
            <TagsInput
              size="xs"
              aria-label="Hashtags"
              placeholder="Add hashtag"
              value={keywordDraft ?? mission.keywords}
              disabled={busy}
              onChange={(keywords) => {
                setKeywordDraft(keywords);
                void run("Hashtags not saved", () =>
                  setKeywords(mission.name, keywords, clientUid),
                ).then(() => setKeywordDraft(undefined));
              }}
            />
          ) : (
            mission.keywords.length > 0 && (
              <Group gap={4}>
                {mission.keywords.map((k) => (
                  <Badge key={k} size="xs" variant="outline" color="gray">
                    {k}
                  </Badge>
                ))}
              </Group>
            )
          )}
          <MissionFamily
            mission={mission}
            missions={props.state.missions ?? []}
            onOpen={props.onOpen}
            clientUid={clientUid}
            owner={owner}
          />
        </Stack>
      </Section>
      <MissionLayers mission={mission} />
    </Stack>
  );

  const photosTab = (
    <Stack gap="xs">
      {photos.length === 0 ? (
        <Box py="md">
          <Placeholder title="No photos" detail="Photos added to the feed show here." />
        </Box>
      ) : (
        <div className="tak-feed-photos">
          {photos.map((file) => (
            <figure
              key={file.uid}
              className="tak-feed-photo"
              data-unread={unread.has(file.hash) || undefined}
            >
              <a
                href={fileUrl(file)}
                target="_blank"
                rel="noreferrer"
                onClick={() => markRead(file.hash)}
              >
                <img src={fileUrl(file)} alt={file.name} loading="lazy" />
              </a>
              <Group gap={2} wrap="nowrap">
                <Text component="figcaption" fz="xs" truncate style={{ flex: 1, minWidth: 0 }}>
                  {file.name}
                </Text>
                {removeFileButton(file)}
              </Group>
            </figure>
          ))}
        </div>
      )}
      {writable && (
        <UploadButton label="Add photo" accept="image/*" disabled={!canWrite} onFile={upload} />
      )}
    </Stack>
  );

  const filesTab = (
    <Stack gap="xs">
      {others.length === 0 && (
        <Box py="md">
          <Placeholder title="No files" detail="Files added to the feed show here." />
        </Box>
      )}
      {others.map((file) => (
        <Group
          key={file.uid}
          gap={4}
          wrap="nowrap"
          className="tak-row"
          data-unread={unread.has(file.hash) || undefined}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <Anchor
              fz="sm"
              fw={unread.has(file.hash) ? 700 : undefined}
              onClick={() => markRead(file.hash)}
              href={fileUrl(file)}
              download={file.name}
              style={{ overflowWrap: "anywhere" }}
            >
              {file.name}
            </Anchor>
            <Text fz="xs" c="dimmed">
              {formatSize(file.size)} · {formatAge(now - file.time)} ago
              {file.submitter ? ` · ${file.submitter}` : ""}
            </Text>
          </div>
          {removeFileButton(file)}
        </Group>
      ))}
      {writable && <UploadButton label="Upload file" disabled={!canWrite} onFile={upload} />}
    </Stack>
  );

  const logTab = (
    <>
      {writable && (
        <NewLogEntry
          disabled={!canWrite}
          onAdd={async (text) => {
            const ok = await run("Log entry not added", () =>
              addLogEntry(mission.name, text, clientUid),
            );
            if (ok) setLogKey((k) => k + 1);
            return ok;
          }}
        />
      )}
      <MissionLog key={logKey} name={mission.name} callsignOf={props.callsignOf} />
    </>
  );

  const membersTab = clientUid ? (
    <MissionMembers
      mission={mission}
      clientUid={clientUid}
      owner={owner}
      callsignOf={props.callsignOf}
    />
  ) : (
    <Text fz="xs" c="dimmed" p="xs">
      No callsign: open BattleLog from the deploy app to see the members.
    </Text>
  );

  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconDownload size={14} />}
            disabled={busy}
            onClick={() => exportAs("kml", `${mission.name}.kml`)}
          >
            Download KML
          </Menu.Item>
          <Menu.Item
            leftSection={<IconDownload size={14} />}
            disabled={busy}
            onClick={() => exportAs("archive", `${mission.name}.zip`)}
          >
            Download archive
          </Menu.Item>
          {clientUid && subscribed && (
            <Menu.Item
              leftSection={<IconLogout size={14} />}
              disabled={busy}
              onClick={() =>
                void run("Couldn't unsubscribe", () => unsubscribe(mission.name, clientUid))
              }
            >
              Unsubscribe
            </Menu.Item>
          )}
          {canDelete(mission, clientUid, role) && (
            <Menu.Item
              color="danger"
              leftSection={<IconTrash size={14} />}
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete feed
            </Menu.Item>
          )}
        </PanelMenu>
      </PanelActions>
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <ActionIcon
          variant="subtle"
          color="gray"
          onClick={() => props.onOpen(undefined)}
          aria-label="Back to feeds"
        >
          <IconArrowLeft size={16} />
        </ActionIcon>
        <span className="tak-feed-icon" data-size="lg" aria-hidden>
          <IconFolders size={20} />
        </span>
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Text fz={10} fw={700} c="dimmed" tt="uppercase" lts={0.5}>
            Feed · {standing(subscribed, role)}
          </Text>
          <Text component="h3" fw={700} fz="lg" lh={1.2} m={0} truncate>
            {mission.name}
          </Text>
          <Text fz="xs" c="dimmed" truncate>
            {creator ? `by ${creator} · ` : ""}changed {formatAge(now - mission.changedAt)} ago
          </Text>
        </Stack>
      </Group>
      {!clientUid ? (
        <Text fz="xs" c="dimmed">
          No callsign: open BattleLog from the deploy app to change feeds.
        </Text>
      ) : !subscribed ? (
        <Stack gap={4}>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            {mission.passwordProtected && (
              <PasswordInput
                size="xs"
                style={{ flex: 1, minWidth: 120 }}
                placeholder="Feed password"
                aria-label="Feed password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPasswordText(e.currentTarget.value)}
              />
            )}
            <Button
              size="xs"
              disabled={busy}
              onClick={() =>
                void run("Couldn't subscribe", () =>
                  subscribe(mission.name, clientUid, password || undefined, mission),
                ).then((ok) => ok && setPasswordText(""))
              }
            >
              Subscribe
            </Button>
          </Group>
          <Text fz="xs" c="dimmed">
            Subscribe to follow its changes and to add to it.
          </Text>
        </Stack>
      ) : (
        <Group gap="xs">
          <CopyMission
            mission={mission}
            clientUid={clientUid}
            disabled={busy}
            onCopied={props.onOpen}
          />
          {!writable && (
            <Text fz="xs" c="dimmed">
              An owner can let you change the feed.
            </Text>
          )}
        </Group>
      )}
      <Tabs value={tab} onChange={(t) => t && setTab(t as Tab)}>
        <Tabs.List className="tak-feed-tabs">
          {TABS.map((t) => (
            <Tabs.Tab key={t.id} value={t.id}>
              {t.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>
      <ScrollArea style={{ flex: 1, minHeight: 0 }} offsetScrollbars="present">
        {tab === "items"
          ? itemsTab
          : tab === "photos"
            ? photosTab
            : tab === "files"
              ? filesTab
              : tab === "log"
                ? logTab
                : membersTab}
      </ScrollArea>
      <ConfirmDialog
        opened={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        title={`Delete ${mission.name}?`}
        confirmLabel="Delete"
        onConfirm={() =>
          clientUid &&
          void run("Feed not deleted", () => deleteMission(mission, clientUid)).then(
            (ok) => ok && props.onOpen(undefined),
          )
        }
      >
        The feed is removed from TAK for every user, with its list of items, files and log. The map
        items themselves stay.
      </ConfirmDialog>
    </Stack>
  );
};
