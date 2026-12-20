import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import { IconArrowLeft, IconChevronRight } from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api, dashboardsApi } from "../api.ts";
import type { WidgetHelp } from "../dashboard/registry.ts";
import { InfoButton } from "../dashboard/WidgetInfo.tsx";
import { getPath } from "../event-binding/paths.ts";
import { useIsMobile } from "../viewport.ts";
import {
  behaviorChanged,
  blankRule,
  fieldOf,
  problem,
  type RuleForm,
  ruleForms,
  ruleOf,
  type SavedRule,
} from "./model.ts";
import { MoreOptions } from "./MoreOptions.tsx";
import { Sentence } from "./Sentence.tsx";

const RULES_HELP: WidgetHelp = {
  summary:
    "Keeps linked events in step: a change in one event reserves, releases or completes the events it points to.",
  uses: [
    "Reserve a vehicle, team or other resource when a task that links to it starts, and free it when the task ends.",
    "Change a field of the linked event when the task starts, finishes or changes to something else, e.g. its status to Reserved, Free or Done.",
    "Stop a reserved event from being changed by hand, so two tasks can't take the same resource.",
  ],
  technical: [
    "A rule watches one field of one event type. When it takes the chosen value, every event the source points to gets its field changed.",
    "When the watched field changes to anything else, or the reference changes, the target is released; at the completion value it is completed instead.",
    "Rules run on the server with every event write. A reserved target changes only through the event that holds it, and an exclusive target is held by one event at a time.",
    "Rules affect the whole deployment. A rule acts only while it is enabled.",
  ],
};

type View = "rule" | "options" | "preview";
/** What a preview found: how many events it would touch, or why it can't be saved. */
type Preview = { count: number; error?: undefined } | { error: string; count?: undefined };

const post = async (saved: SavedRule | null, rule: RuleInput, preview: boolean) => {
  const res = await fetch("/api/v1/event-rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: saved?.id, version: saved?.version, preview, rule }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Could not save rule");
  return data as { count: number; rule?: SavedRule };
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Active events matching the sentence, counted without touching the rule engine. */
const useActiveCount = (rule: RuleInput, on: boolean) => {
  const key =
    on && rule.sourceType && rule.field && rule.active
      ? JSON.stringify([rule.sourceType, rule.field, rule.active])
      : "";
  const [found, setFound] = useState<{ key: string; count: number; limited: boolean }>();
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const [type, field, active] = JSON.parse(key) as [string, string, string];
    const load = async () => {
      const limit = 500;
      const res = await api.events.$get({
        query: { types: type, data: JSON.stringify({ [field]: active }), limit },
      });
      if (!res.ok) return;
      const rows = await res.json();
      // Data filters also match list items. Rules only trigger on scalar values.
      const count = rows.filter(({ data }) => {
        const value = getPath(data, field);
        return (
          (typeof value === "string" || typeof value === "number" || typeof value === "boolean") &&
          String(value) === active
        );
      }).length;
      if (alive) setFound({ key, count, limited: rows.length === limit });
    };
    // Typed values change per keystroke; a failed count just stays unsaid.
    const timer = setTimeout(() => void load().catch(() => {}), 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key]);
  return found?.key === key ? found : undefined;
};

/** The Event rules dialog. `children` renders whatever opens it. */
export function RuleManager({ children }: { children: (show: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false),
    [rules, setRules] = useState<SavedRule[]>([]),
    [forms, setForms] = useState<RuleForm[]>([]),
    [allowed, setAllowed] = useState(false);
  const [selected, setSelected] = useState<SavedRule | null>(null),
    [draft, setDraft] = useState<RuleInput>(blankRule),
    [view, setView] = useState<View>("rule"),
    [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  // Rules are edited on the desktop layout only; narrower, the draft waits.
  const narrow = useIsMobile();
  // A reply that arrives after the draft moved on is dropped.
  const current = useRef(0);

  const reload = async () => {
    const res = await fetch("/api/v1/event-rules");
    if (!res.ok) throw new Error("Could not load event rules");
    const data = await res.json();
    setAllowed(data.canManage);
    setRules(data.rules);
    return data.rules as SavedRule[];
  };
  const loadForms = async () => {
    const res = await dashboardsApi.dashboards.$get();
    if (!res.ok) return;
    const dashboards = await res.json();
    // Views first, so their titles win over the templates they came from.
    const sorted = [...dashboards].sort((a, b) => Number(a.isTemplate) - Number(b.isTemplate));
    setForms(ruleForms(sorted.flatMap((d) => d.widgets)));
  };
  const change = (next: RuleInput) => {
    current.current++;
    setDraft(next);
    setStatus("");
    setError("");
  };
  const choose = (rule: SavedRule | null) => {
    setSelected(rule);
    setView("rule");
    change(rule ? ruleOf(rule) : blankRule());
  };
  const show = async () => {
    choose(null);
    setOpen(true);
    // Without form definitions every blank is typed, so a failure here isn't fatal.
    void loadForms().catch(() => {});
    try {
      await reload();
    } catch {
      setError("Could not load event rules");
    }
  };
  const close = () => {
    current.current++;
    setOpen(false);
  };

  const invalid = problem(draft);
  const enabled = !!selected?.enabled;
  const changed = !selected || behaviorChanged(ruleOf(selected), draft);
  const enabling = draft.enabled && !enabled;
  const matches = useActiveCount(draft, open && !enabled);

  const run = async (task: (stale: () => boolean) => Promise<void>) => {
    const started = current.current;
    const stale = () => started !== current.current;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await task(stale);
    } catch (err) {
      if (!stale()) setError(err instanceof Error ? err.message : "Could not save rule");
    } finally {
      setBusy(false);
    }
  };
  const save = async (rule: RuleInput) => {
    const data = await post(selected, rule, false);
    const list = await reload();
    const saved = list.find((r) => r.id === data.rule?.id) ?? null;
    setSelected(saved);
    if (saved) setDraft(ruleOf(saved));
    setView("rule");
    setStatus(`Saved. ${plural(data.count, "active task")} updated.`);
  };
  /** Asks the server what a save would do; a disabled draft is asked as if enabled. */
  const inspect = async (): Promise<Preview> => {
    const rule = enabled ? draft : { ...draft, enabled: true };
    try {
      return { count: (await post(selected, rule, true)).count };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not preview" };
    }
  };
  const showPreview = () =>
    run(async (stale) => {
      const found = await inspect();
      if (stale()) return;
      setPreview(found);
      setView("preview");
    });
  /** Enabling, and changes that touch active tasks, are shown before they happen. */
  const submit = () =>
    run(async (stale) => {
      if (changed && (enabled || draft.enabled)) {
        const found = await inspect();
        if (stale()) return;
        if (enabling || found.error !== undefined || found.count > 0) {
          setPreview(found);
          setView("preview");
          return;
        }
      }
      await save(draft);
    });

  const saveLabel = enabled ? "Save changes" : "Save rule";
  const watched = fieldOf(forms, draft.sourceType, draft.field);
  const activeLabel = watched?.values?.find((v) => v.value === draft.active)?.label ?? draft.active;
  const back = () => setView("rule");
  const title =
    view === "rule" || narrow ? (
      <Group gap={4}>
        Event rules
        <InfoButton name="Event rules" help={RULES_HELP} />
      </Group>
    ) : (
      <Group gap="xs">
        <ActionIcon variant="subtle" color="gray" aria-label="Back" onClick={back}>
          <IconArrowLeft size={16} />
        </ActionIcon>
        {view === "options" ? "More options" : enabled ? "Preview changes" : "Preview"}
      </Group>
    );

  let note = "";
  if (selected && enabled) {
    note = `Enabled. ${plural(selected.held.reservations, "active reservation")} held by ${plural(selected.held.events, "task")}. Turning the rule off releases ${selected.held.reservations === 1 ? "it" : "them"}.`;
  } else if (matches && (!matches.limited || matches.count > 0)) {
    const { count, limited } = matches;
    note = limited
      ? `${count} or more active tasks match now.`
      : `${plural(count, "active task")} ${count === 1 ? "matches" : "match"} now.`;
  }

  return (
    <>
      {children(() => void show())}
      <Modal
        // 880 px at the 14 px desktop root size.
        size="63rem"
        centered
        opened={open}
        onClose={close}
        title={title}
        styles={{
          content: {
            display: "flex",
            flexDirection: "column",
            height: narrow ? undefined : "52rem",
          },
          body: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0 },
        }}
      >
        {narrow ? (
          <Text size="sm">
            Event rules are edited on a wider screen. Turn the device or widen the window to carry
            on; what you have filled in stays here until you close this.
          </Text>
        ) : (
          <>
            <Box flex={1} mih={0} style={{ overflowY: "auto" }}>
              <Stack>
                {view === "rule" && (
                  <>
                    <Group grow align="flex-start">
                      <Select
                        label="Rule"
                        allowDeselect={false}
                        disabled={busy}
                        value={selected?.id ?? "new"}
                        data={[
                          { value: "new", label: "New rule" },
                          ...rules.map((r) => ({ value: r.id, label: r.name })),
                        ]}
                        onChange={(v) => choose(rules.find((r) => r.id === v) ?? null)}
                      />
                      <TextInput
                        label="Rule name"
                        value={draft.name}
                        disabled={!allowed || busy}
                        onChange={(e) => change({ ...draft, name: e.currentTarget.value })}
                      />
                    </Group>
                    {!allowed && (
                      <Text size="sm">Only configured rule editors can save changes.</Text>
                    )}
                    <Sentence
                      // Lines set apart by hand start over with another rule.
                      key={selected?.id ?? "new"}
                      rule={draft}
                      forms={forms}
                      onChange={change}
                      disabled={!allowed || busy}
                    />
                    <UnstyledButton onClick={() => setView("options")} w={400} maw="100%">
                      <Paper withBorder px="sm" py="xs">
                        <Group justify="space-between" wrap="nowrap">
                          <div>
                            <Text fw={600} size="sm">
                              More options
                            </Text>
                            <Text c="dimmed" size="xs">
                              Field to change, exclusive reservation
                            </Text>
                          </div>
                          <IconChevronRight size={16} />
                        </Group>
                      </Paper>
                    </UnstyledButton>
                    {invalid && allowed && (
                      <Text c="dimmed" size="xs">
                        {invalid}
                      </Text>
                    )}
                    {note && (
                      <Text c="dimmed" size="xs">
                        {note}
                      </Text>
                    )}
                  </>
                )}
                {view === "options" && (
                  <MoreOptions
                    rule={draft}
                    forms={forms}
                    onChange={change}
                    disabled={!allowed || busy}
                  />
                )}
                {view === "preview" && preview && (
                  <>
                    {preview.error !== undefined ? (
                      <Alert color="danger" title="This can't be saved yet">
                        {preview.error}. Nothing has changed. Resolve this, then preview again.
                      </Alert>
                    ) : (
                      <Text>
                        {plural(preview.count, "active task")}{" "}
                        {enabled
                          ? `${preview.count === 1 ? "is" : "are"} affected.`
                          : `${preview.count === 1 ? "matches" : "match"}.`}
                      </Text>
                    )}
                    {preview.error === undefined && (
                      <div>
                        <Text fw={600}>{enabled ? "When you save" : "When you enable it"}</Text>
                        <Text size="sm" c="dimmed">
                          {enabled && !changed
                            ? "Nothing changes: the rule is as it was saved."
                            : !draft.enabled && enabled
                              ? "The rule is turned off and its reservations are released."
                              : enabled
                                ? "Active tasks are released under the old rule and applied again under the new one."
                                : `The rule applies to active tasks now, and again whenever a task changes to ${activeLabel}.`}
                        </Text>
                      </div>
                    )}
                  </>
                )}
                {error && <Alert color="danger">{error}</Alert>}
                {status && <Text role="status">{status}</Text>}
              </Stack>
            </Box>

            <Group justify="space-between" pt="md">
              {view === "rule" && (
                <>
                  <Switch
                    label="Enable rule"
                    checked={draft.enabled}
                    disabled={!allowed || busy}
                    onChange={(e) => change({ ...draft, enabled: e.currentTarget.checked })}
                  />
                  <Group ml="auto">
                    {!selected && invalid ? (
                      <Button variant="default" onClick={close}>
                        Cancel
                      </Button>
                    ) : (
                      <Button
                        variant="default"
                        disabled={!allowed || busy || !!invalid}
                        onClick={() => void showPreview()}
                      >
                        Preview
                      </Button>
                    )}
                    <Button
                      disabled={!allowed || !!invalid}
                      loading={busy}
                      onClick={() => void submit()}
                    >
                      {saveLabel}
                    </Button>
                  </Group>
                </>
              )}
              {view === "options" && (
                <Button ml="auto" onClick={back}>
                  Done
                </Button>
              )}
              {view === "preview" && (
                <>
                  <Button variant="default" onClick={back}>
                    Back
                  </Button>
                  {changed || !enabled ? (
                    <Button
                      disabled={preview?.error !== undefined}
                      loading={busy}
                      // Previewing a rule that is off is the way to turn it on.
                      onClick={() =>
                        void run(() => save(enabled ? draft : { ...draft, enabled: true }))
                      }
                    >
                      {enabled ? "Save changes" : "Enable rule"}
                    </Button>
                  ) : null}
                </>
              )}
            </Group>
          </>
        )}
      </Modal>
    </>
  );
}
