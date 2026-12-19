import { Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { IconCopy } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../../i18n/index.ts";
import type { Mission } from "./missions.ts";
import { useWrite } from "./shared.tsx";
import { copyMission } from "./writes.ts";

export const CopyMission = ({
  mission,
  clientUid,
  disabled,
  onCopied,
}: {
  mission: Mission;
  clientUid: string;
  disabled: boolean;
  onCopied: (name: string) => void;
}) => {
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const [password, setPasswordText] = useState("");
  const { busy, run } = useWrite();
  const trimmed = name.trim();
  const open = () => {
    setName(`${mission.name} copy`);
    setPasswordText("");
    setOpened(true);
  };
  const copy = async () => {
    const done = await run("Feed not copied", () =>
      copyMission(mission, trimmed, clientUid, password || undefined),
    );
    if (!done) return;
    setOpened(false);
    onCopied(trimmed);
  };
  return (
    <>
      <Button
        size="xs"
        variant="default"
        leftSection={<IconCopy size={14} />}
        disabled={disabled}
        onClick={open}
      >
        {t("tak.missions.copyFeed")}
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t("tak.missions.copyFeed")}
        centered
      >
        <Stack gap="sm">
          <TextInput
            label={t("common.name")}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            error={trimmed.includes("/") ? t("tak.missions.aNameCanTContain") : undefined}
            data-autofocus
          />
          <PasswordInput
            label={t("tak.missions.password")}
            description={
              mission.passwordProtected
                ? t("tak.missions.theOriginalSPasswordIsn")
                : t("tak.missions.optionalSubscribersMustEnterIt")
            }
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPasswordText(e.currentTarget.value)}
          />
          <Text fz="xs" c="dimmed">
            {t("tak.missions.theCopyStartsWithThis")}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              loading={busy}
              disabled={!trimmed || trimmed.includes("/")}
              onClick={() => void copy()}
            >
              {t("chat.copy")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
