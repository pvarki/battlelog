import {
  Button,
  Group,
  Modal,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../../i18n/index.ts";
import type { MissionRole } from "./missions.ts";
import { roleOptions, useWrite } from "./shared.tsx";
import { createMission } from "./writes.ts";

export const NewMission = ({
  clientUid,
  onCreated,
}: {
  clientUid: string | undefined;
  onCreated: (name: string) => void;
}) => {
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [defaultRole, setDefaultRole] = useState<MissionRole>("MISSION_SUBSCRIBER");
  const [inviteOnly, setInviteOnly] = useState(false);
  const [password, setPasswordText] = useState("");
  const { busy, run } = useWrite();
  const trimmed = name.trim();
  const create = async () => {
    if (!clientUid) return;
    const settings = {
      description: description.trim(),
      defaultRole,
      inviteOnly,
      password: password || undefined,
    };
    if (await run("Feed not created", () => createMission(trimmed, settings, clientUid))) {
      setOpened(false);
      setName("");
      setDescription("");
      setDefaultRole("MISSION_SUBSCRIBER");
      setInviteOnly(false);
      setPasswordText("");
      onCreated(trimmed);
    }
  };
  return (
    <>
      <Tooltip
        label={t("tak.missions.noCallsignOpenBattlelogFrom2")}
        disabled={!!clientUid}
        withArrow
      >
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          disabled={!clientUid}
          onClick={() => setOpened(true)}
        >
          {t("tak.missions.newFeed")}
        </Button>
      </Tooltip>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t("tak.missions.newFeed")}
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
          <Textarea
            label={t("common.description")}
            autosize
            minRows={2}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
          />
          <Select
            label={t("tak.missions.newSubscribersJoinAs")}
            data={roleOptions}
            value={defaultRole}
            onChange={(value) => value && setDefaultRole(value as MissionRole)}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
          />
          <PasswordInput
            label={t("tak.missions.password")}
            description={t("tak.missions.optionalSubscribersMustEnterIt")}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPasswordText(e.currentTarget.value)}
          />
          <Switch
            label={t("tak.missions.inviteOnly")}
            description={t("tak.missions.hiddenFromOtherUsersUntil")}
            checked={inviteOnly}
            onChange={(e) => setInviteOnly(e.currentTarget.checked)}
          />
          <Text fz="xs" c="dimmed">
            {inviteOnly ? t("tak.missions.onlyInvitedSee") : t("tak.missions.everyoneSees")}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              loading={busy}
              disabled={!trimmed || trimmed.includes("/")}
              onClick={() => void create()}
            >
              {t("common.create")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
