import { Checkbox } from "@mantine/core";

/** WinTAK's "Include attachments?", asked inside the send or add dialog. */
export const IncludeAttachments = ({
  count,
  description,
  checked,
  onChange,
}: {
  count: number;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) =>
  count > 0 && (
    <Checkbox
      size="xs"
      label={`Include attachment${count === 1 ? "" : "s"} (${count})`}
      description={description}
      checked={checked}
      onChange={(e) => onChange(e.currentTarget.checked)}
    />
  );
