import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  TagsInput,
  Text,
  TextInput,
} from "@mantine/core";
import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import { type ReactNode, useState } from "react";
import type { WidgetHelp } from "./registry.ts";
import { InfoButton } from "./WidgetInfo.tsx";

type Saved = RuleInput & { id: string; version: string };
const blankTarget = (): RuleInput["targets"][number] => ({
  reference: "",
  targetType: "",
  field: "status",
  eligible: [],
  active: "",
  released: "",
  completed: "",
  exclusive: true,
});
const blank = (): RuleInput => ({
  name: "",
  sourceType: "",
  field: "status",
  active: "",
  completed: "",
  enabled: false,
  targets: [blankTarget()],
});
const RULES_HELP: WidgetHelp = {
  summary:
    "Keeps linked events in step: a change in one event reserves, releases or completes the events it points to.",
  uses: [
    "Reserve a vehicle, team or other resource when a task that links to it starts, and free it when the task ends.",
    "Set a field of the linked event on trigger, release and completion, e.g. its status to Reserved, Free or Done.",
    "Stop a reserved event from being changed by hand, so two tasks can't take the same resource.",
  ],
  technical: [
    "A rule watches one field of one event type. When it takes the trigger value, every event named in the source's reference field gets its field set to the Set on trigger value.",
    "When the watched field leaves the trigger value, or the reference changes, the target is released; at the completion value it is completed.",
    "Rules run on the server with every event write. A reserved target changes only through the event that holds it, and an exclusive target is held by one event at a time.",
    "Only configured rule editors can save rules, and a rule acts only while it is enabled.",
  ],
};

/** The Event rules dialog. `children` renders whatever opens it. */
export function RuleManager({ children }: { children: (show: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false),
    [rules, setRules] = useState<Saved[]>([]),
    [allowed, setAllowed] = useState(false);
  const [selected, setSelected] = useState<Saved | null>(null),
    [draft, setDraft] = useState<RuleInput>(blank);
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const reload = async () => {
    const res = await fetch("/api/v1/event-rules");
    if (!res.ok) throw new Error("Could not load event rules");
    const data = await res.json();
    setAllowed(data.canManage);
    setRules(data.rules);
  };
  const choose = (rule: Saved | null) => {
    setSelected(rule);
    setDraft(
      rule
        ? {
            name: rule.name,
            sourceType: rule.sourceType,
            field: rule.field,
            active: rule.active,
            completed: rule.completed,
            enabled: rule.enabled,
            targets: rule.targets,
          }
        : blank(),
    );
    setStatus("");
    setError("");
  };
  const show = async () => {
    choose(null);
    setOpen(true);
    try {
      await reload();
    } catch {
      setError("Could not load event rules");
    }
  };
  const save = async (preview: boolean) => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const res = await fetch("/api/v1/event-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected?.id,
          version: selected?.version,
          preview,
          rule: draft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (!preview) {
        await reload();
        choose(data.rule);
      }
      setStatus(
        `${preview ? "Preview" : "Saved"} · ${data.count} existing active events${preview ? " would be reconciled" : " reconciled"}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save rule");
    } finally {
      setBusy(false);
    }
  };
  const input = (key: "name" | "sourceType" | "field" | "active" | "completed", label: string) => (
    <TextInput
      label={label}
      value={draft[key]}
      onChange={(e) => setDraft({ ...draft, [key]: e.currentTarget.value })}
    />
  );
  const targetInput = (
    i: number,
    key: "reference" | "targetType" | "field" | "active" | "released" | "completed",
    label: string,
  ) => (
    <TextInput
      label={label}
      value={draft.targets[i]![key]}
      onChange={(e) => change(i, { [key]: e.currentTarget.value })}
    />
  );
  const change = (i: number, patch: Partial<RuleInput["targets"][number]>) =>
    setDraft({
      ...draft,
      targets: draft.targets.map((t, j) => (i === j ? { ...t, ...patch } : t)),
    });
  return (
    <>
      {children(() => void show())}
      <Modal
        size="lg"
        opened={open}
        onClose={() => setOpen(false)}
        title={
          <Group gap={4}>
            Event rules
            <InfoButton name="Event rules" help={RULES_HELP} />
          </Group>
        }
      >
        <Stack>
          <Select
            label="Rule"
            value={selected?.id ?? "new"}
            data={[
              { value: "new", label: "New rule" },
              ...rules.map((r) => ({ value: r.id, label: r.name })),
            ]}
            onChange={(v) => choose(rules.find((r) => r.id === v) ?? null)}
          />
          {!allowed && <Text size="sm">Only configured rule editors can save changes.</Text>}
          <fieldset disabled={!allowed || busy} style={{ border: 0, padding: 0 }}>
            <Stack gap="xs">
              {input("name", "Name")}
              {input("sourceType", "Source event type")}
              <Group grow>
                {input("field", "Watched field in data")}
                {input("active", "Trigger value")}
                {input("completed", "Completion value (optional)")}
              </Group>
              {draft.targets.map((t, i) => (
                <Paper key={i} withBorder p="xs">
                  <Stack gap={4}>
                    <Group grow>
                      {targetInput(i, "reference", "Reference field in source data")}
                      {targetInput(i, "targetType", "Target event type")}
                    </Group>
                    {targetInput(i, "field", "Field to update in target data")}
                    <Select
                      label="Target field type"
                      data={["text", "number", "boolean"]}
                      value={t.valueType ?? "text"}
                      onChange={(v) => change(i, { valueType: v as typeof t.valueType })}
                    />
                    <TagsInput
                      label="Eligible starting values"
                      description="Press Enter or comma after each value."
                      value={t.eligible}
                      onChange={(eligible) => change(i, { eligible })}
                    />
                    <Group grow>
                      {targetInput(i, "active", "Set on trigger")}
                      {targetInput(i, "released", "Set on release")}
                      {targetInput(i, "completed", "Set on completion")}
                    </Group>
                    <Checkbox
                      checked={t.exclusive}
                      label="Reserve this resource exclusively"
                      onChange={(e) => change(i, { exclusive: e.currentTarget.checked })}
                    />
                    {draft.targets.length > 1 && (
                      <Button
                        variant="subtle"
                        onClick={() =>
                          setDraft({ ...draft, targets: draft.targets.filter((_, j) => i !== j) })
                        }
                      >
                        Remove target
                      </Button>
                    )}
                  </Stack>
                </Paper>
              ))}
              <Button
                variant="light"
                onClick={() => setDraft({ ...draft, targets: [...draft.targets, blankTarget()] })}
              >
                Add target
              </Button>
              <Checkbox
                checked={draft.enabled}
                label="Enable rule and reconcile existing active events"
                description="Disabling a rule releases its active reservations. Preview shows how many events are affected."
                onChange={(e) => setDraft({ ...draft, enabled: e.currentTarget.checked })}
              />
              <Group>
                <Button variant="default" onClick={() => void save(true)}>
                  Preview
                </Button>
                <Button onClick={() => void save(false)}>Save rule</Button>
              </Group>
            </Stack>
          </fieldset>
          {error && <Alert color="red">{error}</Alert>}
          {status && <Text role="status">{status}</Text>}
        </Stack>
      </Modal>
    </>
  );
}
