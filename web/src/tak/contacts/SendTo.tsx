import { Button, Group, Modal, MultiSelect, Stack, Text, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconSend } from "@tabler/icons-react";
import { useState } from "react";
import type { TakItem } from "../cot.ts";
import { attachmentCount } from "../items/attachments.ts";
import { IncludeAttachments } from "../items/IncludeAttachments.tsx";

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
}: {
  contacts: RecipientGroup[];
  value: string[];
  onChange: (callsigns: string[]) => void;
}) => (
  <MultiSelect
    size="xs"
    placeholder="Callsigns"
    aria-label="Send to"
    data={contacts}
    value={value}
    onChange={(values) => onChange(expandRecipients(values, contacts))}
    searchable
    comboboxProps={{ withinPortal: true }}
  />
);

type Props = {
  /** What is being sent, for the dialog title and notifications. */
  what: string;
  contacts: RecipientGroup[];
  /** Shown under the picker, e.g. how the delivery relates to plan mode. */
  note?: string;
  /** Why sending is unavailable, or undefined when it is. */
  disabledReason: string | undefined;
  /** How many files go along when the user includes them; none asks nothing. */
  attachments?: number;
  onSend: (callsigns: string[], withAttachments: boolean) => void | Promise<void>;
};

/** ATAK's "Send": a button opening a picker of TAK users; only they receive it. */
export const SendTo = ({
  what,
  contacts,
  note,
  disabledReason,
  attachments = 0,
  onSend,
}: Props) => {
  const [opened, setOpened] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [withAttachments, setWithAttachments] = useState(true);
  const including = withAttachments && attachments > 0;

  const open = () => {
    setWithAttachments(true);
    setOpened(true);
  };

  const send = async () => {
    setSending(true);
    try {
      await onSend(chosen, including);
      const extra = including ? ` with ${attachmentCount(attachments)}` : "";
      notifications.show({
        color: "success",
        message: `${what} sent to ${chosen.join(", ")}${extra}`,
      });
      setOpened(false);
      setChosen([]);
    } catch (err) {
      notifications.show({ color: "danger", title: `${what} not sent`, message: String(err) });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Tooltip label={disabledReason} disabled={!disabledReason} withArrow>
        <Button
          variant="default"
          size="xs"
          leftSection={<IconSend size={14} />}
          onClick={open}
          disabled={!!disabledReason}
        >
          Send to…
        </Button>
      </Tooltip>
      <Modal opened={opened} onClose={() => setOpened(false)} title={`Send ${what}`} centered>
        <Stack gap="sm">
          <RecipientPicker contacts={contacts} value={chosen} onChange={setChosen} />
          <IncludeAttachments
            count={attachments}
            description="Sent as a data package; arrives in the marker's attachments on ATAK."
            checked={withAttachments}
            onChange={setWithAttachments}
          />
          <Text fz="xs" c="dimmed">
            Only the chosen TAK users receive it.{note ? ` ${note}` : ""}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              onClick={() => void send()}
              loading={sending}
              disabled={chosen.length === 0}
            >
              Send
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
