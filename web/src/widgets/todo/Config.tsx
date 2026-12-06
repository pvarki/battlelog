import { Stack } from "@mantine/core";
import { EventPicker } from "../../dashboard/EventPicker.tsx";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import type { TodoConfig } from "./widget.ts";

const TodoConfigForm = ({ config, onChange }: WidgetConfigProps<TodoConfig>) => (
  <Stack>
    <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
    <EventPicker
      eventType="todo"
      description={t("todo.eventHint")}
      value={config.eventId}
      onChange={(eventId) => onChange({ ...config, eventId })}
    />
  </Stack>
);

export default TodoConfigForm;
