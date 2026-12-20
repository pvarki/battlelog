import {
  ActionIcon,
  Alert,
  Button,
  CloseButton,
  Group,
  Kbd,
  SegmentedControl,
  Select,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowLeft, IconNotes } from "@tabler/icons-react";
import { useState } from "react";
import { api } from "../../api.ts";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { CREDIBILITY, RELIABILITY } from "../../events/admiralty.ts";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatDateTime } from "../../time.ts";
import { newChatEvent, roomKey } from "../chat/chat.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { TakItem } from "../cot.ts";
import { takSender } from "../identity.ts";
import { anchorOf, hasPosition, labelOf } from "../items.ts";
import { takLinkOf } from "../links.ts";
import { iconUrl } from "../map/symbols.ts";
import { ToggleRow } from "../panel.tsx";
import { sendCot } from "../session.ts";
import { TEAM_SETTING } from "../settings.ts";
import {
  CHAT_TARGET_LABEL,
  chatRoomFor,
  type ChatTarget,
  chatText,
  formatDiaryNumber,
  IMMEDIATE_TAG,
  prefill,
  reportText,
  TEMPLATE_IDS,
  type TemplateId,
  TEMPLATES,
} from "./log-this.ts";

/** Copies to ATAK users over chat; undefined where this view doesn't talk to TAK. */
export type LogThisChat = {
  callsign: string | null | undefined;
  items: TakItem[];
  /** Why chat can't be sent now, or undefined when it can. */
  reason: string | undefined;
};

/**
 * A report on `item` as it was at `at`, into the command post's numbered
 * diary in BattleOps, with optional copies to chat. The entry is
 * append-only; a correction is a new version in the Event Explorer.
 */
export const LogThis = ({
  item,
  at,
  coordFormat,
  chat,
  onBack,
  onClose,
}: {
  item: TakItem;
  at: number;
  coordFormat: CoordFormat;
  chat: LogThisChat | undefined;
  onBack?: () => void;
  onClose: () => void;
}) => {
  const [team] = useStoredSetting(TEAM_SETTING);
  // Taken when the form opens: the entry records that moment, not where the item goes next.
  const [snapshot] = useState(() => {
    const [lng, lat] = anchorOf(item);
    const positioned = hasPosition(item);
    return {
      link: takLinkOf(item, at),
      point: positioned ? { lat, lng } : undefined,
      location: positioned ? formatCoord([lng, lat], coordFormat) : undefined,
      time: formatDateTime(item.time),
    };
  });
  const fromItem = (template: TemplateId) =>
    prefill(template, { ...snapshot, remarks: item.remarks });
  const [template, setTemplate] = useState<TemplateId>("observation");
  const [values, setValues] = useState(() => fromItem("observation"));
  const [filled, setFilled] = useState(() => new Set(Object.keys(values)));
  const [header, setHeader] = useState(labelOf(item));
  const [tags, setTags] = useState<string[]>([]);
  const [reliability, setReliability] = useState<(typeof RELIABILITY)[number] | null>(null);
  const [credibility, setCredibility] = useState<(typeof CREDIBILITY)[number] | null>(null);
  const [diary, setDiary] = useState(true);
  const [copy, setCopy] = useState(false);
  const [copyTo, setCopyTo] = useState<ChatTarget>("hq");
  const [immediate, setImmediate] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const sender = takSender(chat?.callsign);
  const roomOf = (target: ChatTarget) =>
    chat && chatRoomFor(target, { items: chat.items, team, selfUid: sender.uid });
  const chatReason = !chat
    ? undefined
    : (chat.reason ?? (chat.callsign ? undefined : "Chat needs your callsign"));
  const copyRoom = copy ? roomOf(copyTo) : undefined;
  const hqRoom = immediate ? roomOf("hq") : undefined;
  const nothingToDo = !diary && !copy && !(immediate && chat);

  const switchTemplate = (next: TemplateId) => {
    const prefilled = fromItem(next);
    setTemplate(next);
    setValues(prefilled);
    setFilled(new Set(Object.keys(prefilled)));
  };

  const save = async () => {
    setSending(true);
    setError("");
    try {
      const text = reportText(template, values);
      const entryTags = [...new Set(immediate ? [...tags, IMMEDIATE_TAG] : tags)];
      let diaryNumber: number | null = null;
      if (diary) {
        const res = await api.events.$post({
          json: {
            header: header.trim(),
            type: TEMPLATES[template].type,
            eventTime: snapshot.link.observedAt,
            tags: entryTags.length ? entryTags : undefined,
            admiraltyReliability: reliability,
            admiraltyAccuracy: credibility,
            locationPoint: snapshot.point,
            diary: true,
            data: {
              tak: snapshot.link,
              report: { template, fields: values },
              ...(text ? { remarks: text } : {}),
            },
          },
        });
        if (!res.ok) {
          setError(`BattleOps refused the entry (${res.status})`);
          return;
        }
        diaryNumber = (await res.json()).diaryNumber;
      }
      const rooms = [copyRoom, hqRoom].filter((r) => r !== undefined);
      const unique = [...new Map(rooms.map((r) => [roomKey(r), r])).values()];
      const message = chatText({ header: header.trim(), text, diaryNumber, immediate });
      const unsent = unique.filter((room) => !sendCot(newChatEvent(message, room, sender)));
      const saved = diaryNumber ? `Diary entry ${formatDiaryNumber(diaryNumber)} saved` : "Sent";
      notifications.show(
        unsent.length
          ? {
              color: "warning",
              message: `${saved}, but chat to ${unsent.map((r) => r.name).join(", ")} was not sent: not connected to TAK`,
            }
          : { color: "success", message: saved },
      );
      onClose();
    } catch {
      setError("Could not reach BattleOps");
    } finally {
      setSending(false);
    }
  };

  const icon = iconUrl(item, false);
  const fields = TEMPLATES[template].fields;
  const noOne = (target: ChatTarget) =>
    target === "hq" ? "No one has the HQ role now" : "No one is in your team now";

  return (
    <Stack
      gap="sm"
      component="form"
      className="tak-log-this"
      onSubmit={(e) => {
        e.preventDefault();
        if (header.trim() && !nothingToDo && !sending) void save();
      }}
    >
      {onBack && (
        <Group gap={4} wrap="nowrap" className="tak-panel-back">
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={`Back to ${labelOf(item)}`}
            title={`Back to ${labelOf(item)}`}
            onClick={onBack}
          >
            <IconArrowLeft size={16} />
          </ActionIcon>
          <Text fz="xs" c="dimmed" truncate>
            {labelOf(item)}
          </Text>
        </Group>
      )}
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text component="h2" className="tak-panel-title">
          Log this…
        </Text>
        <CloseButton size="sm" onClick={onClose} aria-label="Close Log this" />
      </Group>

      <Group gap="sm" wrap="nowrap" align="flex-start" className="tak-log-this-from">
        {icon && <img src={icon} alt="" className="tak-item-icon" />}
        <div style={{ minWidth: 0 }}>
          <Text fz="xs" c="dimmed" tt="uppercase" fw={600}>
            From item
          </Text>
          <Text fw={600} style={{ overflowWrap: "anywhere" }}>
            {labelOf(item)}
          </Text>
          <Text fz="xs" c="dimmed" className="tak-mono">
            {[snapshot.location, snapshot.time, item.creator && `by ${item.creator}`]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </div>
      </Group>

      <SegmentedControl
        fullWidth
        size="xs"
        value={template}
        onChange={(v) => switchTemplate(v as TemplateId)}
        data={TEMPLATE_IDS.map((id) => ({ value: id, label: TEMPLATES[id].label }))}
      />

      <Stack gap="xs">
        <TextInput
          size="xs"
          label="Header"
          required
          value={header}
          onChange={(e) => setHeader(e.currentTarget.value)}
        />
        {fields.map(({ key, label, placeholder }) => {
          const props = {
            size: "xs" as const,
            label,
            placeholder,
            description: filled.has(key) ? "From the item" : undefined,
            value: values[key] ?? "",
            onChange: (e: { currentTarget: { value: string } }) => {
              const value = e.currentTarget.value;
              setValues((v) => ({ ...v, [key]: value }));
              setFilled((f) => (f.has(key) ? new Set([...f].filter((k) => k !== key)) : f));
            },
          };
          return template === "free" ? (
            <Textarea key={key} {...props} autosize minRows={4} data-autofocus />
          ) : (
            <TextInput key={`${template}:${key}`} {...props} />
          );
        })}
        <Group grow gap="xs">
          <Select
            size="xs"
            label="Reliability (A–F)"
            clearable
            data={[...RELIABILITY]}
            value={reliability}
            onChange={(v) => setReliability(v as typeof reliability)}
          />
          <Select
            size="xs"
            label="Credibility (1–6)"
            clearable
            data={[...CREDIBILITY]}
            value={credibility}
            onChange={(v) => setCredibility(v as typeof credibility)}
          />
        </Group>
        <TagsInput size="xs" label="Tags" value={tags} onChange={setTags} />

        <SectionHeading>Where it goes</SectionHeading>
        <ToggleRow
          label="BattleOps diary"
          hint="Numbered entry in the command post's diary, linked to the map item"
          checked={diary}
          onChange={() => setDiary(!diary)}
        />
        <Text fz="xs" c="dimmed" mt={-8}>
          {diary
            ? "Gets the diary's next number · linked to the map item"
            : "Not saved in BattleOps"}
        </Text>
        {chat && (
          <>
            <ToggleRow
              label="Message to"
              hint="The same text as a chat message, for ATAK users"
              warning={copy ? (chatReason ?? (copyRoom ? undefined : noOne(copyTo))) : undefined}
              checked={copy}
              disabled={!!chatReason}
              onChange={() => setCopy(!copy)}
            >
              <Select
                size="xs"
                w={140}
                aria-label="Chat room"
                allowDeselect={false}
                disabled={!!chatReason}
                data={(Object.keys(CHAT_TARGET_LABEL) as ChatTarget[]).map((value) => ({
                  value,
                  label: CHAT_TARGET_LABEL[value],
                }))}
                value={copyTo}
                onChange={(v) => {
                  setCopyTo(v as ChatTarget);
                  setCopy(true);
                }}
              />
            </ToggleRow>
          </>
        )}
        <ToggleRow
          label="Immediate report"
          hint="Marks the entry urgent and notifies the HQ role"
          warning={immediate && chat && !chatReason && !hqRoom ? noOne("hq") : undefined}
          checked={immediate}
          onChange={() => setImmediate(!immediate)}
        />
        <Text fz="xs" c="dimmed" mt={-8}>
          {chat ? "Marks the entry urgent and notifies the HQ role" : "Marks the entry urgent"}
        </Text>
      </Stack>

      {error && (
        <Alert color="danger" p="xs">
          {error}
        </Alert>
      )}
      <Group gap="xs" className="tak-log-this-foot">
        <Button
          size="xs"
          type="submit"
          loading={sending}
          disabled={!header.trim() || nothingToDo}
          leftSection={<IconNotes size={14} />}
          rightSection={<Kbd size="xs">Enter</Kbd>}
        >
          {diary ? "Save entry" : "Send"}
        </Button>
        <Button size="xs" variant="default" onClick={onClose}>
          Cancel
        </Button>
      </Group>
    </Stack>
  );
};
