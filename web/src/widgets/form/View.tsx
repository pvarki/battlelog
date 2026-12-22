import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Group,
  Input,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  Radio,
  Select,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { DateTimePicker } from "@mantine/dates";
import { notifications } from "@mantine/notifications";
import { IconCurrentLocation, IconMapPin } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { api, type EventResponse } from "../../api.ts";
import { Placeholder } from "../../components/Placeholder.tsx";
import { EditingContext } from "../../dashboard/editing-context.ts";
import { pointToDone } from "../../dashboard/panel-state.ts";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { matchesEventFilter, queryFor } from "../../event-binding/filter.ts";
import { eventLabel } from "../../event-binding/paths.ts";
import { queryFilter } from "../../event-binding/query.ts";
import { CREDIBILITY, RELIABILITY } from "../../events/admiralty.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { answerPick, canPick, requestPick } from "../../map-pick.ts";
import { useTakSession } from "../../tak/connect.ts";
import type { TakItem } from "../../tak/cot.ts";
import { anchorOf, hasPosition, labelOf } from "../../tak/items.ts";
import { parseTakLink, type TakLink, takLinkOf } from "../../tak/links.ts";
import { mgrsAt } from "../../tak/mgrs.ts";
import { useTakItems } from "../../tak/session.ts";
import { useIsMobile } from "../../viewport.ts";
import { FormPrint } from "./Print.tsx";
import {
  buildEvent,
  buildPatch,
  datetimeLocalValue,
  type EventReference,
  type EventSelect,
  eventToValues,
  fieldLabel,
  type FormConfig,
  formEventType,
  type FormValues,
  invalidMgrs,
  isMgrsField,
  isReference,
  MGRS_INVALID,
  missingRequired,
  type PendingWriteBack,
  pendingWriteBacks,
  takPickValues,
  unshownValues,
  type VisibleField,
  writeBackData,
} from "./widget.ts";

type Status = "idle" | "sending" | "sent" | "saved" | "error";

const dashboardRoute = getRouteApi("/d/$dashboardId");

// Only a form whose pick finds no map on screen pays for loading one.
const TakMapView = lazy(() =>
  import("../../tak/TakMapView.tsx").then((m) => ({ default: m.TakMapView })),
);
const PICKER_CONTROLS = new Set(["search", "layers", "zoom", "status"] as const);

const toMicroDegrees = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/**
 * Sets the rules' fields on the picked event, merged into its current data
 * with `baseId`; one retry on a 409 (someone saved it in between). Returns
 * whether it landed.
 */
const applyWriteBack = async (
  { target, rules }: PendingWriteBack,
  submitted: EventReference,
): Promise<boolean> => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await api.events[":eventId"].$get({ param: { eventId: target.eventId } });
    if (head.status !== 200) return false;
    const row = await head.json();
    const res = await api.events[":eventId"].$patch({
      param: { eventId: target.eventId },
      json: { data: writeBackData(row.data, rules, submitted), baseId: row.id },
    });
    if (res.ok) return true;
    if (res.status !== 409) return false;
  }
  return false;
};

import { readImages } from "../../media/images.ts";
import { ImageEditor } from "../../media/Images.tsx";
import { ImageStrip } from "../../media/ImageViewer.tsx";

const FormView = ({ config, onConfigure }: WidgetViewProps<FormConfig>) => {
  const editingView = useContext(EditingContext);
  const [uploads, setUploads] = useState(0);
  const [values, setValues] = useState<FormValues>({});
  const [status, setStatus] = useState<Status>("idle");
  const [problem, setProblem] = useState("");
  /** Per field id: the error it shows ("Required", "Invalid MGRS"). */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  /** The event being edited; null while composing a new one. */
  const [editing, setEditing] = useState<EventResponse | null>(null);
  /** Unresolved write-backs per saved submission, kept until retried successfully or dismissed. */
  const [failedWriteBacks, setFailedWriteBacks] = useState<
    { pending: PendingWriteBack[]; submitted: EventReference }[]
  >([]);
  /** A selected event held back because loading it would discard unsaved input. */
  const [offered, setOffered] = useState<EventResponse | null>(null);
  /** TAK item fields the user picked in, which the map selection no longer fills. */
  const [takTouched, setTakTouched] = useState<string[]>([]);
  const edits = useRef(0);
  /** Bumped whenever the form starts over, so a late save response can tell it's stale. */
  const generation = useRef(0);

  const { event: selectedId, tak: selectedTak } = dashboardRoute.useSearch();
  const selection = { selectedId, editingId: editing?.eventId, offered };
  const latestSelection = useRef(selection);
  latestSelection.current = selection;
  const navigate = dashboardRoute.useNavigate();
  const clearSelection = () =>
    navigate({ search: (prev) => ({ ...prev, event: undefined }), replace: true });

  /** The field waiting for a map click; `inModal` when no map on screen could take it. */
  const [picking, setPicking] = useState<{ fieldId: string; inModal: boolean }>();
  const withdrawPick = useRef<() => void>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      withdrawPick.current?.();
      withdrawPick.current = undefined;
    };
  }, []);

  const stopPicking = () => {
    withdrawPick.current?.();
    withdrawPick.current = undefined;
    setPicking(undefined);
  };

  const startOver = (event: EventResponse | null) => {
    generation.current++;
    stopPicking();
    setEditing(event);
    setValues(event ? eventToValues(config, event) : {});
    setOffered(null);
    setFieldErrors({});
    setTakTouched([]);
    setProblem("");
    setStatus("idle");
    edits.current = 0;
  };

  const loadSelection = useEffectEvent(startOver);
  const eventType = formEventType(config);
  useEffect(() => {
    setOffered(null);
    if (!config.allowEdit || !selectedId || selectedId === latestSelection.current.editingId)
      return;
    let alive = true;
    void (async () => {
      try {
        const res = await api.events[":eventId"].$get({ param: { eventId: selectedId } });
        if (!alive || res.status !== 200) return;
        const event = await res.json();
        if (!alive || event.type !== eventType) return;
        if (edits.current || withdrawPick.current) setOffered(event);
        else loadSelection(event);
      } catch {
        if (!alive) return;
        setStatus("error");
        setProblem("Could not load the selected event");
      }
    })();
    return () => {
      alive = false;
    };
  }, [selectedId, eventType, config.allowEdit]);

  /** Typing into a flagged field clears its error immediately. */
  const clearError = (id: string) =>
    setFieldErrors((errors) =>
      id in errors ? Object.fromEntries(Object.entries(errors).filter(([x]) => x !== id)) : errors,
    );

  const set = (id: string, v: unknown) => {
    edits.current++;
    setValues((prev) => ({ ...prev, [id]: v }));
    clearError(id);
  };

  const pickOnMap = (field: VisibleField) => {
    const again = picking?.fieldId === field.id;
    stopPicking();
    if (again) return;
    const started = generation.current;
    const inModal = !canPick();
    withdrawPick.current = requestPick({
      label: fieldLabel(field),
      onPick: ([lng, lat]) => {
        if (generation.current !== started) return;
        stopPicking();
        if (!isMgrsField(field)) {
          set(field.id, { lat: toMicroDegrees(lat), lng: toMicroDegrees(lng) });
          return;
        }
        // 1 m precision, written as readMgrs normalises typed MGRS.
        const mgrs = mgrsAt({ lat, lng });
        if (mgrs) set(field.id, mgrs);
        else notifications.show({ color: "danger", message: "No MGRS reference there" });
      },
      onCancel: stopPicking,
    });
    setPicking({ fieldId: field.id, inModal });
  };

  const locateMe = () => {
    if (!navigator.geolocation) {
      notifications.show({ color: "danger", message: "This browser can't share your location" });
      return;
    }
    const request = withdrawPick.current;
    navigator.geolocation.getCurrentPosition(
      // A fix arriving after this pick ended mustn't answer the next one.
      ({ coords }) => {
        if (withdrawPick.current === request) answerPick([coords.longitude, coords.latitude]);
      },
      () => notifications.show({ color: "danger", message: "Could not get your location" }),
    );
  };

  /** A pick from the map selection doesn't count as input: it neither dirties the form nor sticks. */
  const pickTak = (field: VisibleField, item: TakItem | undefined, byUser: boolean) => {
    if (field.kind !== "data") return;
    if (byUser) {
      edits.current++;
      setTakTouched((ids) => [...ids, field.id]);
      clearError(field.id);
    }
    const anchor = item && hasPosition(item) ? anchorOf(item) : undefined;
    const point = anchor && { lat: anchor[1], lng: anchor[0] };
    const link = item && takLinkOf(item, Date.now());
    setValues((prev) => ({ ...prev, ...takPickValues(config, field, link, point) }));
  };

  const cancelEdit = () => {
    startOver(null);
    clearSelection();
  };

  const getLatest = async (eventId: string) => {
    try {
      const res = await api.events[":eventId"].$get({ param: { eventId } });
      return res.status === 200 ? await res.json() : null;
    } catch {
      return null;
    }
  };

  /** Bumped on Dismiss, so a retry still in flight can't bring dismissed failures back. */
  const dismissals = useRef(0);

  const runWriteBacks = async (pending: PendingWriteBack[], submitted: EventReference) => {
    const started = dismissals.current;
    const results = await Promise.all(
      pending.map((w) => applyWriteBack(w, submitted).catch(() => false)),
    );
    const failed = pending.filter((_, i) => !results[i]);
    if (dismissals.current !== started) return failed;
    setFailedWriteBacks((all) => [
      ...all.filter((f) => f.submitted.eventId !== submitted.eventId),
      ...(failed.length ? [{ pending: failed, submitted }] : []),
    ]);
    return failed;
  };

  useEffect(() => {
    if (status !== "sent" && status !== "saved") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  const submit = async () => {
    if (editingView) return pointToDone();
    if (uploads) return;
    const missing = missingRequired(config, values);
    const invalid = invalidMgrs(config, values);
    if (missing.length || invalid.length) {
      setStatus("error");
      setProblem(
        [
          missing.length ? `Required: ${missing.map((m) => m.label).join(", ")}` : "",
          invalid.length ? `${MGRS_INVALID}: ${invalid.map((m) => m.label).join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(". "),
      );
      setFieldErrors(
        Object.fromEntries([
          ...missing.map((m) => [m.id, "Required"]),
          ...invalid.map((m) => [m.id, MGRS_INVALID]),
        ]),
      );
      return;
    }
    setStatus("sending");
    setProblem("");
    setFieldErrors({});
    const started = generation.current;
    const submittedEdits = edits.current;
    const hasNewInput = () => edits.current !== submittedEdits || !!withdrawPick.current;
    try {
      const res = editing
        ? await api.events[":eventId"].$patch({
            param: { eventId: editing.eventId },
            json: { ...buildPatch(config, values, editing), baseId: editing.id },
          })
        : await api.events.$post({ json: buildEvent(config, values) });
      if (res.ok) {
        const saved = await res.json();
        const managed = "managedWriteBacks" in saved ? (saved.managedWriteBacks as string[][]) : [];
        const writeBacks = editing ? [] : pendingWriteBacks(config, values, managed);
        const failed = writeBacks.length
          ? await runWriteBacks(writeBacks, { eventId: saved.eventId, label: saved.header })
          : [];
        if (generation.current !== started) return;
        if (hasNewInput()) {
          // Keep the draft, but base the next PATCH on the version we just saved.
          if (editing) setEditing(saved);
          setStatus("idle");
          setProblem(
            editing
              ? "Saved the earlier version. Newer edits are pending."
              : "Sent. Newer input kept for the next report.",
          );
        } else {
          // A selection held back for unsaved input can now load.
          const { selectedId, offered } = latestSelection.current;
          const next = offered?.eventId === selectedId ? offered : null;
          startOver(next);
          // On mobile, switching to the feed unmounts this form before the next selection.
          if (mounted.current && editing && editing.eventId === selectedId) clearSelection();
          if (!next) setStatus(editing ? "saved" : "sent");
        }
        if (failed.length) {
          setStatus("error");
          setProblem(`Sent, but couldn't update ${failed.map((w) => w.label).join(", ")}`);
        }
      } else if (res.status === 409) {
        const conflict = await res.json();
        if (generation.current !== started) return;
        if (conflict.code === "rule_conflict" || !editing) {
          setStatus("error");
          setProblem(conflict.error);
          return;
        }
        const latest = hasNewInput() ? null : await getLatest(editing.eventId);
        if (generation.current !== started) return;
        const reloaded = latest && !hasNewInput();
        if (reloaded) startOver(latest);
        setStatus("error");
        setProblem(
          reloaded
            ? "Someone else changed this event — showing their version, re-apply your edit"
            : "Someone else changed this event — select it again",
        );
      } else {
        const details = await res.json().catch(() => null);
        if (generation.current !== started) return;
        setStatus("error");
        setProblem(details?.error || (editing ? "Save failed" : "Send failed"));
      }
    } catch {
      if (generation.current !== started) return;
      setStatus("error");
      setProblem("Send failed");
    }
  };

  const visible = config.fields.filter((f): f is VisibleField => f.kind !== "fixed");
  const unshown = editing ? unshownValues(config, values, editing) : [];

  const isMobile = useIsMobile();
  return (
    <>
      <FormPrint fields={config.fields} />
      <Modal
        opened={!!picking?.inModal}
        onClose={stopPicking}
        title="Pick a location"
        size="xl"
        fullScreen={isMobile}
      >
        <Stack gap="xs">
          <Button
            size="xs"
            variant="default"
            leftSection={<IconCurrentLocation size={14} />}
            style={{ alignSelf: "flex-start" }}
            onClick={locateMe}
          >
            Use my location
          </Button>
          <div style={{ height: "60vh" }}>
            <Suspense fallback={<Loader size="sm" />}>
              <TakMapView
                controls={PICKER_CONTROLS}
                panZoom
                select={false}
                cardActions={new Set()}
                centreOnSelection={false}
                answerPicks
              />
            </Suspense>
          </div>
        </Stack>
      </Modal>
      <Stack h="100%" gap="xs" p="xs" className="screen-only">
        {offered && (
          <Alert p="xs" title={`Event “${offered.header}” selected`}>
            <Text fz="xs">Load it? Your unsaved input will be lost.</Text>
            <Group gap="xs" mt="xs">
              <Button size="compact-xs" onClick={() => startOver(offered)}>
                Load
              </Button>
              <Button
                size="compact-xs"
                variant="default"
                onClick={() => {
                  setOffered(null);
                  clearSelection();
                }}
              >
                Keep my input
              </Button>
            </Group>
          </Alert>
        )}
        {editing && (
          <Text fz="xs" c="dimmed" truncate>
            Editing “{editing.header}”
          </Text>
        )}
        {failedWriteBacks.length > 0 && (
          <Alert p="xs" color="warning" title="Linked events not updated">
            {failedWriteBacks.map(({ pending, submitted }) => (
              <Text key={submitted.eventId} fz="xs">
                “{submitted.label}” was saved, but {pending.map((w) => w.label).join(", ")} couldn't
                be updated.
              </Text>
            ))}
            <Group gap="xs" mt="xs">
              <Button
                size="compact-xs"
                variant="default"
                onClick={async () => {
                  if (editingView) return pointToDone();
                  const results = await Promise.all(
                    failedWriteBacks.map((f) => runWriteBacks(f.pending, f.submitted)),
                  );
                  const stillFailing = results.some((failed) => failed.length);
                  setStatus(stillFailing ? "error" : "idle");
                  setProblem(stillFailing ? "Update failed again" : "");
                }}
              >
                Retry
              </Button>
              <Button
                size="compact-xs"
                variant="default"
                onClick={() => {
                  dismissals.current++;
                  setFailedWriteBacks([]);
                }}
              >
                Dismiss
              </Button>
            </Group>
          </Alert>
        )}
        <Stack gap="xs" style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          {visible.length === 0 ? (
            <Placeholder
              title="No fields yet"
              detail="A form needs at least one field before it can post an event."
              action={{ label: "Add fields", onClick: onConfigure }}
            />
          ) : (
            visible.map((f) => (
              <Stack key={`${editing?.eventId ?? "new"}-${f.id}`} gap={4}>
                <FieldInput
                  onBusy={(busy) => {
                    if (busy) edits.current++;
                    setUploads((n) => n + (busy ? 1 : -1));
                  }}
                  field={f}
                  value={values[f.id]}
                  error={fieldErrors[f.id]}
                  onChange={(v) => set(f.id, v)}
                  picking={picking?.fieldId === f.id}
                  onPickOnMap={() => pickOnMap(f)}
                  takPrefill={editing || takTouched.includes(f.id) ? undefined : selectedTak}
                  onTakPick={(item, byUser) => pickTak(f, item, byUser)}
                />
                <UnshownNote unshown={unshown.find((u) => u.id === f.id)} />
              </Stack>
            ))
          )}
        </Stack>
        <Group justify="space-between" wrap="nowrap">
          <Text
            c={status === "error" ? "danger.4" : "dimmed"}
            fz="xs"
            style={{ minWidth: 0 }}
            role="status"
          >
            {status === "sent" ? "Sent ✓" : status === "saved" ? "Saved ✓" : problem}
          </Text>
          <Group gap="xs" wrap="nowrap">
            {editing && (
              <Button size="xs" variant="default" onClick={cancelEdit}>
                Cancel
              </Button>
            )}
            <Button
              size="xs"
              onClick={submit}
              // Looks off but still takes the click, to say where Done is.
              data-disabled={editingView || undefined}
              loading={status === "sending"}
              disabled={visible.length === 0 || uploads > 0}
            >
              {editing ? "Save changes" : config.submitLabel?.trim() || "Submit"}
            </Button>
          </Group>
        </Group>
      </Stack>
    </>
  );
};

const FieldInput = ({
  field,
  value,
  error,
  onBusy,
  onChange,
  picking,
  onPickOnMap,
  takPrefill,
  onTakPick,
}: {
  field: VisibleField;
  onBusy: (busy: boolean) => void;
  value: unknown;
  error?: string;
  onChange: (v: unknown) => void;
  picking: boolean;
  onPickOnMap: () => void;
  /** The map's selected TAK item, for a TAK item input to fill itself from. */
  takPrefill: string | undefined;
  onTakPick: (item: TakItem | undefined, byUser: boolean) => void;
}) => {
  if (field.kind === "referenceImages") {
    return (
      <Stack gap={4}>
        <Text fz="xs" fw={600}>
          {fieldLabel(field)}
        </Text>
        {field.description && (
          <Text fz="xs" c="dimmed">
            {field.description}
          </Text>
        )}
        <ImageStrip items={field.images} maxHeight={180} />
      </Stack>
    );
  }
  const common = {
    label: fieldLabel(field),
    description: field.description?.trim() || undefined,
    required: field.required,
    error,
    size: "xs" as const,
  };

  if (field.kind === "data") {
    switch (field.input) {
      case "images":
        return (
          <ImageEditor
            label={common.label}
            items={readImages(value)}
            onChange={onChange}
            onBusy={onBusy}
          />
        );
      case "text":
        return (
          <TextInput
            {...common}
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        );
      case "textarea":
        return (
          <Textarea
            {...common}
            autosize
            minRows={2}
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        );
      case "number":
        return (
          <NumberInput
            {...common}
            hideControls
            value={(value as number) ?? ""}
            onChange={(v) => onChange(v === "" ? undefined : v)}
          />
        );
      case "select":
        return (
          <Select
            {...common}
            clearable
            data={field.options}
            value={(value as string) ?? null}
            onChange={(v) => onChange(v ?? undefined)}
          />
        );
      case "radio": {
        const picked = typeof value === "string" ? value : "";
        return (
          <Radio.Group {...common} value={picked} onChange={onChange}>
            <Stack gap={6} mt={4}>
              {field.options.map((option) => (
                <Radio key={option} size="xs" value={option} label={option} />
              ))}
              {!field.required && picked && (
                <Button
                  size="compact-xs"
                  variant="default"
                  style={{ alignSelf: "flex-start" }}
                  onClick={() => onChange(undefined)}
                >
                  Clear
                </Button>
              )}
            </Stack>
          </Radio.Group>
        );
      }
      case "multiselect": {
        const picked = Array.isArray(value) ? (value as string[]) : [];
        // A stored value whose option is gone stays visible, and removable.
        const choices = [...new Set([...field.options, ...picked])];
        return field.display === "dropdown" ? (
          <MultiSelect {...common} clearable data={choices} value={picked} onChange={onChange} />
        ) : (
          <Checkbox.Group {...common} value={picked} onChange={onChange}>
            <Stack gap={6} mt={4}>
              {choices.map((option) => (
                <Checkbox key={option} size="xs" radius="xs" value={option} label={option} />
              ))}
            </Stack>
          </Checkbox.Group>
        );
      }
      case "checkbox":
        return (
          <Checkbox
            {...common}
            radius="xs"
            checked={value === true}
            onChange={(e) => onChange(e.currentTarget.checked)}
          />
        );
      case "event":
        return (
          <EventSelectInput
            common={common}
            select={field.eventSelect}
            value={isReference(value) ? value : undefined}
            onChange={onChange}
          />
        );
      case "tak":
        return (
          <TakItemSelect
            common={common}
            value={parseTakLink(value)}
            prefillUid={takPrefill}
            onPick={onTakPick}
          />
        );
    }
  }

  switch (field.field) {
    case "header":
    case "location":
    case "sourceUri":
      return (
        <TextInput
          {...common}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      );
    case "eventTime":
      return (
        <Stack gap={4}>
          <DateTimePicker
            {...common}
            placeholder="Select date and time"
            value={typeof value === "string" && value ? value.replace("T", " ") : null}
            valueFormat="DD.MM.YYYY HH:mm"
            timePickerProps={{ minutesStep: 5 }}
            onChange={(next) => onChange(next?.replace(" ", "T") ?? undefined)}
          />
          {!field.hideNowButton && (
            <Button
              size="compact-xs"
              variant="default"
              style={{ alignSelf: "flex-start" }}
              onClick={() => onChange(datetimeLocalValue())}
            >
              Now
            </Button>
          )}
        </Stack>
      );
    case "tags":
    case "hcoeDomains":
      return (
        <TagsInput {...common} value={(value as string[]) ?? []} onChange={(v) => onChange(v)} />
      );
    case "admiraltyReliability":
    case "admiraltyAccuracy":
      return (
        <Select
          {...common}
          clearable
          data={[...(field.field === "admiraltyReliability" ? RELIABILITY : CREDIBILITY)]}
          value={(value as string) ?? null}
          onChange={(v) => onChange(v ?? undefined)}
        />
      );
    case "locationPoint": {
      if (isMgrsField(field)) {
        return (
          <MgrsInput
            common={common}
            value={typeof value === "string" ? value : ""}
            onChange={onChange}
            picking={picking}
            onPickOnMap={onPickOnMap}
          />
        );
      }
      const p = (value as { lat?: number | string; lng?: number | string }) ?? {};
      return (
        <Input.Wrapper {...common}>
          <Group gap="xs" wrap="nowrap">
            <NumberInput
              aria-label="Latitude"
              style={{ flex: 1 }}
              placeholder="Lat"
              size="xs"
              hideControls
              decimalScale={6}
              min={-90}
              max={90}
              value={p.lat ?? ""}
              onChange={(v) => onChange({ ...p, lat: v === "" ? undefined : v })}
            />
            <NumberInput
              aria-label="Longitude"
              style={{ flex: 1 }}
              placeholder="Lng"
              size="xs"
              hideControls
              decimalScale={6}
              min={-180}
              max={180}
              value={p.lng ?? ""}
              onChange={(v) => onChange({ ...p, lng: v === "" ? undefined : v })}
            />
            <PickButton picking={picking} onClick={onPickOnMap} />
          </Group>
        </Input.Wrapper>
      );
    }
  }
};

const PickButton = ({ picking, onClick }: { picking: boolean; onClick: () => void }) => (
  <ActionIcon
    size="input-xs"
    variant={picking ? "filled" : "default"}
    aria-label="Pick on map"
    aria-pressed={picking}
    title="Pick on map"
    onClick={onClick}
  >
    <IconMapPin size={16} />
  </ActionIcon>
);

/** Coordinates as one MGRS reference, typed or picked on the map. */
const MgrsInput = ({
  common,
  value,
  onChange,
  picking,
  onPickOnMap,
}: {
  common: CommonProps;
  value: string;
  onChange: (v: string) => void;
  picking: boolean;
  onPickOnMap: () => void;
}) => {
  const id = useId();
  return (
    <Input.Wrapper {...common} id={id}>
      <Group gap="xs" wrap="nowrap">
        <TextInput
          id={id}
          style={{ flex: 1 }}
          size="xs"
          placeholder="MGRS, e.g. 35VLG 8543 7229"
          error={!!common.error}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
        <PickButton picking={picking} onClick={onPickOnMap} />
      </Group>
    </Input.Wrapper>
  );
};

/** Under a field whose stored value the input can't fully show: what saving will do with it. */
const UnshownNote = ({ unshown }: { unshown: { kept: boolean } | undefined }) =>
  unshown && (
    <Text fz="xs" c="warning.4">
      {unshown.kept
        ? "Part of the saved value doesn't fit this field and isn't shown. Saving keeps it unless you change this field."
        : "Saving replaces the saved value that this field couldn't show."}
    </Text>
  );

type CommonProps = {
  label: string;
  description?: string;
  required?: boolean;
  error?: string;
  size: "xs";
};

const EventSelectInput = ({
  common,
  select,
  value,
  onChange,
}: {
  common: CommonProps;
  select: EventSelect | undefined;
  value: EventReference | undefined;
  onChange: (v: EventReference | undefined) => void;
}) => {
  const filter = select && queryFilter(select);
  if (!select || !filter) {
    return <Select {...common} data={[]} disabled placeholder="Options not configured" />;
  }
  return (
    <LiveEventSelect
      common={common}
      select={select}
      filter={filter}
      value={value}
      onChange={onChange}
    />
  );
};

const LiveEventSelect = ({
  common,
  select,
  filter,
  value,
  onChange,
}: {
  common: CommonProps;
  select: EventSelect;
  filter: NonNullable<ReturnType<typeof queryFilter>>;
  value: EventReference | undefined;
  onChange: (v: EventReference | undefined) => void;
}) => {
  const { events } = useLiveEvents({
    limit: 100,
    query: queryFor(filter),
    match: (event) => matchesEventFilter(event, filter),
  });
  const options = (events ?? [])
    .map((e) => ({ value: e.eventId, label: eventLabel(e, select.labelField) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  // An edited submission keeps its pick even when that event no longer matches
  // (e.g. the drone is now "in-mission"): shown with its stored label.
  if (value && !options.some((o) => o.value === value.eventId)) {
    options.unshift({ value: value.eventId, label: value.label });
  }
  const empty = events !== null && options.length === 0;
  return (
    <Select
      {...common}
      clearable
      searchable
      data={options}
      disabled={empty}
      placeholder={
        events === null
          ? "Loading…"
          : empty
            ? select.emptyText.trim() || "No options available"
            : undefined
      }
      value={value?.eventId ?? null}
      onChange={(id) => {
        const option = options.find((o) => o.value === id);
        onChange(option ? { eventId: option.value, label: option.label } : undefined);
      }}
    />
  );
};

const TakItemSelect = ({
  common,
  value,
  prefillUid,
  onPick,
}: {
  common: CommonProps;
  value: TakLink | undefined;
  prefillUid: string | undefined;
  onPick: (item: TakItem | undefined, byUser: boolean) => void;
}) => {
  useTakSession();
  const items = useTakItems();
  const prefill = prefillUid ? items.find((i) => i.uid === prefillUid) : undefined;
  // A snapshot per selection, not one per move of the item.
  useEffect(() => {
    if (prefill && value?.uid !== prefill.uid) onPick(prefill, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot per selection, not per item move
  }, [prefill?.uid, value?.uid]);
  const options = items
    .filter((i) => !i.draft)
    .map((i) => ({ value: i.uid, label: labelOf(i) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  // A stored pick stays shown while its item is gone from the picture.
  if (value && !options.some((o) => o.value === value.uid)) {
    options.unshift({ value: value.uid, label: value.callsign ?? value.uid });
  }
  return (
    <Select
      {...common}
      clearable
      searchable
      data={options}
      placeholder={options.length ? undefined : "No TAK items"}
      value={value?.uid ?? null}
      onChange={(uid) => {
        const picked = items.find((i) => i.uid === uid);
        if (uid !== (value?.uid ?? null)) onPick(picked, true);
      }}
    />
  );
};

export default FormView;
