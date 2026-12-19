import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconEye, IconEyeOff, IconFolders, IconLock, IconSearch } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { TakItem } from "../cot.ts";
import { count } from "../items.ts";
import { useNotices } from "../notifications/store.ts";
import { PanelActions, PanelFooter, PanelMenu, ViewOption } from "../panel.tsx";
import { feedSections, unreadByFeed } from "./dashboard.ts";
import { missionTree, useMissionParents } from "./hierarchy.ts";
import { MissionDetail } from "./MissionDetail.tsx";
import { type Mission, ROLE_LABELS } from "./missions.ts";
import { NewMission } from "./NewMission.tsx";
import { Section, useWrite } from "./shared.tsx";
import { type MissionsState, refreshMissions } from "./store.ts";
import { loadSubscription, subscribe, type Subscription, useSubscriptions } from "./writes.ts";

export type MissionsDrawerProps = {
  state: MissionsState;
  shown: ReadonlySet<string>;
  onToggleShown: (name: string) => void;
  open: string | undefined;
  onOpen: (name: string | undefined) => void;
  selectedUid: string | undefined;
  onPick: (item: TakItem) => void;
  /** Callsign for a TAK client uid, when that user is on the picture. */
  callsignOf: (uid: string) => string | undefined;
  /** Who this browser writes to TAK as; undefined without a callsign. */
  clientUid: string | undefined;
  /** The one feed the map draws, when set. */
  onlyFeed: string | null;
  onOnlyFeed: (name: string | null) => void;
};

const ShowToggle = ({
  mission,
  shown,
  onToggle,
}: {
  mission: Mission;
  shown: boolean;
  onToggle: () => void;
}) => (
  <Tooltip label={shown ? "Shown on the map" : "Not on the map"} withArrow>
    <ActionIcon
      variant="subtle"
      color="gray"
      size="sm"
      aria-pressed={shown}
      aria-label={`Show ${mission.name} on the map`}
      onClick={onToggle}
    >
      {shown ? <IconEye size={16} /> : <IconEyeOff size={16} />}
    </ActionIcon>
  </Tooltip>
);

/** Why an available feed can't simply be joined, or what it holds. */
const availableLine = (mission: Mission, now: number) =>
  mission.inviteOnly
    ? "Invite only"
    : mission.passwordProtected
      ? "Password needed"
      : `${count(mission.itemUids.length, "item")} · ${formatAge(now - mission.changedAt)} ago`;

/** One feed in ATAK's Data Sync list: its state at a glance, the eye or Subscribe on the right. */
const FeedRow = ({
  mission,
  depth,
  now,
  unread,
  subscription,
  busy,
  onSubscribe,
  ...props
}: MissionsDrawerProps & {
  mission: Mission;
  depth: number;
  now: number;
  unread: number;
  subscription: Subscription | null | undefined;
  busy: boolean;
  onSubscribe: () => void;
}) => {
  const subscribed = !!subscription;
  return (
    <Group
      gap={6}
      wrap="nowrap"
      className="tak-row tak-feed-row"
      data-depth={depth || undefined}
      data-available={subscribed ? undefined : true}
      data-selected={props.onlyFeed === mission.name || undefined}
      style={depth ? { marginLeft: (depth - 1) * 14 + 6 } : undefined}
    >
      <UnstyledButton
        style={{ flex: 1, minWidth: 0 }}
        onClick={() => props.onOpen(mission.name)}
        aria-label={`Open ${mission.name}`}
      >
        <Group gap={8} wrap="nowrap">
          <span className="tak-feed-icon" aria-hidden>
            <IconFolders size={16} />
          </span>
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Group gap={4} wrap="nowrap">
              {(mission.passwordProtected || mission.inviteOnly) && (
                <IconLock
                  size={12}
                  aria-label={mission.inviteOnly ? "Invite-only" : "Password-protected"}
                />
              )}
              <Text fz="sm" fw={600} truncate>
                {mission.name}
              </Text>
            </Group>
            <Text fz="xs" c="dimmed" truncate>
              {subscribed
                ? `${count(mission.itemUids.length, "item")} · ${formatAge(now - mission.changedAt)} ago`
                : availableLine(mission, now)}
            </Text>
          </Stack>
        </Group>
      </UnstyledButton>
      {unread > 0 && (
        <span className="tak-feed-unread" title={`${unread} unread`}>
          {unread}
        </span>
      )}
      {subscription?.role && (
        <Badge size="sm" variant="outline" color="gray" className="tak-feed-role">
          {ROLE_LABELS[subscription.role]}
        </Badge>
      )}
      {subscribed ? (
        <ShowToggle
          mission={mission}
          shown={props.shown.has(mission.name)}
          onToggle={() => props.onToggleShown(mission.name)}
        />
      ) : (
        props.clientUid &&
        !mission.inviteOnly && (
          <Button
            size="xs"
            variant="default"
            disabled={busy}
            onClick={() =>
              // A password is typed in the feed's own page.
              mission.passwordProtected ? props.onOpen(mission.name) : onSubscribe()
            }
          >
            Subscribe
          </Button>
        )
      )}
    </Group>
  );
};

type ListView = "list" | "tree";

const isEmpty = (mission: Mission) => mission.itemUids.length === 0 && mission.files.length === 0;

/** Drops empty feeds, keeping an empty parent whose subtree holds something. */
const withoutEmpty = (rows: { mission: Mission; depth: number }[]) => {
  const keep = rows.map(({ mission }) => !isEmpty(mission));
  rows.forEach(({ depth }, i) => {
    if (!keep[i] || depth === 0) return;
    let need = depth;
    for (let j = i - 1; j >= 0 && need > 0; j--) {
      const row = rows[j] as { depth: number };
      if (row.depth < need) {
        keep[j] = true;
        need = row.depth;
      }
    }
  });
  return rows.filter((_, i) => keep[i]);
};

const MissionList = ({
  view,
  hideEmpty,
  search,
  ...props
}: MissionsDrawerProps & { view: ListView; hideEmpty: boolean; search: string }) => {
  const now = useNow(10_000);
  const { missions, listFailed } = props.state;
  const parents = useMissionParents(missions?.map((m) => m.name) ?? [], view === "tree");
  const subscriptions = useSubscriptions();
  const unread = unreadByFeed(useNotices());
  const { busy, run } = useWrite();
  const { clientUid } = props;
  const names = missions?.map((m) => m.name).join("\n") ?? "";
  useEffect(() => {
    if (!clientUid) return;
    for (const name of names.split("\n"))
      if (name) void loadSubscription(name, clientUid).catch(() => undefined);
  }, [names, clientUid]);
  if (missions === null)
    return listFailed ? (
      <Box py="md">
        <Placeholder
          title="Couldn't load Data Sync feeds from TAK"
          detail="The list is fetched again automatically."
        />
      </Box>
    ) : (
      <Loader size="xs" m="xs" />
    );
  if (missions.length === 0)
    return (
      <Box py="md">
        <Placeholder
          title="No Data Sync feeds yet"
          detail="This TAK server has none; New feed creates one."
        />
      </Box>
    );
  const row = ({ mission, depth }: { mission: Mission; depth: number }) => (
    <FeedRow
      key={mission.name}
      {...props}
      mission={mission}
      depth={depth}
      now={now}
      unread={unread.get(mission.name) ?? 0}
      subscription={subscriptions.get(mission.name)}
      busy={busy}
      onSubscribe={() =>
        clientUid &&
        void run(`Couldn't subscribe to ${mission.name}`, async () => {
          await subscribe(mission.name, clientUid, undefined, mission);
          await refreshMissions([mission.name]);
        })
      }
    />
  );
  const flat = (list: Mission[]) => {
    const rows = list.map((mission) => ({ mission, depth: 0 }));
    return hideEmpty ? withoutEmpty(rows) : rows;
  };
  if (view === "tree") {
    const tree = missionTree(missions, parents);
    return (
      <ScrollArea style={{ flex: 1, minHeight: 0 }} offsetScrollbars="present">
        {(hideEmpty ? withoutEmpty(tree) : tree).map(row)}
      </ScrollArea>
    );
  }
  const { subscribed, available } = feedSections(missions, subscriptions, search);
  return (
    <ScrollArea style={{ flex: 1, minHeight: 0 }} offsetScrollbars="present">
      {subscribed.length + available.length === 0 && (
        <Box py="md">
          <Placeholder
            title="No feeds match"
            detail="Search looks in names, descriptions and hashtags."
          />
        </Box>
      )}
      {subscribed.length > 0 && (
        <Section title={`Subscribed ${subscribed.length}`}>{flat(subscribed).map(row)}</Section>
      )}
      {available.length > 0 && (
        <Section title={`Available ${available.length}`}>{flat(available).map(row)}</Section>
      )}
    </ScrollArea>
  );
};

/** Invitations this client hasn't taken up yet, each joined with one click. */
const MyInvitations = ({
  state,
  clientUid,
  onOpen,
}: {
  state: MissionsState;
  clientUid: string;
  onOpen: (name: string) => void;
}) => {
  const subscriptions = useSubscriptions();
  const { busy, run } = useWrite();
  const key = state.invitations.join("\n");
  useEffect(() => {
    for (const name of key.split("\n")) {
      if (name) void loadSubscription(name, clientUid).catch(() => undefined);
    }
  }, [key, clientUid]);
  const pending = state.invitations.filter((name) => !subscriptions.get(name));
  if (pending.length === 0) return null;
  const join = async (name: string) => {
    const mission = state.missions?.find((m) => m.name === name);
    await subscribe(name, clientUid, undefined, mission);
    await refreshMissions([name]);
  };
  return (
    <Section title="Invitations for me">
      {pending.map((name) => (
        <Group key={name} gap="xs" wrap="nowrap" className="tak-row">
          <Text fz="sm" fw={500} truncate style={{ flex: 1, minWidth: 0 }}>
            {name}
          </Text>
          <Button
            size="xs"
            variant="default"
            disabled={busy}
            onClick={() =>
              void run(`Couldn't join ${name}`, () => join(name)).then((ok) => ok && onOpen(name))
            }
          >
            Join
          </Button>
        </Group>
      ))}
    </Section>
  );
};

/** TAK missions (Data Sync): what each holds, which ones the map shows, and changes to them. */
export const MissionsDrawer = (props: MissionsDrawerProps) => {
  const [view, setView] = useStoredSetting<ListView>({
    key: "battlelog.tak.missionsView",
    defaultValue: "list",
  });
  const [hideEmpty, setHideEmpty] = useStoredSetting({
    key: "battlelog.tak.missions.hideEmpty",
    defaultValue: false,
  });
  const [search, setSearch] = useState("");
  const open = props.state.missions?.find((m) => m.name === props.open);
  if (open) return <MissionDetail key={open.name} {...props} mission={open} />;
  return (
    <Stack gap="xs" h="100%">
      {view === "list" && (
        <TextInput
          size="xs"
          leftSection={<IconSearch size={14} />}
          placeholder="Search feeds"
          aria-label="Search feeds"
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
      )}
      <PanelActions>
        <PanelMenu>
          <ViewOption
            checked={view === "tree"}
            onChange={(tree) => setView(tree ? "tree" : "list")}
          >
            Show as a tree
          </ViewOption>
          <ViewOption checked={hideEmpty} onChange={setHideEmpty}>
            Hide empty feeds
          </ViewOption>
        </PanelMenu>
      </PanelActions>
      {props.clientUid && (
        <MyInvitations state={props.state} clientUid={props.clientUid} onOpen={props.onOpen} />
      )}
      <MissionList {...props} view={view} hideEmpty={hideEmpty} search={search} />
      <PanelFooter>
        <NewMission clientUid={props.clientUid} onCreated={props.onOpen} />
      </PanelFooter>
    </Stack>
  );
};
