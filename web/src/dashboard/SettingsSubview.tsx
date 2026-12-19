import { ActionIcon, Group, Stack, Text } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/**
 * Where a settings sub-view puts its header: the drawer's title. `null` (inside
 * a tab, or with no drawer) keeps the header above the sub-view.
 */
export const SettingsHeaderSlot = createContext<HTMLElement | null>(null);

/** A second level of a widget's settings, with a way back. */
export const SettingsSubview = ({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) => {
  const slot = useContext(SettingsHeaderSlot);
  const header = (
    <Group gap="xs" wrap="nowrap">
      <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Back" onClick={onBack}>
        <IconArrowLeft size={16} />
      </ActionIcon>
      <Text fw={600} truncate>
        {title}
      </Text>
    </Group>
  );
  return (
    <Stack gap="xs">
      {slot ? createPortal(header, slot) : header}
      {children}
    </Stack>
  );
};
