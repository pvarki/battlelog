import { TextInput } from "@mantine/core";
import { optionalText } from "../form-utils.ts";
import { t } from "../i18n/index.ts";

/**
 * The optional widget title rendered by WidgetWrapper. maxLength matches the
 * config schemas' `title: max(100)` so typing can't produce an invalid config.
 */
export const TitleInput = ({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (title: string | undefined) => void;
}) => (
  <TextInput
    label={t("widget.title")}
    placeholder={t("widget.titlePlaceholder")}
    maxLength={100}
    value={value ?? ""}
    onChange={(e) => onChange(optionalText(e.currentTarget.value))}
  />
);
