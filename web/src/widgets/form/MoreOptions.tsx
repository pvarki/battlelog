import { Anchor, Button, Group, Stack, Switch, TextInput } from "@mantine/core";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { optionalText } from "../../form-utils.ts";
import { type FormConfig, formEventType } from "./widget.ts";

/**
 * The report type decides which events the form loads, so it changes only on
 * purpose: read only until asked, stored after a warning, never per keystroke.
 */
const ReportType = ({
  config,
  onChange,
}: {
  config: FormConfig;
  onChange: (reportType: string) => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const next = draft?.trim() ?? "";
  const changed = next !== "" && next !== config.reportType;
  return (
    <Stack gap={6}>
      <TextInput
        label="Report type"
        size="xs"
        maxLength={40}
        readOnly={draft === null}
        autoFocus={draft !== null}
        key={draft === null ? "read" : "edit"}
        value={draft ?? config.reportType}
        onChange={(e) => setDraft(e.currentTarget.value)}
        inputWrapperOrder={["label", "input", "description"]}
        description={`Stays the same when you rename the form. Events are saved as “${formEventType(config)}”.`}
      />
      {draft === null ? (
        <Anchor
          component="button"
          type="button"
          fz="sm"
          fw={600}
          style={{ alignSelf: "flex-start" }}
          onClick={() => setDraft(config.reportType)}
        >
          Change report type
        </Anchor>
      ) : (
        <Group gap="xs">
          <Button size="xs" disabled={!changed} onClick={() => setConfirming(true)}>
            Save
          </Button>
          <Button size="xs" variant="default" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </Group>
      )}
      <ConfirmDialog
        opened={confirming}
        title={`Change report type to “${next}”?`}
        confirmLabel="Change"
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          onChange(next);
          setDraft(null);
        }}
      >
        Older events keep the type “{formEventType(config)}” and will not load in this form.
      </ConfirmDialog>
    </Stack>
  );
};

/** The settings of a form that are rarely touched. */
export const MoreOptions = ({
  config,
  onChange,
}: {
  config: FormConfig;
  onChange: (config: FormConfig) => void;
}) => (
  <Stack gap="xs">
    <SectionHeading>Submitting</SectionHeading>
    <TextInput
      label="Submit button label"
      placeholder="Submit"
      size="xs"
      maxLength={40}
      value={config.submitLabel ?? ""}
      onChange={(e) => onChange({ ...config, submitLabel: optionalText(e.currentTarget.value) })}
    />
    <Switch
      label="Allow editing"
      description="Click one of this form’s events in a feed to edit it here."
      checked={config.allowEdit ?? false}
      onChange={(e) => onChange({ ...config, allowEdit: e.currentTarget.checked || undefined })}
    />
    <SectionHeading>Phone</SectionHeading>
    <Switch
      label="Show on mobile"
      description="Include this widget in the phone layout of the view"
      checked={config.showOnMobile !== false}
      onChange={(e) => onChange({ ...config, showOnMobile: e.currentTarget.checked })}
    />
    <SectionHeading>Advanced</SectionHeading>
    <ReportType config={config} onChange={(reportType) => onChange({ ...config, reportType })} />
  </Stack>
);
