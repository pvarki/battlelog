import { Button, Group, Modal, Stack, Textarea } from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import { useStoredSetting } from "../../stored-setting.ts";

const DEFAULT_PHRASES = ["Roger", "Moving", "In position", "At checkpoint"];

/** One per line, blank lines dropped. */
export const phrasesFrom = (text: string) => [
  ...new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  ),
];

/**
 * ATAK's GeoChat quick keys: a tap adds the phrase to the message being
 * written, to send as it is or with more. Edited per browser.
 */
export const QuickPhrases = ({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (phrase: string) => void;
}) => {
  const [phrases, setPhrases] = useStoredSetting<string[]>({
    key: "battleops.tak.chatPhrases",
    defaultValue: DEFAULT_PHRASES,
  });
  const [editing, setEditing] = useState<string>();

  return (
    <Group gap={6} className="tak-chat-phrases">
      {phrases.map((phrase) => (
        <Button
          key={phrase}
          size="compact-xs"
          variant="default"
          radius="xl"
          disabled={disabled}
          onClick={() => onPick(phrase)}
        >
          {phrase}
        </Button>
      ))}
      <Button
        size="compact-xs"
        variant="subtle"
        color="gray"
        radius="xl"
        leftSection={<IconPencil size={14} />}
        onClick={() => setEditing(phrases.join("\n"))}
      >
        Edit
      </Button>
      <Modal
        opened={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title="Quick phrases"
        centered
      >
        <Stack gap="sm">
          <Textarea
            size="xs"
            label="One phrase per line"
            autosize
            minRows={4}
            value={editing ?? ""}
            onChange={(e) => setEditing(e.currentTarget.value)}
            data-autofocus
          />
          <Group justify="space-between" gap="xs">
            <Button
              size="xs"
              variant="default"
              onClick={() => setEditing(DEFAULT_PHRASES.join("\n"))}
            >
              Reset
            </Button>
            <Group gap="xs">
              <Button size="xs" variant="default" onClick={() => setEditing(undefined)}>
                Cancel
              </Button>
              <Button
                size="xs"
                onClick={() => {
                  setPhrases(phrasesFrom(editing ?? ""));
                  setEditing(undefined);
                }}
              >
                Save
              </Button>
            </Group>
          </Group>
        </Stack>
      </Modal>
    </Group>
  );
};
