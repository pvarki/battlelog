import { Button, Group, Modal, MultiSelect, Stack, Text, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconSend } from "@tabler/icons-react";
import { useState } from "react";
import type { TakItem } from "../cot.ts";
import { attachmentCount } from "../items/attachments.ts";
import { IncludeAttachments } from "../items/IncludeAttachments.tsx";
import { addToFeed, type FeedTarget, useFeedOptions } from "../missions/add-to-feed.ts";
import { notifyFailure } from "../notify.ts";

/** A callsign, or a role or team shortcut standing for its current callsigns. */
export type Recipient = { value: string; label: string; members?: string[] };
export type RecipientGroup = { group: string; items: Recipient[] };

type Contact = Pick<TakItem, "callsign" | "team" | "role">;

const ROLE_ORDER = ["HQ", "Team Lead"];
const LAST_ROLE = "Team Member";
const roleRank = (role: string) =>
  role === LAST_ROLE ? Infinity : ROLE_ORDER.includes(role) ? ROLE_ORDER.indexOf(role) : 99;
const byRole = (a: string, b: string) => roleRank(a) - roleRank(b) || a.localeCompare(b);
const plural = (role: string) => (role === "HQ" ? role : `${role}s`);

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
  const unique = [...new Map(users.map((u) => [u.callsign, u])).values()];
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
    items: [...(byTeam.get(team) ?? [])].sort().map((c) => ({ value: c, label: c })),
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
    ? "Sent to contacts as a data package; added to feeds as files alongside the marker."
    : toFeeds
      ? "Added to the feed as files alongside the marker."
      : "Sent as a data package; arrives in the marker's attachments on ATAK.";

type Props = {
  /** What is being sent, for the dialog title and notifications. */
  what: string;
  contacts: RecipientGroup[];
  /** Shown under the picker, e.g. how the delivery relates to plan mode. */
  note?: string;
  /** Why sending to contacts is unavailable, or undefined when it is. */
  disabledReason: string | undefined;
  /** How many files go along when the user includes them; none asks nothing. */
  attachments?: number;
  onSend: (callsigns: string[], withAttachments: boolean) => void | Promise<void>;
  /** Data Sync feeds offered alongside contacts; undefined offers none. */
  feeds?: FeedTarget;
  /** The one main action where it sits, so its button is filled. */
  primary?: boolean;
  /** Opened from elsewhere (a menu) rather than by its own button, which is then left out. */
  opened?: boolean;
  onClose?: () => void;
};

/** ATAK's "Send": a button opening a picker of TAK users and Data Sync feeds; only they receive it. */
export const SendTo = ({
  what,
  contacts,
  note,
  disabledReason,
  attachments = 0,
  onSend,
  feeds,
  primary,
  opened: openedOutside,
  onClose,
}: Props) => {
  const [openedHere, setOpened] = useState(false);
  const opened = openedOutside ?? openedHere;
  const [chosen, setChosen] = useState<string[]>([]);
  const [chosenFeeds, setChosenFeeds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [withAttachments, setWithAttachments] = useState(true);
  const feedOptions = useFeedOptions(feeds, opened);
  const offersFeeds = feedOptions.length > 0;
  const including = withAttachments && attachments > 0;

  const close = () => {
    setOpened(false);
    setWithAttachments(true);
    onClose?.();
  };

  const sendToContacts = async () => {
    if (chosen.length === 0) return true;
    try {
      await onSend(chosen, including);
      return true;
    } catch (err) {
      notifyFailure(`${what} not sent`)(err);
      return false;
    }
  };

  const addToFeeds = async (target: FeedTarget) => {
    const failed: string[] = [];
    for (const name of chosenFeeds) {
      await addToFeed(target, name, including).catch((err: unknown) => {
        failed.push(name);
        notifyFailure(`${what} not added to ${name}`)(err);
      });
    }
    return failed;
  };

  const send = async () => {
    setSending(true);
    try {
      const sent = await sendToContacts();
      const failedFeeds = feeds ? await addToFeeds(feeds) : [];
      const sentTo = sent ? chosen : [];
      const addedTo = chosenFeeds.filter((name) => !failedFeeds.includes(name));
      const done = [
        sentTo.length ? `sent to ${sentTo.join(", ")}` : "",
        addedTo.length ? `added to ${addedTo.join(", ")}` : "",
      ].filter(Boolean);
      if (done.length) {
        const extra = including ? ` with ${attachmentCount(attachments)}` : "";
        notifications.show({ color: "success", message: `${what} ${done.join(" and ")}${extra}` });
      }
      if (sent) setChosen([]);
      setChosenFeeds(failedFeeds);
      if (sent && failedFeeds.length === 0) close();
    } finally {
      setSending(false);
    }
  };

  const toContacts = !disabledReason;
  return (
    <>
      {openedOutside === undefined && (
        <Tooltip label={disabledReason} disabled={toContacts || offersFeeds} withArrow>
          <Button
            variant={primary ? "filled" : "default"}
            size="xs"
            leftSection={<IconSend size={14} />}
            onClick={() => setOpened(true)}
            disabled={!toContacts && !offersFeeds}
          >
            Send to…
          </Button>
        </Tooltip>
      )}
      <Modal opened={opened} onClose={close} title={`Send ${what}`} centered>
        <Stack gap="sm">
          <RecipientPicker
            label={offersFeeds ? "Contacts" : undefined}
            contacts={contacts}
            value={chosen}
            onChange={setChosen}
            disabledReason={disabledReason}
          />
          {offersFeeds && (
            <MultiSelect
              size="xs"
              label="Data Sync feeds"
              description={
                feedOptions.some((o) => o.disabled)
                  ? "Only feeds you're subscribed to take items. Subscribe in Data Sync."
                  : undefined
              }
              placeholder="Feeds"
              data={feedOptions}
              value={chosenFeeds}
              onChange={setChosenFeeds}
              searchable
              comboboxProps={{ withinPortal: true }}
            />
          )}
          <IncludeAttachments
            count={attachments}
            description={attachmentsDescription(
              chosen.length > 0 || chosenFeeds.length === 0,
              chosenFeeds.length > 0,
            )}
            checked={withAttachments}
            onChange={setWithAttachments}
          />
          <Text fz="xs" c="dimmed">
            Only the chosen TAK users{offersFeeds ? " and feeds" : ""} receive it.
            {note ? ` ${note}` : ""}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={close}>
              Cancel
            </Button>
            <Button
              size="xs"
              onClick={() => void send()}
              loading={sending}
              disabled={chosen.length === 0 && chosenFeeds.length === 0}
            >
              Send
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
