import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Image,
  Kbd,
  Modal,
  MultiSelect,
  Popover,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconArrowLeft, IconCheck, IconPlus, IconSend } from "@tabler/icons-react";
import ms from "milsymbol";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api.ts";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { formatAge } from "../../time.ts";
import { useIsMobile } from "../../viewport.ts";
import { editEvent, setCallsign, setRemarks, setSymbol } from "../commands.ts";
import { feedValue, resolveTargets } from "../contacts/send-targets.ts";
import type { RecipientGroup } from "../contacts/SendTo.tsx";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import type { Mark } from "../drawing/mark-palette.ts";
import { MarkPalette } from "../drawing/MarkPalette.tsx";
import {
  type Affiliation,
  AFFILIATIONS,
  choiceOf,
  retyped,
  sidcOf as catalogueSidcOf,
  type SymbolChoice,
} from "../drawing/symbol-catalogue.ts";
import type { Sender } from "../identity.ts";
import { anchorOf, describeType, hasPosition, labelOf, sidcOf } from "../items.ts";
import { loadAttachment, useItemAttachments } from "../items/attachments.ts";
import { takLinkOf } from "../links.ts";
import { addToFeed, useFeedOptions } from "../missions/add-to-feed.ts";
import type { Mission } from "../missions/missions.ts";
import { PanelFooter } from "../panel.tsx";
import { contentLinks } from "../rest.ts";
import { sendItem, sendItemWithFiles } from "../send.ts";
import {
  concludedRemarks,
  CONCLUSION_PREFIX,
  observerText,
  primaryLabel,
  processedName,
  reconPreset,
} from "./process.ts";

const isAffiliation = (letter: string | undefined): letter is Affiliation =>
  !!letter && letter in AFFILIATIONS;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

const symbolUrl = (sidc: string, size: number) => new ms.Symbol(sidc, { size }).toDataURL();

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** A BattleLog journal entry for the processed item, as "Log this…" files one. */
const logObservation = async (item: TakItem, conclusion: string) => {
  const [lng, lat] = anchorOf(item);
  const link = takLinkOf(item, Date.now());
  const res = await api.events.$post({
    json: {
      header: labelOf(item),
      type: "tak-observation",
      eventTime: link.observedAt,
      locationPoint: hasPosition(item) ? { lat, lng } : undefined,
      data: { tak: link, ...(conclusion ? { remarks: conclusion } : {}) },
    },
  });
  if (!res.ok) throw new Error(`BattleLog refused the entry (${res.status})`);
};

type Props = {
  item: TakItem;
  /** Shown and in front, so Enter is live. */
  active: boolean;
  /** "1 of 5" in the queue. */
  place: { at: number; of: number };
  by: string | undefined;
  /** How far it is, when the user's position is known. */
  distance: string | undefined;
  now: number;
  contacts: RecipientGroup[];
  missions: Mission[];
  clientUid: string | undefined;
  sender: Sender;
  /** Why the item can't be changed here, or undefined when it can. */
  readOnlyReason: string | undefined;
  /** Why it can't be sent to people, or undefined when it can. */
  sendReason: string | undefined;
  /** Changes then go into a plan, so nothing is forwarded. */
  planActive: boolean;
  hasNext: boolean;
  onSubmit: (event: CotEvent) => void;
  onBack: () => void;
  /** Marks it handled and opens the next. */
  onHandled: () => void;
  onSkip: () => void;
};

/**
 * The command post's processing of one observation, in place of the Updates
 * list: the evidence on top, then verify, conclude and forward, and one button
 * that saves, forwards, marks it handled and opens the next.
 */
export const ProcessView = ({
  item,
  active,
  place,
  by,
  distance,
  now,
  contacts,
  missions,
  clientUid,
  sender,
  readOnlyReason,
  sendReason,
  planActive,
  hasNext,
  onSubmit,
  onBack,
  onHandled,
  onSkip,
}: Props) => {
  const sidc = item.type.startsWith("a-") ? sidcOf(item) : undefined;
  // As it was opened: a save that only partly went through leaves the item
  // changed, and saving again must not add the conclusion twice.
  const [initial] = useState(() => ({
    name: item.callsign ?? item.uid,
    affiliation: item.type.split("-")[1],
    remarks: item.remarks,
    type: describeType(item),
  }));
  const [name, setName] = useState(() => processedName(initial.name));
  const [affiliation, setAffiliation] = useState(initial.affiliation);
  const [picked, setPicked] = useState<SymbolChoice>();
  const [pickerDraft, setPickerDraft] = useState<Mark>();
  const [choosing, setChoosing] = useState(false);
  const [conclusion, setConclusion] = useState(CONCLUSION_PREFIX);
  const [targets, setTargets] = useState<string[]>();
  const [withPhotos, setWithPhotos] = useState(true);
  const [log, setLog] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const isMobile = useIsMobile();
  const attachments = useItemAttachments(item);
  const feedOptions = useFeedOptions(
    clientUid ? { items: [item], attachments, missions, clientUid } : undefined,
    true,
  );
  const canForward = !planActive && !!clientUid;
  const writableFeeds = canForward ? feedOptions.filter((f) => f.state === "writable") : [];
  const chosen = targets ?? reconPreset(writableFeeds).map(feedValue);
  const people = contacts.flatMap((g) => g.items);
  const shownTargets = chosen.filter(
    (v) => writableFeeds.some((f) => feedValue(f.name) === v) || people.some((p) => p.value === v),
  );
  const toggle = (value: string) =>
    setTargets(
      shownTargets.includes(value)
        ? shownTargets.filter((v) => v !== value)
        : [...shownTargets, value],
    );
  const contactValues = shownTargets.filter((v) => !v.startsWith("feed:"));
  const labelOfValue = (value: string) =>
    people.find((p) => p.value === value)?.label.replace(/ \(\d+\)$/, "") ?? value;

  const editable = !readOnlyReason;
  const retypable = editable && !!sidc && item.event.how !== "m-g";
  const symbol = sidc
    ? retyped(
        { type: item.type, sidc },
        {
          picked,
          affiliation:
            isAffiliation(affiliation) && (picked || affiliation !== initial.affiliation)
              ? affiliation
              : undefined,
        },
      )
    : undefined;
  const symbolName =
    symbol &&
    ((picked ?? choiceOf(symbol.sidc))?.symbol.name ??
      describeType({ ...item, type: symbol.type }));
  const photos = contentLinks(initial.remarks);

  const openPicker = () => {
    const current = picked ?? (symbol ? choiceOf(symbol.sidc) : undefined);
    setPickerDraft(
      current && {
        kind: "symbol",
        sidc: catalogueSidcOf({
          ...current,
          affiliation: isAffiliation(affiliation) ? affiliation : current.affiliation,
        }),
      },
    );
    setChoosing(true);
  };
  const applyPicked = (mark: Mark | undefined) => {
    const choice = mark?.kind === "symbol" ? choiceOf(mark.sidc) : undefined;
    if (choice) {
      setPicked(choice);
      setAffiliation(choice.affiliation);
    }
    setChoosing(false);
  };

  /** The item's new version, or undefined when nothing about it changed. */
  const edited = (): CotEvent | undefined => {
    if (!editable) return undefined;
    const remarks = concludedRemarks(initial.remarks, conclusion);
    const renamed = name.trim() && name.trim() !== (item.callsign ?? item.uid);
    const concluded = remarks !== (item.remarks ?? "");
    const retype = symbol && symbol.sidc !== sidc;
    if (!renamed && !concluded && !retype) return undefined;
    const event = editEvent(item, (detail) => {
      if (renamed) setCallsign(detail, name.trim());
      if (concluded) setRemarks(detail, remarks);
      if (retype) setSymbol(detail, symbol.sidc);
    });
    return { ...event, ...(retype && { type: symbol.type }) };
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const event = edited();
    if (event) onSubmit(event);
    const change = event && toChange(event);
    const sent = change?.kind === "upsert" ? change.item : item;
    const { callsigns, feeds } = resolveTargets(shownTargets, contacts);
    const including = withPhotos && attachments.length > 0;
    const failures: string[] = [];
    if (callsigns.length && !sendReason)
      try {
        if (including) {
          const files = await Promise.all(attachments.map(loadAttachment));
          await sendItemWithFiles(sent, files, sender, callsigns);
        } else sendItem(sent, callsigns);
      } catch (err) {
        failures.push(`Not sent to ${callsigns.join(", ")}: ${messageOf(err)}`);
      }
    for (const feed of feeds)
      try {
        if (clientUid)
          await addToFeed({ items: [sent], attachments, missions, clientUid }, feed, including);
      } catch (err) {
        failures.push(`Not added to ${feed}: ${messageOf(err)}`);
      }
    if (log)
      try {
        const concluded = conclusion.trim() === CONCLUSION_PREFIX.trim() ? "" : conclusion.trim();
        await logObservation(sent, concluded);
      } catch (err) {
        failures.push(`Not logged: ${messageOf(err)}`);
      }
    setBusy(false);
    if (failures.length) setError(failures.join(". "));
    else onHandled();
  };

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || isTyping(e.target)) return;
      // Only from this view or the map: not from item details open beside it.
      const here = e.target === document.body || form.current?.contains(e.target as Node);
      if (!here || (e.target instanceof Element && e.target.closest("button"))) return;
      e.preventDefault();
      void finish();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  });

  return (
    <form
      ref={form}
      className="tak-process"
      onSubmit={(e) => {
        e.preventDefault();
        void finish();
      }}
    >
      <Group gap="xs" wrap="nowrap" px={4} pb="xs">
        <ActionIcon variant="subtle" color="gray" aria-label="Back to Updates" onClick={onBack}>
          <IconArrowLeft size={16} />
        </ActionIcon>
        <Stack gap={0}>
          <Text fz="xs" c="dimmed">
            Updates · {place.at} of {place.of}
          </Text>
          <Text fw={600}>Process observation</Text>
        </Stack>
      </Group>
      <ScrollArea style={{ flex: 1 }}>
        <Stack gap="sm" px={4} pb="sm">
          <Group gap="xs" wrap="nowrap">
            {sidc && <img alt="" src={symbolUrl(sidc, 22)} className="tak-process-symbol" />}
            <Stack gap={0} style={{ minWidth: 0 }}>
              <Text fw={600} truncate>
                {labelOf(item)}
              </Text>
              <Text fz="xs" c="dimmed" truncate>
                {[by && `by ${by}`, formatAge(now - item.time), distance]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </Stack>
          </Group>
          <div className="tak-process-evidence">
            <Text fz="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {observerText(initial.remarks) || "No remarks."}
            </Text>
            {photos.length > 0 && (
              <div className="tak-process-photos">
                {photos.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <Image src={url} alt={`Photo of ${labelOf(item)}`} radius="sm" fit="cover" />
                  </a>
                ))}
              </div>
            )}
            <Text fz="xs" c="dimmed">
              {by ? `${by}'s remarks` : "The observer's remarks"}
            </Text>
          </div>
          {readOnlyReason && (
            <Text fz="xs" c="warning">
              Can't change it: {readOnlyReason}.
            </Text>
          )}

          <SectionHeading>1 Verify</SectionHeading>
          {retypable && (
            <SegmentedControl
              size="xs"
              fullWidth
              aria-label="Affiliation"
              data={Object.entries(AFFILIATIONS).map(([value, a]) => ({ value, label: a.label }))}
              value={affiliation ?? ""}
              onChange={setAffiliation}
            />
          )}
          {retypable && symbol && (
            <Group gap="xs" wrap="nowrap">
              <img alt="" src={symbolUrl(symbol.sidc, 18)} />
              <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                <Text fz="sm" fw={600} truncate>
                  {symbolName}
                </Text>
                {symbolName !== initial.type && (
                  <Text fz="xs" c="dimmed" truncate>
                    was: {initial.type}
                  </Text>
                )}
              </Stack>
              <Button size="xs" variant="default" onClick={openPicker}>
                Change…
              </Button>
            </Group>
          )}
          <TextInput
            size="xs"
            label="Name"
            description="A leading underscore marks it as processed by HQ."
            inputWrapperOrder={["label", "input", "description"]}
            value={name}
            disabled={!editable}
            onChange={(e) => setName(e.currentTarget.value)}
          />

          <SectionHeading>2 Conclude</SectionHeading>
          <Textarea
            size="xs"
            aria-label="HQ conclusion"
            description={`Added under the observer's remarks.${isMobile ? "" : " Ctrl+Enter saves."}`}
            inputWrapperOrder={["input", "description"]}
            autosize
            minRows={2}
            maxRows={6}
            value={conclusion}
            disabled={!editable}
            data-autofocus
            onChange={(e) => setConclusion(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                form.current?.requestSubmit();
              }
            }}
          />

          <SectionHeading>3 Forward</SectionHeading>
          {!canForward ? (
            <Text fz="xs" c="dimmed">
              {planActive
                ? "Changes go into the active plan: switch to Live to forward."
                : "No callsign: open BattleLog from the deploy app to forward."}
            </Text>
          ) : (
            <Group gap={6} role="group" aria-label="Forward to">
              {writableFeeds.map((f) => {
                const value = feedValue(f.name);
                const on = shownTargets.includes(value);
                return (
                  <Button
                    key={value}
                    size="compact-xs"
                    variant={on ? "light" : "default"}
                    aria-pressed={on}
                    leftSection={on ? <IconCheck size={14} /> : undefined}
                    onClick={() => toggle(value)}
                  >
                    {f.name}
                  </Button>
                );
              })}
              {contactValues.map((value) => (
                <Button
                  key={value}
                  size="compact-xs"
                  variant="light"
                  aria-pressed
                  leftSection={<IconCheck size={14} />}
                  onClick={() => toggle(value)}
                >
                  {labelOfValue(value)}
                </Button>
              ))}
              <Popover position="bottom-start" withinPortal trapFocus>
                <Popover.Target>
                  <Button
                    size="compact-xs"
                    variant="default"
                    leftSection={<IconPlus size={14} />}
                    disabled={!!sendReason}
                    title={sendReason}
                  >
                    Add
                  </Button>
                </Popover.Target>
                <Popover.Dropdown>
                  <MultiSelect
                    size="xs"
                    w={260}
                    aria-label="People, roles and teams"
                    placeholder="People, roles and teams"
                    data={contacts}
                    value={contactValues}
                    onChange={(values) =>
                      setTargets([...shownTargets.filter((v) => v.startsWith("feed:")), ...values])
                    }
                    searchable
                    comboboxProps={{ withinPortal: false }}
                  />
                </Popover.Dropdown>
              </Popover>
            </Group>
          )}
          <Group gap="md">
            {attachments.length > 0 && canForward && (
              <Checkbox
                size="xs"
                label={`Include ${attachments.length} ${attachments.length === 1 ? "photo" : "photos"}`}
                checked={withPhotos}
                onChange={(e) => setWithPhotos(e.currentTarget.checked)}
              />
            )}
            <Checkbox
              size="xs"
              label="Log to BattleLog"
              checked={log}
              onChange={(e) => setLog(e.currentTarget.checked)}
            />
          </Group>
          {error && (
            <Text fz="xs" c="danger" role="alert">
              {error}
            </Text>
          )}
        </Stack>
      </ScrollArea>
      <PanelFooter>
        <Group className="tak-process-foot" gap="xs" wrap="nowrap">
          <Button
            size="xs"
            onClick={() => void finish()}
            loading={busy}
            leftSection={<IconSend size={14} />}
            rightSection={!isMobile && <Kbd size="xs">Enter</Kbd>}
          >
            {primaryLabel(shownTargets, hasNext)}
          </Button>
          <Button size="xs" variant="default" disabled={busy} onClick={onHandled}>
            Handled
          </Button>
          <Button size="xs" variant="subtle" color="gray" disabled={busy} onClick={onSkip}>
            Skip
          </Button>
        </Group>
      </PanelFooter>
      <Modal
        opened={choosing}
        onClose={() => setChoosing(false)}
        title="Change symbol"
        size="lg"
        centered
      >
        <Stack gap="sm">
          <MarkPalette value={pickerDraft} onPick={setPickerDraft} only2525 />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setChoosing(false)}>
              Cancel
            </Button>
            <Button size="xs" disabled={!pickerDraft} onClick={() => applyPicked(pickerDraft)}>
              Use symbol
            </Button>
          </Group>
        </Stack>
      </Modal>
    </form>
  );
};
