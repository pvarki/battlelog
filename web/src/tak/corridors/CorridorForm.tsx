import {
  ActionIcon,
  Alert,
  Button,
  ColorSwatch,
  Fieldset,
  Group,
  Input,
  Modal,
  Radio,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { DateTimePicker } from "@mantine/dates";
import { notifications } from "@mantine/notifications";
import { IconPlus, IconX } from "@tabler/icons-react";
import dayjs from "dayjs";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { useNow } from "../../use-now.ts";
import { writtenMod } from "../corridor-stamp.ts";
import type { Position, TakItem } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { labelOf } from "../items.ts";
import { type MissionsState, refreshMissions } from "../missions/store.ts";
import { canWriteAs, loadSubscription, useSubscriptions } from "../missions/writes.ts";
import { CORRIDOR_TYPES, type CorridorType, MAX_PERIODS } from "../protocol/corridor-card.ts";
import type { useTakWrites } from "../use-tak-writes.ts";
import {
  browserZone,
  checkDraft,
  type CorridorDraft,
  defaultFeed,
  type DraftErrors,
  draftOfCorridor,
  newDraft,
  parseTime,
} from "./draft.ts";
import {
  changesVersion,
  CORRIDOR_COLOR,
  CORRIDOR_TYPE_LABEL,
  type CorridorFields,
  needsReplacing,
} from "./events.ts";
import { cornersOf } from "./held.ts";
import { notifyMissingFeeds } from "./MissingFeeds.tsx";
import { feedsHolding } from "./send.ts";
import { unitLabel, useUnits } from "./units.ts";
import { UnitsNote } from "./UnitsNote.tsx";
import { useSendCorridor } from "./use-send-corridor.ts";

/** The feed the last new corridor went to, which the Drones drawer lists even when it isn't shown. */
export const LAST_FEED_KEY = "battlelog.tak.corridorFeed";

/** What the form needs from the workspace, whatever it was opened for. */
export type CorridorContext = {
  sender: Sender;
  clientUid: string | undefined;
  /** Every name on the map, so a new corridor gets a free one. */
  names: string[];
  missions: MissionsState;
  /** The plan corridors go into; undefined = Live. */
  planName: string | undefined;
  /** Why nothing can be sent now, or undefined when it can. */
  disabledReason: string | undefined;
  /** The item as it is now: others may change it while the form is open. */
  currentItem: (uid: string) => TakItem | undefined;
  /** Whether TAK has the item, live or in a feed, rather than only the active plan. */
  onTak: (uid: string) => boolean;
} & Pick<ReturnType<typeof useTakWrites>, "submitAll" | "forget">;

type Props = CorridorContext & {
  /** The outline just drawn, or the corridor to change. */
  subject: { points: Position[] } | { item: TakItem; reopen?: boolean };
  onClose: () => void;
  /** Hears the name and type as they are chosen, so the map can show them. */
  onLook?: (look: Pick<CorridorFields, "name" | "type">) => void;
};

type Field = keyof DraftErrors;

// How long TAK gets to say what this user may do in a feed before the form stops waiting.
const FEED_WAIT_MS = 15_000;

/** Which of these feeds this user may add to, and which TAK hasn't answered about yet. */
const useFeedAccess = (feeds: string[], clientUid: string | undefined) => {
  const subscriptions = useSubscriptions();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [round, setRound] = useState(0);
  const key = feeds.join("\n");
  // The round and feeds whose wait ran out; another round, or other feeds, wait afresh.
  const [lateFor, setLateFor] = useState<string>();
  const asking = `${round}\n${key}`;
  useEffect(() => {
    if (!clientUid || !key) return;
    let current = true;
    for (const feed of key.split("\n")) {
      // One that can't be asked about counts as one that can't be written.
      void loadSubscription(feed, clientUid)
        .catch(() => undefined)
        .then(() => current && setAnswered((before) => new Set(before).add(feed)));
    }
    const timer = setTimeout(() => setLateFor(`${round}\n${key}`), FEED_WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, clientUid, round]);
  return {
    writable: feeds.filter((feed) => {
      const subscription = subscriptions.get(feed);
      return !!subscription && canWriteAs(subscription.role);
    }),
    pending: feeds.filter((feed) => !answered.has(feed)),
    /** TAK hasn't answered in time: the form says so instead of waiting on. */
    late: lateFor === asking,
    retry: () => setRound((r) => r + 1),
  };
};

/**
 * The form a corridor can't be sent without: a new one over the outline just drawn, or an existing
 * one to edit, replace or reopen. Stays open until TAK confirms.
 */
export const CorridorForm = ({
  subject,
  onClose,
  onLook,
  sender,
  clientUid,
  names,
  missions,
  planName,
  disabledReason,
  currentItem,
  onTak,
  submitAll,
  forget,
}: Props) => {
  // Any plan name, even an empty one, means the change is only staged.
  const staged = planName !== undefined;
  // As opened: ending the old corridor, or someone else's change, must not swap the form's subject.
  const [opened] = useState("item" in subject ? subject.item : undefined);
  const reopen = "item" in subject && !!subject.reopen;
  const [lastUnit, setLastUnit] = useStoredSetting({
    key: "battlelog.tak.corridorUnit",
    defaultValue: "",
    getInitialValueInEffect: false,
  });
  const [lastFeed, setLastFeed] = useStoredSetting({
    key: LAST_FEED_KEY,
    defaultValue: "",
    getInitialValueInEffect: false,
  });
  const now = useNow(15_000);
  const [typed, setTyped] = useState<CorridorDraft>(() =>
    opened
      ? draftOfCorridor(opened, now, reopen)
      : newDraft({
          names,
          lastUnit: lastUnit || undefined,
          now,
          zone: browserZone(),
        }),
  );
  // An existing corridor's fields were all filled in once: what's wrong with them shows at once.
  const [touched, setTouched] = useState<ReadonlySet<Field>>(
    new Set<Field>(opened ? ["name", "unit", "from", "until", "periods", "height"] : []),
  );
  const touch = (...fields: Field[]) =>
    setTouched((before) =>
      fields.every((f) => before.has(f)) ? before : new Set([...before, ...fields]),
    );
  const change = (patch: Partial<CorridorDraft>) => setTyped((before) => ({ ...before, ...patch }));

  const {
    units,
    failed: unitsFailed,
    refused: unitsRefused,
    damaged: unitsDamaged,
    storedAt: unitsStoredAt,
    builtIn: unitsBuiltIn,
    retry: retryUnits,
  } = useUnits();
  const { send, sending, problem, endedOld, leaveAsk } = useSendCorridor({
    sender,
    clientUid,
    submitAll,
    forget,
  });

  const current = opened && currentItem(opened.uid);
  const item = current?.corridor ? current : undefined;

  // The copy the fields were filled from, and a later one the user chose to send over.
  const [basis, setBasis] = useState(opened?.corridor?.mod);
  const [overruled, setOverruled] = useState<number>();
  const heldMod = item?.corridor?.mod;
  // Someone else changed it since: sending the fields as they are would undo their change.
  const changedBy =
    item?.corridor &&
    !endedOld &&
    heldMod !== basis &&
    heldMod !== overruled &&
    heldMod !== writtenMod(item.uid)
      ? item.corridor.by
      : undefined;
  const loadNewer = () => {
    if (!item) return;
    setTyped(draftOfCorridor(item, now, reopen));
    setBasis(item.corridor?.mod);
  };
  const points = "points" in subject ? subject.points : cornersOf(item ?? subject.item);

  const {
    writable,
    pending,
    late,
    retry: retryFeeds,
  } = useFeedAccess(
    (missions.missions ?? []).map((m) => m.name),
    clientUid,
  );
  const holding = opened ? feedsHolding(missions.missions ?? [], opened.uid) : [];
  const unwritable = holding.filter((feed) => !writable.includes(feed) && !pending.includes(feed));
  const needsFeed = !staged && holding.length === 0;
  // Roles arrive one by one: UAV isn't preselected while the last feed used may still turn up.
  const preselected =
    pending.includes(lastFeed) && !late ? undefined : defaultFeed(writable, lastFeed);
  const unanswered = holding.filter((f) => pending.includes(f));
  const noAnswer = `TAK hasn't said whether you can add to ${unanswered.join(", ")}.`;
  const feed = typed.feed === undefined ? preselected : writable.find((f) => f === typed.feed);
  const draft = { ...typed, feed };

  // The pickers are in this browser's zone; say so when the daily hours are in another.
  const pickerZone = browserZone();
  const inZone = (label: string) =>
    draft.daily && draft.zone !== pickerZone ? `${label} (${pickerZone})` : label;

  const heldUnit = opened?.corridor?.unit;
  const check = (at: number) => checkDraft(draft, { points, now: at, units, heldUnit, needsFeed });
  const { fields, errors } = check(now);
  const shown = (field: Field) => (touched.has(field) ? errors[field] : undefined);

  // What the notices go by, before the rest is valid.
  const kind = {
    type: draft.type,
    daily: draft.daily ? { periods: [], zone: draft.zone } : undefined,
  };
  const before = item?.corridor ?? opened?.corridor;
  // A draft no phone has ever had has nothing to end: any change to it is an ordinary edit.
  const unsent = !!item?.draft && !onTak(item.uid);
  const replacing = !endedOld && !unsent && !!before && needsReplacing(before, kind);
  const noUndo = !endedOld && !unsent && !!before && changesVersion(before, kind);
  const blocked =
    disabledReason ??
    (opened && !item && !endedOld
      ? "This corridor was deleted on TAK while the form was open."
      : staged
        ? undefined
        : unanswered.length > 0
          ? late
            ? noAnswer
            : "Checking the corridor's feeds…"
          : replacing && unwritable.length > 0
            ? `You can't add to ${unwritable.join(", ")}. Phones on that feed would lose this corridor and not get the new one.`
            : undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a changed look is news
  useEffect(
    () => onLook?.({ name: draft.name.trim(), type: draft.type }),
    [draft.name, draft.type, onLook],
  );

  const form = useRef<HTMLFormElement>(null);
  const submit = async (overrule = false) => {
    // The clock has moved since the last render.
    const ready = check(Date.now()).fields;
    if (!ready || !units || blocked || (changedBy && !overrule)) return;
    // Disabling the fields drops the focus to the page, where keys are map shortcuts.
    form.current?.focus();
    const feeds = staged
      ? []
      : holding.length > 0
        ? holding.filter((f) => writable.includes(f))
        : draft.feed
          ? [draft.feed]
          : [];
    const sent = await send({
      fields: ready,
      points,
      item,
      unsent,
      feeds,
      units,
      staged,
    });
    if (!sent) return;
    if (!opened) {
      setLastUnit(ready.unit);
      if (!staged && draft.feed) setLastFeed(draft.feed);
    }
    const missing = sent.missingFeeds;
    const added = feeds.filter((f) => !missing.includes(f));
    if (missing.length > 0 && clientUid)
      notifyMissingFeeds({
        uid: sent.uid,
        name: ready.name,
        feeds: missing,
        clientUid,
        edited: sent.edited,
      });
    else if (missing.length > 0)
      // Without a client uid there is nothing to retry with.
      notifications.show({
        color: "warning",
        message: `${ready.name} sent to TAK but not added to ${missing.join(", ")}`,
      });
    else if (!staged)
      notifications.show({
        color: "success",
        message: `${ready.name} sent to TAK${!sent.edited && added.length > 0 ? ` and added to ${added.join(", ")}` : ""}`,
      });
    onClose();
  };

  // With the old one ended, or what was sent not confirmed, leaving could leave no corridor open, or
  // one on TAK in no feed.
  const [askLeave, setAskLeave] = useState(false);
  const leave = () => {
    if (sending) return;
    if (leaveAsk) setAskLeave(true);
    else onClose();
  };

  const unitsProblem = unitsFailed
    ? unitsRefused
      ? "TAK refused to share the unit list"
      : "Units couldn't be loaded"
    : undefined;
  const unitOptions = (units ?? []).map((u) => ({ value: u.id, label: u.path }));
  if (heldUnit && !units?.some((u) => u.id === heldUnit))
    unitOptions.unshift({ value: heldUnit, label: unitLabel(units, heldUnit) });

  return (
    <Modal
      opened
      onClose={leave}
      title={opened ? `${reopen ? "Reopen" : "Edit"} ${labelOf(opened)}` : "New corridor"}
      // A stray click must not throw away the drawing and everything typed.
      closeOnClickOutside={false}
      centered
    >
      <form
        ref={form}
        tabIndex={-1}
        style={{ outline: "none" }}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Fieldset variant="unstyled" disabled={sending}>
          <Stack gap="sm">
            {errors.area && (
              <Alert color="danger" variant="light" p="xs" role="alert">
                {errors.area}
              </Alert>
            )}
            <TextInput
              size="xs"
              label="Name"
              required
              value={draft.name}
              error={shown("name")}
              onChange={(e) => {
                change({ name: e.currentTarget.value });
                touch("name");
              }}
              onBlur={() => touch("name")}
              data-autofocus
            />
            <Radio.Group
              size="xs"
              label="Type"
              value={draft.type}
              onChange={(type) => change({ type: type as CorridorType })}
            >
              <Group gap="md" mt={4}>
                {CORRIDOR_TYPES.map((type) => (
                  <Radio
                    key={type}
                    size="xs"
                    value={type}
                    // Air only for now; a corridor a phone made of another type keeps it.
                    disabled={type !== "air"}
                    label={
                      <Group component="span" gap={6} wrap="nowrap">
                        <ColorSwatch component="span" size={10} color={CORRIDOR_COLOR[type]} />
                        {CORRIDOR_TYPE_LABEL[type]}
                      </Group>
                    }
                  />
                ))}
              </Group>
            </Radio.Group>
            {draft.type === "air" && (
              <TextInput
                size="xs"
                label="Height (m)"
                description="ATAK phones don't show it, and an edit on a phone clears it."
                inputMode="numeric"
                placeholder="None"
                value={draft.height}
                error={shown("height")}
                onChange={(e) => {
                  change({ height: e.currentTarget.value });
                  touch("height");
                }}
                onBlur={() => touch("height")}
              />
            )}
            <div>
              <Select
                size="xs"
                label="For unit"
                required
                placeholder={units ? "Choose a unit" : unitsProblem ? "" : "Loading units…"}
                data={unitOptions}
                value={draft.unit ?? null}
                error={unitsProblem ?? (units && shown("unit"))}
                disabled={!units}
                onChange={(unit) => {
                  change({ unit: unit ?? undefined });
                  touch("unit");
                }}
                onBlur={() => touch("unit")}
                allowDeselect={false}
                searchable
                nothingFoundMessage="No unit by that name"
                comboboxProps={{ withinPortal: true }}
              />
              <UnitsNote
                storedAt={unitsStoredAt}
                builtIn={unitsBuiltIn}
                refused={unitsRefused}
                damaged={unitsDamaged}
              />
              {unitsProblem && <RetryButton what="loading units" onClick={retryUnits} />}
            </div>
            <Group grow align="flex-start" gap="xs">
              {(
                [
                  ["from", "Valid from"],
                  ["until", "Until"],
                ] as const
              ).map(([field, label]) => (
                <DateTimePicker
                  key={field}
                  size="xs"
                  label={inZone(label)}
                  required
                  valueFormat="DD.MM.YYYY HHmm"
                  timePickerProps={{ format: "24h" }}
                  value={draft[field] ? dayjs(draft[field]).format("YYYY-MM-DD HH:mm:ss") : null}
                  error={shown(field)}
                  onChange={(next) => {
                    change({ [field]: next ? dayjs(next).toDate() : undefined });
                    // Either end can make the other wrong.
                    touch("from", "until");
                  }}
                  onBlur={() => touch(field)}
                />
              ))}
            </Group>
            <DailyHoursFields
              draft={draft}
              error={shown("periods")}
              onChange={change}
              onTouched={() => touch("periods")}
            />
            {!staged &&
              (holding.length > 0 ? (
                <TextInput
                  size="xs"
                  label="Feed"
                  description={
                    unwritable.length > 0 && !replacing
                      ? `You can't add to ${unwritable.join(", ")}, so this change may not reach people who follow only that feed.`
                      : "Move it between feeds in Data Sync."
                  }
                  value={holding.join(", ")}
                  readOnly
                />
              ) : (
                <div>
                  <Select
                    size="xs"
                    label="Feed"
                    required
                    placeholder={
                      writable.length > 0
                        ? "Choose a feed"
                        : missions.missions === null && missions.listFailed
                          ? ""
                          : missions.missions === null || (pending.length > 0 && !late)
                            ? "Loading feeds…"
                            : "No feeds you can add to"
                    }
                    description={
                      missions.missions && pending.length === 0 && writable.length === 0
                        ? "Subscribe to a feed in Data Sync first."
                        : undefined
                    }
                    data={writable}
                    value={draft.feed ?? null}
                    error={
                      missions.missions === null && missions.listFailed
                        ? "Feeds couldn't be loaded"
                        : shown("feed")
                    }
                    onChange={(next) => {
                      change({ feed: next ?? undefined });
                      touch("feed");
                    }}
                    onBlur={() => touch("feed")}
                    allowDeselect={false}
                    searchable
                    comboboxProps={{ withinPortal: true }}
                  />
                  {missions.missions === null && missions.listFailed && (
                    <RetryButton
                      what="loading feeds"
                      onClick={() => void refreshMissions().catch(() => undefined)}
                    />
                  )}
                </div>
              ))}
            {replacing && (
              <Notice>
                Phones will see this as a new corridor. Drone missions already planned in the old
                one stay linked to it.
              </Notice>
            )}
            {noUndo && <Notice>This can't be undone.</Notice>}
            {problem && (
              <Alert color="danger" variant="light" p="xs" role="alert">
                {problem}
              </Alert>
            )}
            {changedBy && (
              <Alert color="warning" variant="light" p="xs" role="status">
                <Text fz="xs">
                  Changed on TAK by {changedBy} while this was open. Sending yours would undo their
                  change.
                </Text>
                <Group gap="xs" mt={6}>
                  <Button size="compact-xs" variant="default" onClick={loadNewer}>
                    Load the new version
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="default"
                    disabled={!fields || !!blocked}
                    onClick={() => {
                      setOverruled(heldMod);
                      void submit(true);
                    }}
                  >
                    Send mine anyway
                  </Button>
                </Group>
              </Alert>
            )}
            {blocked && (
              <div>
                <Text fz="xs" c="warning.4" role="status">
                  {blocked}
                </Text>
                {blocked === noAnswer && <RetryButton what="checking feeds" onClick={retryFeeds} />}
              </div>
            )}
            <Group justify="flex-end" gap="xs">
              <Button size="xs" variant="default" onClick={leave} disabled={sending}>
                Cancel
              </Button>
              <Button
                size="xs"
                type="submit"
                loading={sending}
                disabled={!fields || !!blocked || !!changedBy}
              >
                {problem ? "Retry" : staged ? `Add to ${planName}` : "Send"}
              </Button>
            </Group>
          </Stack>
        </Fieldset>
      </form>
      <ConfirmDialog
        opened={askLeave && !!leaveAsk}
        onClose={() => setAskLeave(false)}
        title={leaveAsk?.title ?? ""}
        confirmLabel="Leave"
        onConfirm={onClose}
      >
        {leaveAsk?.text}
      </ConfirmDialog>
    </Modal>
  );
};

const Notice = ({ children }: { children: ReactNode }) => (
  <Alert color="warning" variant="light" p="xs">
    {children}
  </Alert>
);

const RetryButton = ({ what, onClick }: { what: string; onClick: () => void }) => (
  <Button size="compact-xs" variant="default" mt={4} aria-label={`Retry ${what}`} onClick={onClick}>
    Retry
  </Button>
);

/** All the time, or periods in the draft's own zone. */
const DailyHoursFields = ({
  draft,
  error,
  onChange,
  onTouched,
}: {
  draft: CorridorDraft;
  error: string | undefined;
  onChange: (patch: Partial<CorridorDraft>) => void;
  onTouched: () => void;
}) => {
  const id = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const { periods } = draft;
  const setPeriod = (index: number, patch: Partial<CorridorDraft["periods"][number]>) =>
    onChange({ periods: periods.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  // With every time readable, the fault lies between the periods: mark them all.
  const allRead = periods.every((p) => [p.from, p.to].every((t) => parseTime(t) !== undefined));
  return (
    <Stack gap={6}>
      <Radio.Group
        size="xs"
        label="Open"
        value={draft.daily ? "daily" : "always"}
        onChange={(value) =>
          onChange({
            daily: value === "daily",
            periods: periods.length > 0 ? periods : [{ from: "", to: "" }],
          })
        }
      >
        <Group gap="md" mt={4}>
          <Radio size="xs" value="always" label="All the time" />
          <Radio size="xs" value="daily" label="Daily hours" />
        </Group>
      </Radio.Group>
      {draft.daily && (
        <Stack
          gap={6}
          role="group"
          aria-label="Daily hours"
          aria-describedby={`${id}-error ${id}-zone`}
          onBlur={(e) => {
            // Moving on to the same period's end isn't leaving it unfinished.
            if (!e.currentTarget.contains(e.relatedTarget)) onTouched();
          }}
        >
          <Group gap="sm">
            {periods.map((period, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a period is only its place in the list
              <Group key={i} gap={4} wrap="nowrap">
                {(["from", "to"] as const).map((end) => (
                  <Group key={end} gap={4} wrap="nowrap">
                    {end === "to" && <Text fz="xs">–</Text>}
                    <Input
                      size="xs"
                      w={56}
                      inputMode="numeric"
                      maxLength={5}
                      placeholder={end === "from" ? "0600" : "1000"}
                      aria-label={`Period ${i + 1} ${end === "from" ? "opens" : "closes"}`}
                      error={!!error && (allRead || parseTime(period[end]) === undefined)}
                      // Mantine's input drops aria-describedby outside a wrapper of its own.
                      aria-errormessage={error ? `${id}-error` : undefined}
                      value={period[end]}
                      onChange={(e) => setPeriod(i, { [end]: e.currentTarget.value })}
                    />
                  </Group>
                ))}
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  aria-label={`Remove period ${i + 1}`}
                  onClick={() => {
                    onChange({ periods: periods.filter((_, j) => j !== i) });
                    onTouched();
                    addButton.current?.focus();
                  }}
                >
                  <IconX size={16} />
                </ActionIcon>
              </Group>
            ))}
            <Button
              ref={addButton}
              size="compact-xs"
              variant="default"
              leftSection={<IconPlus size={14} />}
              disabled={periods.length >= MAX_PERIODS}
              onClick={() => onChange({ periods: [...periods, { from: "", to: "" }] })}
            >
              Add period
            </Button>
          </Group>
          {error && (
            <Input.Error id={`${id}-error`} size="xs">
              {error}
            </Input.Error>
          )}
          <Text id={`${id}-zone`} fz="xs" c="dimmed">
            Times in {draft.zone}
          </Text>
        </Stack>
      )}
    </Stack>
  );
};
