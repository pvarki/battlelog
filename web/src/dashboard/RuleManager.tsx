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
import { useState } from "react";
import { t } from "../i18n/index.ts";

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
export function RuleManager() {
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
      setError(t("dashboard.ruleManager.couldNotLoadEventRules"));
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
      targets: draft.targets.map((target, j) => (i === j ? { ...target, ...patch } : target)),
    });
  return (
    <>
      <Button size="compact-xs" variant="subtle" onClick={() => void show()}>
        {t("dashboard.ruleManager.eventRules")}
      </Button>
      <Modal
        size="lg"
        opened={open}
        onClose={() => setOpen(false)}
        title={t("dashboard.ruleManager.eventRules")}
      >
        <Stack>
          <Select
            label={t("dashboard.ruleManager.rule")}
            value={selected?.id ?? "new"}
            data={[
              { value: "new", label: t("dashboard.ruleManager.newRule") },
              ...rules.map((r) => ({ value: r.id, label: r.name })),
            ]}
            onChange={(v) => choose(rules.find((r) => r.id === v) ?? null)}
          />
          {!allowed && (
            <Text size="sm">{t("dashboard.ruleManager.onlyConfiguredRuleEditorsCan")}</Text>
          )}
          <fieldset disabled={!allowed || busy} style={{ border: 0, padding: 0 }}>
            <Stack gap="xs">
              {input("name", t("common.name"))}
              {input("sourceType", t("dashboard.ruleManager.sourceEventType"))}
              <Group grow>
                {input("field", t("dashboard.ruleManager.watchedFieldInData"))}
                {input("active", t("dashboard.ruleManager.triggerValue"))}
                {input("completed", t("dashboard.ruleManager.completionValueOptional"))}
              </Group>
              {draft.targets.map((target, i) => (
                <Paper key={i} withBorder p="xs">
                  <Stack gap={4}>
                    <Group grow>
                      {targetInput(
                        i,
                        "reference",
                        t("dashboard.ruleManager.referenceFieldInSourceData"),
                      )}
                      {targetInput(i, "targetType", t("dashboard.ruleManager.targetEventType"))}
                    </Group>
                    {targetInput(i, "field", t("dashboard.ruleManager.fieldToUpdateInTarget"))}
                    <Select
                      label={t("dashboard.ruleManager.targetFieldType")}
                      data={["text", "number", "boolean"]}
                      value={target.valueType ?? "text"}
                      onChange={(v) => change(i, { valueType: v as typeof target.valueType })}
                    />
                    <TagsInput
                      label={t("dashboard.ruleManager.eligibleStartingValues")}
                      description={t("dashboard.ruleManager.pressEnterOrCommaAfter")}
                      value={target.eligible}
                      onChange={(eligible) => change(i, { eligible })}
                    />
                    <Group grow>
                      {targetInput(i, "active", t("dashboard.ruleManager.setOnTrigger"))}
                      {targetInput(i, "released", t("dashboard.ruleManager.setOnRelease"))}
                      {targetInput(i, "completed", t("dashboard.ruleManager.setOnCompletion"))}
                    </Group>
                    <Checkbox
                      checked={target.exclusive}
                      label={t("dashboard.ruleManager.reserveThisResourceExclusively")}
                      onChange={(e) => change(i, { exclusive: e.currentTarget.checked })}
                    />
                    {draft.targets.length > 1 && (
                      <Button
                        variant="subtle"
                        onClick={() =>
                          setDraft({ ...draft, targets: draft.targets.filter((_, j) => i !== j) })
                        }
                      >
                        {t("dashboard.ruleManager.removeTarget")}
                      </Button>
                    )}
                  </Stack>
                </Paper>
              ))}
              <Button
                variant="light"
                onClick={() => setDraft({ ...draft, targets: [...draft.targets, blankTarget()] })}
              >
                {t("dashboard.ruleManager.addTarget")}
              </Button>
              <Checkbox
                checked={draft.enabled}
                label={t("dashboard.ruleManager.enableRuleAndReconcileExisting")}
                description={t("dashboard.ruleManager.disablingARuleReleasesIts")}
                onChange={(e) => setDraft({ ...draft, enabled: e.currentTarget.checked })}
              />
              <Group>
                <Button variant="default" onClick={() => void save(true)}>
                  {t("dashboard.ruleManager.preview")}
                </Button>
                <Button onClick={() => void save(false)}>
                  {t("dashboard.ruleManager.saveRule")}
                </Button>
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
