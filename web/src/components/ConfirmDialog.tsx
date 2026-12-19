import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type ReactNode, useState } from "react";

type Props = {
  opened: boolean;
  /** A question naming what happens, e.g. `Delete "Ops"?` */
  title: string;
  /** What follows from it, especially what can't be undone. */
  children: ReactNode;
  /** The verb on the button, e.g. "Delete"; never "OK". */
  confirmLabel: string;
  /** A word the user must type first, for what wipes too much to undo by mistake. */
  typeToConfirm?: string;
  onConfirm: () => void;
  onClose: () => void;
};

/** The app's one confirmation for destructive actions; Cancel takes the focus. */
export const ConfirmDialog = ({
  opened,
  title,
  children,
  confirmLabel,
  typeToConfirm,
  onConfirm,
  onClose,
}: Props) => {
  const [typed, setTyped] = useState("");
  const confirmed = !typeToConfirm || typed.trim().toUpperCase() === typeToConfirm;
  const close = () => {
    setTyped("");
    onClose();
  };
  const confirm = () => {
    if (!confirmed) return;
    close();
    onConfirm();
  };
  return (
    <Modal opened={opened} onClose={close} title={title} centered>
      <Stack
        gap="sm"
        // Let Escape dismiss only the confirmation when it opens inside a drawer.
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) close();
        }}
      >
        <Text fz="sm" component="div">
          {children}
        </Text>
        {typeToConfirm && (
          <TextInput
            size="xs"
            label={`Type ${typeToConfirm} to confirm`}
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && confirm()}
            data-mantine-stop-propagation="true"
            autoComplete="off"
            spellCheck={false}
            data-autofocus
          />
        )}
        <Group justify="flex-end" gap="xs">
          <Button
            data-mantine-stop-propagation="true"
            size="xs"
            variant="default"
            onClick={close}
            data-autofocus={!typeToConfirm}
          >
            Cancel
          </Button>
          <Button
            data-mantine-stop-propagation="true"
            size="xs"
            color="danger"
            disabled={!confirmed}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
