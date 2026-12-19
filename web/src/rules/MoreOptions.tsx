import { Paper, SimpleGrid, Stack, Switch, Text } from "@mantine/core";
import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import { Blank } from "./Blank.tsx";
import {
  fieldOf,
  formOf,
  patchTargets,
  pickReference,
  pickTargetField,
  type RuleForm,
} from "./model.ts";
import { itemName } from "./Sentence.tsx";

type Props = {
  rule: RuleInput;
  forms: RuleForm[];
  onChange: (rule: RuleInput) => void;
  disabled: boolean;
};

export function MoreOptions({ rule, forms, onChange, disabled }: Props) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }}>
      {rule.targets.map((t, i) => {
        const item = itemName(forms, rule, t) || `Item ${i + 1}`;
        const fields = formOf(forms, t.targetType)?.fields.filter((f) => !f.refTypes);
        const reference = fieldOf(forms, rule.sourceType, t.reference);
        // Asked only when the reference field doesn't settle it.
        const ask = reference?.refTypes?.length !== 1 || reference.refTypes[0] !== t.targetType;
        return (
          <Paper key={i} withBorder p="sm">
            <Stack gap="xs" align="flex-start">
              <Text fw={600}>{item}</Text>
              <Text size="sm">Field to change</Text>
              <Blank
                name={`Field to change on ${item}`}
                placeholder="which field?"
                options={(fields ?? []).map((f) => ({ value: f.path, label: f.label }))}
                free={!fields?.length}
                value={t.field ? [t.field] : []}
                disabled={disabled || !t.reference}
                onPick={([v]) => onChange(pickTargetField(rule, i, v!, forms))}
              />
              {ask && (
                <>
                  <Text size="sm">Target event type</Text>
                  <Blank
                    name={`Target event type of ${item}`}
                    placeholder="which type?"
                    options={forms.map((f) => ({ value: f.type, label: f.title }))}
                    free
                    value={t.targetType ? [t.targetType] : []}
                    disabled={disabled || !t.reference}
                    onPick={([v]) => onChange(pickReference(rule, i, t.reference, v!, forms))}
                  />
                </>
              )}
              <Switch
                label="Reserve it for one task at a time"
                checked={t.exclusive}
                disabled={disabled}
                onChange={(e) =>
                  onChange(patchTargets(rule, { exclusive: e.currentTarget.checked }, i))
                }
              />
            </Stack>
          </Paper>
        );
      })}
    </SimpleGrid>
  );
}
