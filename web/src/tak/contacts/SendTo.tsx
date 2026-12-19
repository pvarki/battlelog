import {
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconFolders,
  IconHistory,
  IconRefresh,
  IconSearch,
  IconSend,
  IconUsers,
} from "@tabler/icons-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { useIsMobile } from "../../viewport.ts";
import type { TakItem } from "../cot.ts";
import { teamColor } from "../items.ts";
import type { Attachment } from "../items/attachments.ts";
import { IncludeAttachments } from "../items/IncludeAttachments.tsx";
import { addToFeed, type FeedTarget, useFeedOptions } from "../missions/add-to-feed.ts";
import { subscribe } from "../missions/writes.ts";
import { TEAM_SETTING } from "../settings.ts";
import {
  type Delivery,
  deliveryName,
  deliveryStatus,
  type FeedOption,
  feedValue,
  matches,
  quickTargets,
  resolveTargets,
  type SendRow,
  sendRows,
  summaryOf,
} from "./send-targets.ts";

/** A callsign, or a role or team shortcut standing for its current callsigns. */
export type Recipient = {
  value: string;
  label: string;
  members?: string[];
  team?: string;
  role?: string;
  /** When the person's position was last reported, and when it goes stale. */
  time?: number;
  stale?: number;
};
export type RecipientGroup = { group: string; items: Recipient[] };

type Contact = Pick<TakItem, "callsign" | "team" | "role"> &
  Partial<Pick<TakItem, "time" | "stale">>;

const ROLE_ORDER = ["HQ", "Team Lead"];
const LAST_ROLE = "Team Member";
const roleRank = (role: string) =>
  role === LAST_ROLE ? Infinity : ROLE_ORDER.includes(role) ? ROLE_ORDER.indexOf(role) : 99;
export const byRole = (a: string, b: string) => roleRank(a) - roleRank(b) || a.localeCompare(b);
const plural = (role: string) => (role === "HQ" ? role : `${role}s`);

/** Picked values use these for roles, teams and feeds; a callsign spelled like one is left out. */
const RESERVED_PREFIX = /^(role|team|feed):/;

const membersBy = (contacts: Contact[], key: (c: Contact) => string | undefined) => {
  const map = new Map<string, Set<string>>();
  for (const contact of contacts) {
    const k = key(contact);
    if (contact.callsign && k !== undefined)
      map.set(k, (map.get(k) ?? new Set()).add(contact.callsign));
  }
  return map;
};

const shortcut = (value: string, label: string, members: Set<string>): Recipient => ({
  value,
  label: `${label} (${members.size})`,
  members: [...members].sort(),
});

/**
 * TAK users' callsigns grouped by team, as Contacts lists them, after
 * shortcuts for each role and team (from the users' SA `__group`).
 */
export const recipientGroups = (users: Contact[]): RecipientGroup[] => {
  const known = new Map(
    users.filter((u) => !RESERVED_PREFIX.test(u.callsign ?? "")).map((u) => [u.callsign, u]),
  );
  const unique = [...known.values()];
  const byTeam = membersBy(unique, (u) => u.team ?? "");
  const roles = membersBy(unique, (u) => u.role || undefined);
  const teams = membersBy(unique, (u) => u.team || undefined);
  const shortcuts = [
    ...[...roles.keys()]
      .sort(byRole)
      .map((role) => shortcut(`role:${role}`, `All ${plural(role)}`, roles.get(role) ?? new Set())),
    ...[...teams.keys()]
      .sort()
      .map((team) => shortcut(`team:${team}`, `Team ${team}`, teams.get(team) ?? new Set())),
  ];
  const callsigns = [...byTeam.keys()].sort().map((team) => ({
    group: team || "No team",
    items: [...(byTeam.get(team) ?? [])].sort().map((callsign): Recipient => {
      const { team, role, time, stale } = known.get(callsign) ?? {};
      return { value: callsign, label: callsign, team, role, time, stale };
    }),
  }));
  return shortcuts.length
    ? [{ group: "Roles and teams", items: shortcuts }, ...callsigns]
    : callsigns;
};

/** The picked values with each shortcut replaced by its callsigns; each callsign once. */
export const expandRecipients = (values: string[], groups: RecipientGroup[]): string[] => {
  const members = new Map(groups.flatMap((g) => g.items.map((i) => [i.value, i.members])));
  return [...new Set(values.flatMap((v) => members.get(v) ?? [v]))];
};

export const RecipientPicker = ({
  contacts,
  value,
  onChange,
  label,
  disabledReason,
}: {
  contacts: RecipientGroup[];
  value: string[];
  onChange: (callsigns: string[]) => void;
  label?: string;
  /** Why contacts can't be picked, shown in place of the placeholder. */
  disabledReason?: string;
}) => (
  <MultiSelect
    size="xs"
    label={label}
    placeholder={disabledReason ?? "Callsigns"}
    aria-label="Send to"
    data={contacts}
    value={value}
    onChange={(values) => onChange(expandRecipients(values, contacts))}
    disabled={!!disabledReason}
    searchable
    comboboxProps={{ withinPortal: true }}
  />
);

const attachmentsDescription = (toContacts: boolean, toFeeds: boolean) =>
  toContacts && toFeeds
    ? "To people as a data package, to feeds as files"
    : toFeeds
      ? "Added to the feed as files alongside the marker"
      : "Sent as a data package; arrives in the marker's attachments on ATAK";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

const LAST_RECIPIENTS = { key: "battlelog.tak.lastRecipients", defaultValue: [] as string[] };

type FormProps = {
  /** What is being sent, for the dialog title and notifications. */
  what: string;
  contacts: RecipientGroup[];
  /** Shown above Send, e.g. how the delivery relates to plan mode. */
  note?: string;
  /** Why sending to people is unavailable, or undefined when it is. */
  disabledReason: string | undefined;
  /** Files that go along when the user includes them; none asks nothing. */
  attachments?: Attachment[];
  onSend: (callsigns: string[], withAttachments: boolean) => void | Promise<void>;
  /** Data Sync feeds offered alongside contacts; undefined offers none. */
  feeds?: FeedTarget;
  /** Picked when the dialog opens: callsigns, `role:…`, `team:…` or `feed:…`. */
  preselect?: string[];
};

const RowCheck = ({
  row,
  checked,
  disabled,
  onToggle,
  aside,
}: {
  row: SendRow;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  aside?: ReactNode;
}) => (
  <Group className="tak-send-row" data-checked={checked || undefined} wrap="nowrap" gap="xs">
    <Checkbox
      size="sm"
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
      style={{ flex: 1, minWidth: 0 }}
      label={
        <Group gap={6} wrap="nowrap">
          {row.team && (
            <span className="tak-send-dot" style={{ background: teamColor(row.team) }} />
          )}
          <Text fz="sm" fw={600} style={{ flex: "none" }}>
            {row.label}
          </Text>
          <Text fz="xs" c="dimmed" truncate>
            {row.detail}
          </Text>
        </Group>
      }
    />
    {aside}
  </Group>
);

const feedDetail: Record<FeedOption["state"], string> = {
  writable: "subscribed",
  unsubscribed: "not subscribed",
  "read-only": "read-only: you can't add to it",
};

/**
 * ATAK's Send contact list: the usual targets on top, then one searchable
 * checklist of roles, teams, feeds and people. Roles and teams become
 * callsigns only when it goes out; each destination reports on its own line,
 * and Retry sends only what failed.
 */
export const SendToForm = ({
  what,
  contacts,
  note,
  disabledReason,
  attachments = [],
  onSend,
  feeds,
  preselect = [],
  onDone,
  onCancel,
}: FormProps & { onDone: () => void; onCancel: () => void }) => {
  const now = useNow(10_000);
  const [myTeam] = useStoredSetting(TEAM_SETTING);
  const [lastUsed, setLastUsed] = useStoredSetting(LAST_RECIPIENTS);
  const [picked, setPicked] = useState<string[]>(preselect);
  const [query, setQuery] = useState("");
  const [withAttachments, setWithAttachments] = useState(true);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [sending, setSending] = useState(false);
  const [subscribeError, setSubscribeError] = useState<string>();
  const feedOptions = useFeedOptions(feeds, true);
  const toPeople = !disabledReason;
  const { roles, people } = sendRows(toPeople ? contacts : [], now);
  const quick = quickTargets({
    groups: toPeople ? contacts : [],
    myTeam,
    lastUsed,
    feeds: feedOptions,
  });
  const including = withAttachments && attachments.length > 0;

  const writableFeeds = feedOptions.filter((f) => f.state === "writable").map((f) => f.name);
  const resolved = resolveTargets(picked, contacts);
  const targets = {
    callsigns: toPeople ? resolved.callsigns : [],
    feeds: resolved.feeds.filter((f) => writableFeeds.includes(f)),
  };
  const delivered = deliveries.filter((d) => !d.error);
  const sentTo = new Set(delivered.flatMap((d) => (d.kind === "contacts" ? d.callsigns : [])));
  const addedTo = new Set(delivered.flatMap((d) => (d.kind === "feed" ? [d.name] : [])));
  const pending = {
    callsigns: targets.callsigns.filter((c) => !sentTo.has(c)),
    feeds: targets.feeds.filter((f) => !addedTo.has(f)),
  };
  const failed = deliveries.filter((d) => d.error);
  const nothingPending = pending.callsigns.length === 0 && pending.feeds.length === 0;

  const isPicked = (value: string) => picked.includes(value);
  const toggle = (value: string) =>
    setPicked((p) => (p.includes(value) ? p.filter((v) => v !== value) : [...p, value]));
  const toggleAll = (values: string[]) => {
    const all = values.every(isPicked);
    setPicked((p) =>
      all ? p.filter((v) => !values.includes(v)) : [...new Set([...p, ...values])],
    );
  };

  const deliverOne = async (target: Delivery): Promise<Delivery> => {
    try {
      if (target.kind === "contacts") await onSend(target.callsigns, including);
      else if (feeds) await addToFeed(feeds, target.name, including);
      return { ...target, error: undefined };
    } catch (err) {
      return { ...target, error: messageOf(err) };
    }
  };

  const deliver = async (batch: Delivery[]) => {
    setSending(true);
    try {
      const outcomes: Delivery[] = [];
      for (const target of batch) outcomes.push(await deliverOne(target));
      const replaced = (d: Delivery) =>
        outcomes.some((o) => o.kind === d.kind && deliveryName(o) === deliveryName(d));
      const next = [...deliveries.filter((d) => !replaced(d)), ...outcomes];
      setDeliveries(next);
      if (next.some((d) => d.error)) return;
      setLastUsed(picked);
      const extra = including ? ` with ${attachments.length} attachment(s)` : "";
      notifications.show({
        color: "success",
        message: `${what} ${next.map((d) => (d.kind === "feed" ? `added to ${d.name}` : `sent to ${deliveryName(d)}`)).join(" and ")}${extra}`,
      });
      onDone();
    } finally {
      setSending(false);
    }
  };

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (sending || nothingPending) return;
    void deliver([
      ...(pending.callsigns.length
        ? [{ kind: "contacts" as const, callsigns: pending.callsigns }]
        : []),
      ...pending.feeds.map((name) => ({ kind: "feed" as const, name })),
    ]);
  };

  const subscribeTo = (name: string) => {
    if (!feeds) return;
    setSubscribeError(undefined);
    subscribe(name, feeds.clientUid).catch((err: unknown) =>
      setSubscribeError(`Couldn't subscribe to ${name}: ${messageOf(err)}`),
    );
  };

  const shownRoles = roles.filter((r) => matches(r, query));
  const shownPeople = people.filter((r) => matches(r, query));
  const feedRows = feedOptions
    .map((f): [FeedOption, SendRow] => [
      f,
      { value: feedValue(f.name), label: f.name, detail: feedDetail[f.state] },
    ])
    .filter(([, row]) => matches(row, query));
  const firstMatch = [...shownRoles, ...feedRows.map(([, r]) => r), ...shownPeople][0];

  const summary = summaryOf(targets);
  const status = failed.length ? deliveryStatus(deliveries) : undefined;
  const failedNames = new Set(failed.flatMap((d) => (d.kind === "feed" ? [d.name] : d.callsigns)));
  const retrying =
    failed.length > 0 && [...pending.callsigns, ...pending.feeds].every((n) => failedNames.has(n));

  return (
    <form onSubmit={send} className="tak-send">
      <Stack gap="sm">
        {deliveries.map((d) => (
          <Group
            key={`${d.kind}:${deliveryName(d)}`}
            className="tak-send-result"
            data-failed={d.error ? true : undefined}
            wrap="nowrap"
            gap="xs"
          >
            {d.error ? (
              <IconAlertTriangle size={16} color="var(--mantine-color-danger-6)" />
            ) : (
              <IconCircleCheck size={16} color="var(--mantine-color-success-6)" />
            )}
            <Text fz="xs" style={{ flex: 1 }}>
              {d.error
                ? `Not ${d.kind === "feed" ? "added to" : "sent to"} ${deliveryName(d)}: ${d.error}. Your selection is kept.`
                : `${d.kind === "feed" ? "Added to" : "Sent to"} ${deliveryName(d)}${including ? ` with ${attachments.length} attachment(s)` : ""}.`}
            </Text>
            {d.error && (
              <Button
                size="xs"
                variant="default"
                loading={sending}
                onClick={() => void deliver([d])}
              >
                Retry {d.kind === "feed" ? d.name : ""}
              </Button>
            )}
          </Group>
        ))}
        {quick.length > 0 && (
          <SimpleGrid cols={2} spacing="xs">
            {quick.map((t) => {
              const on = t.values.every(isPicked);
              const Icon =
                t.key === "feed" ? IconFolders : t.key === "last" ? IconHistory : IconUsers;
              return (
                <UnstyledButton
                  key={t.key}
                  className="tak-send-quick"
                  aria-pressed={on}
                  onClick={() => toggleAll(t.values)}
                >
                  <Icon size={16} />
                  <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                    <Text fz="sm" fw={600} truncate>
                      {t.label}
                    </Text>
                    <Text fz="xs" c="dimmed" truncate>
                      {t.detail}
                    </Text>
                  </Stack>
                  {on && <Checkbox size="xs" checked readOnly tabIndex={-1} aria-hidden />}
                </UnstyledButton>
              );
            })}
          </SimpleGrid>
        )}
        <TextInput
          size="sm"
          leftSection={<IconSearch size={14} />}
          placeholder={toPeople ? "Search people, roles, teams and feeds" : "Search feeds"}
          aria-label="Search recipients"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (firstMatch) toggle(firstMatch.value);
          }}
        />
        <Stack gap={2} className="tak-send-list">
          {disabledReason && (
            <Text fz="xs" c="warning" className="tak-send-reason">
              People can't be picked: {disabledReason}.
            </Text>
          )}
          {shownRoles.length > 0 && <SectionHeading>Roles and teams</SectionHeading>}
          {shownRoles.map((row) => (
            <RowCheck
              key={row.value}
              row={row}
              checked={isPicked(row.value)}
              onToggle={() => toggle(row.value)}
            />
          ))}
          {feedRows.length > 0 && <SectionHeading>Feeds</SectionHeading>}
          {feedRows.map(([feed, row]) => (
            <RowCheck
              key={row.value}
              row={row}
              checked={feed.state === "writable" && isPicked(row.value)}
              disabled={feed.state !== "writable"}
              onToggle={() => toggle(row.value)}
              aside={
                feed.state === "unsubscribed" && (
                  <Button size="compact-xs" variant="subtle" onClick={() => subscribeTo(feed.name)}>
                    Subscribe
                  </Button>
                )
              }
            />
          ))}
          {subscribeError && (
            <Text fz="xs" c="danger">
              {subscribeError}
            </Text>
          )}
          {shownPeople.length > 0 && <SectionHeading>People</SectionHeading>}
          {shownPeople.map((row) => (
            <RowCheck
              key={row.value}
              row={row}
              checked={isPicked(row.value)}
              onToggle={() => toggle(row.value)}
              aside={
                row.staleFor !== undefined && (
                  <Tooltip label="Its position is stale: it may not receive this now">
                    <Text fz="xs" c="warning" className="tak-send-stale">
                      Stale {formatAge(row.staleFor)}
                    </Text>
                  </Tooltip>
                )
              }
            />
          ))}
          {query && !firstMatch && (
            <Text fz="xs" c="dimmed" py="xs">
              Nothing matches “{query}”.
            </Text>
          )}
        </Stack>
        <IncludeAttachments
          attachments={attachments}
          description={attachmentsDescription(
            targets.callsigns.length > 0 || targets.feeds.length === 0,
            targets.feeds.length > 0,
          )}
          checked={withAttachments}
          onChange={setWithAttachments}
        />
        {note && (
          <Text fz="xs" c="dimmed">
            {note}
          </Text>
        )}
        <Group className="tak-send-foot" justify="space-between" wrap="nowrap" gap="xs">
          <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
            <Text fz="xs" fw={600} c={status ? "warning" : undefined}>
              {status?.title ?? summary.title}
            </Text>
            <Text fz="xs" c="dimmed" truncate>
              {status?.pending ?? summary.names}
            </Text>
          </Stack>
          <Group gap="xs" wrap="nowrap">
            <Button variant="default" className="tak-send-button" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="tak-send-button"
              loading={sending}
              disabled={nothingPending}
              leftSection={retrying ? <IconRefresh size={14} /> : <IconSend size={14} />}
            >
              {retrying ? "Retry" : "Send"}
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
};

/** ATAK's "Send": a button opening the Send to… dialog; only the chosen people and feeds receive it. */
export const SendTo = ({
  primary,
  opened: openedOutside,
  onClose,
  ...props
}: FormProps & {
  /** The one main action where it sits, so its button is filled. */
  primary?: boolean;
  /** Opened from elsewhere (a menu) rather than by its own button, which is then left out. */
  opened?: boolean;
  onClose?: () => void;
}) => {
  const [openedHere, setOpened] = useState(false);
  const opened = openedOutside ?? openedHere;
  const isMobile = useIsMobile();
  const feedsOffered = (props.feeds?.missions.length ?? 0) > 0;
  const blocked = !!props.disabledReason && !feedsOffered;
  const close = () => {
    setOpened(false);
    onClose?.();
  };
  return (
    <>
      {openedOutside === undefined && (
        <Tooltip label={props.disabledReason} disabled={!blocked} withArrow>
          <Button
            variant={primary ? "filled" : "default"}
            size="xs"
            leftSection={<IconSend size={14} />}
            onClick={() => setOpened(true)}
            disabled={blocked}
          >
            Send to…
          </Button>
        </Tooltip>
      )}
      <Modal
        opened={opened}
        onClose={close}
        title={`Send ${props.what}`}
        centered
        fullScreen={isMobile}
        size={440}
      >
        <SendToForm {...props} onDone={close} onCancel={close} />
      </Modal>
    </>
  );
};
