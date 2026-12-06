import { Stack } from "@mantine/core";
import { EventPicker } from "../../dashboard/EventPicker.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import type { NoteConfig } from "./widget.ts";

const NoteConfigForm = ({ config, onChange }: WidgetConfigProps<NoteConfig>) => (
  <Stack>
    <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
    <EventPicker
      eventType="note"
      description={t("note.eventHint")}
      value={config.eventId}
      onChange={(eventId) => onChange({ ...config, eventId })}
    />
  </Stack>
);

export default NoteConfigForm;
