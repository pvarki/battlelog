import { ActionIcon, Button, Group, Paper, Stack, Text } from "@mantine/core";
import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import { IconX } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { Blank } from "./Blank.tsx";
import {
  blankTarget,
  type Choice,
  fieldOf,
  formOf,
  patchTargets,
  pickField,
  pickReference,
  pickSource,
  type RuleField,
  type RuleForm,
  shared,
  type Target,
} from "./model.ts";

type Props = {
  rule: RuleInput;
  forms: RuleForm[];
  onChange: (rule: RuleInput) => void;
  disabled: boolean;
};

export const itemName = (forms: RuleForm[], rule: RuleInput, target: Target) =>
  fieldOf(forms, rule.sourceType, target.reference)?.label ?? target.reference;

const Line = ({ children, end }: { children: ReactNode; end?: ReactNode }) => (
  <Group gap="xs" justify="space-between" wrap="nowrap" align="flex-start">
    <Group gap="xs" miw={0}>
      {children}
    </Group>
    {end}
  </Group>
);

const Word = ({ children }: { children: ReactNode }) => (
  <Text c="dimmed" lh="36px">
    {children}
  </Text>
);

/** A value of a data field: its choices where a form defines them, else typed. */
export const ValueBlank = ({
  field,
  value,
  onPick,
  ...rest
}: {
  field: RuleField | undefined;
  name: string;
  value: string;
  onPick: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  clearLabel?: string;
}) => (
  <Blank
    placeholder="which value?"
    {...rest}
    options={field?.values ?? []}
    free={!field?.values}
    value={value ? [value] : []}
    onPick={([next]) => onPick(next ?? "")}
  />
);

/** Entries for a reference: one per event type it may point to, when it could be several. */
const references = (forms: RuleForm[], rule: RuleInput): (Choice & { type: string })[] =>
  (formOf(forms, rule.sourceType)?.fields ?? [])
    .filter((f) => f.refTypes)
    .flatMap((f) => {
      const types = f.refTypes!.length ? f.refTypes! : forms.map((x) => x.type);
      const entry = (type: string, label: string) => ({
        value: `${f.path}\n${type}`,
        label,
        type,
      });
      if (types.length < 2) return [entry(types[0] ?? "", f.label)];
      return types.map((t) => entry(t, `${f.label} (${formOf(forms, t)?.title ?? t})`));
    });

/** The line for completion or release, shared by all items or one per item. */
const Outputs = ({
  rule,
  forms,
  onChange,
  disabled,
  outputKey,
  lead,
  nameOf,
}: Props & {
  outputKey: "released" | "completed";
  lead: ReactNode;
  nameOf: string;
}) => {
  const [apart, setApart] = useState(false);
  const fields = rule.targets.map((t) => fieldOf(forms, t.targetType, t.field));
  const same = shared(rule.targets, outputKey);
  // One line only while every item could hold the same choice.
  const lists = fields.map((f) => f?.values?.map((v) => v.value).join("\n"));
  const split =
    rule.targets.length > 1 && (apart || same === undefined || lists.some((l) => l !== lists[0]));
  const blocked = (t: Target) =>
    disabled || !t.active || (outputKey === "completed" && !rule.completed);
  const clear = (targets: Target[]) =>
    outputKey === "released" && targets.every((t) => !t.exclusive) ? "Leave as is" : undefined;

  if (!split) {
    return (
      <Line>
        {lead}
        <Word>{outputKey === "released" ? "set them back to" : "set them to"}</Word>
        <ValueBlank
          name={nameOf}
          field={fields[0]}
          value={same ?? ""}
          disabled={disabled || rule.targets.some(blocked)}
          clearLabel={clear(rule.targets)}
          onPick={(v) => onChange(patchTargets(rule, { [outputKey]: v }))}
        />
        {rule.targets.length > 1 && !disabled && (
          <Button variant="subtle" color="gray" size="xs" onClick={() => setApart(true)}>
            Set separately
          </Button>
        )}
      </Line>
    );
  }
  return (
    <Stack gap={4}>
      {rule.targets.map((t, i) => {
        const item = itemName(forms, rule, t) || `item ${i + 1}`;
        return (
          <Line key={i}>
            {i === 0 ? lead : <Word>and</Word>}
            <Word>{outputKey === "released" ? `set ${item} back to` : `set ${item} to`}</Word>
            <ValueBlank
              name={`${nameOf} for ${item}`}
              field={fields[i]}
              value={t[outputKey]}
              disabled={blocked(t)}
              clearLabel={clear([t])}
              onPick={(v) => onChange(patchTargets(rule, { [outputKey]: v }, i))}
            />
          </Line>
        );
      })}
    </Stack>
  );
};

/** The rule as a sentence with a blank for each thing to choose. */
export function Sentence(props: Props) {
  const { rule, forms, onChange, disabled } = props;
  const source = formOf(forms, rule.sourceType);
  const watched = fieldOf(forms, rule.sourceType, rule.field);
  const watchedName = watched?.label || rule.field || "it";
  const items = references(forms, rule);
  const started = !!rule.active;

  return (
    <Paper withBorder p="md">
      <Stack gap="md">
        <Line>
          <Word>When</Word>
          <Blank
            name="Form"
            placeholder="choose a form"
            options={forms.map((f) => ({ value: f.type, label: f.title }))}
            // A rule can watch events no form posts.
            free
            value={rule.sourceType ? [rule.sourceType] : []}
            disabled={disabled}
            onPick={([v]) => onChange(pickSource(rule, v!))}
          />
          <Word>has</Word>
          <Blank
            name="Watched field"
            placeholder="which field?"
            options={(source?.fields ?? [])
              .filter((f) => !f.refTypes)
              .map((f) => ({ value: f.path, label: f.label }))}
            free={!source}
            value={rule.field ? [rule.field] : []}
            disabled={disabled || !rule.sourceType}
            onPick={([v]) => onChange(pickField(rule, v!))}
          />
          <Word>set to</Word>
          <ValueBlank
            name="Trigger value"
            placeholder="choose a value"
            field={watched}
            value={rule.active}
            disabled={disabled || !rule.field}
            onPick={(active) => onChange({ ...rule, active })}
          />
        </Line>

        <Stack gap={4}>
          {rule.targets.map((t, i) => {
            const item = itemName(forms, rule, t) || `item ${i + 1}`;
            const field = fieldOf(forms, t.targetType, t.field);
            const off = disabled || !started || !t.reference || !t.targetType;
            const key = `${t.reference}\n${t.targetType}`;
            return (
              <Line
                key={i}
                end={
                  rule.targets.length > 1 && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={`Remove ${item}`}
                      disabled={disabled}
                      mt={4}
                      onClick={() =>
                        onChange({ ...rule, targets: rule.targets.filter((_, j) => j !== i) })
                      }
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  )
                }
              >
                <Word>{i === 0 ? "then change" : "and change"}</Word>
                <Blank
                  name={`Item ${i + 1}`}
                  placeholder="what?"
                  // A stored pair the forms don't offer still reads by its name.
                  options={
                    !t.reference || items.some((o) => o.value === key)
                      ? items
                      : [...items, { value: key, label: item }]
                  }
                  free={!source}
                  value={t.reference ? [key] : []}
                  disabled={disabled || !started}
                  onPick={([v]) => {
                    const [reference, type] = v!.split("\n");
                    // Typed by hand: the type stays, or is asked next.
                    onChange(pickReference(rule, i, reference!, type ?? t.targetType, forms));
                  }}
                />
                {t.reference && !t.targetType && (
                  <>
                    <Word>of type</Word>
                    <Blank
                      name={`Event type of ${item}`}
                      placeholder="which type?"
                      options={forms.map((f) => ({ value: f.type, label: f.title }))}
                      free
                      value={[]}
                      disabled={disabled}
                      onPick={([v]) => onChange(pickReference(rule, i, t.reference, v!, forms))}
                    />
                  </>
                )}
                <Word>from</Word>
                <Blank
                  name={`Starting values of ${item}`}
                  placeholder="any value"
                  multiple
                  options={field?.values ?? []}
                  free={!field?.values}
                  clearLabel="Any value"
                  value={t.eligible}
                  disabled={off}
                  onPick={(eligible) => onChange(patchTargets(rule, { eligible }, i))}
                />
                <Word>to</Word>
                <ValueBlank
                  name={`New value of ${item}`}
                  field={field}
                  value={t.active}
                  disabled={off}
                  onPick={(active) => onChange(patchTargets(rule, { active }, i))}
                />
              </Line>
            );
          })}
        </Stack>

        {rule.targets.some((t) => t.active) && (
          <>
            <Outputs
              {...props}
              outputKey="completed"
              nameOf="Value on completion"
              lead={
                <>
                  <Word>When {watchedName} is</Word>
                  <ValueBlank
                    name="Completion value"
                    placeholder="optional"
                    field={watched}
                    value={rule.completed}
                    disabled={disabled}
                    clearLabel="None"
                    onPick={(completed) => {
                      const next = { ...rule, completed };
                      onChange(completed ? next : patchTargets(next, { completed: "" }));
                    }}
                  />
                </>
              }
            />
            {/* Released on any other value, not only a cancelled one. */}
            <Outputs
              {...props}
              outputKey="released"
              nameOf="Value on release"
              lead={<Word>If {watchedName} changes to anything else,</Word>}
            />
          </>
        )}

        {!disabled && rule.targets.length < 16 && started && (
          <Group>
            <Button
              variant="default"
              onClick={() => onChange({ ...rule, targets: [...rule.targets, blankTarget()] })}
            >
              Add another change
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}
