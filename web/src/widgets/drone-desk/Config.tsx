import { Stack } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import type { DroneDeskConfig } from "./widget.ts";

const DroneDeskConfigForm = ({ config, onChange }: WidgetConfigProps<DroneDeskConfig>) => (
  <Stack>
    <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
  </Stack>
);

export default DroneDeskConfigForm;
