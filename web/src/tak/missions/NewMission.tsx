import {
  Button,
  Chip,
  Group,
  Input,
  Modal,
  PasswordInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconCheck, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { fetchGroups } from "../groups.ts";
import { asHashtags, expirationOf, KEEP_FOR, ROLES_EXPLAINED } from "./dashboard.ts";
import { MISSION_ROLES, type MissionRole, ROLE_LABELS } from "./missions.ts";
import { useWrite } from "./shared.tsx";
import { createMission } from "./writes.ts";

/** The groups the user's certificate puts them in, each once; TAK lists one per direction. */
const useMyGroups = (opened: boolean) => {
  const [groups, setGroups] = useState<string[]>();
  useEffect(() => {
    if (!opened) return;
    const abort = new AbortController();
    fetchGroups(abort.signal).then(
      (all) => setGroups([...new Set(all.filter((g) => g.active).map((g) => g.name))]),
      () => setGroups([]),
    );
    return () => abort.abort();
  }, [opened]);
  return groups;
};

// Read-only first: ATAK's docs advise against making every subscriber an owner.
const roleChoices = [...MISSION_ROLES].reverse().map((role) => ({
  value: role,
  label: ROLE_LABELS[role],
}));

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
  const [keepFor, setKeepFor] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>();
  const myGroups = useMyGroups(opened);
  const groups = picked ?? myGroups ?? [];
  const { busy, run } = useWrite();
  const trimmed = name.trim();
  const reset = () => {
    setName("");
    setDescription("");
    setDefaultRole("MISSION_SUBSCRIBER");
    setInviteOnly(false);
    setPasswordText("");
    setKeepFor("");
    setHashtags([]);
    setPicked(undefined);
  };
  const create = async () => {
    if (!clientUid) return;
    const settings = {
      description: description.trim(),
      defaultRole,
      inviteOnly,
      password: password || undefined,
      groups,
      expiration: expirationOf(keepFor),
      keywords: asHashtags(hashtags),
    };
    if (await run("Feed not created", () => createMission(trimmed, settings, clientUid))) {
      setOpened(false);
      reset();
      onCreated(trimmed);
    }
  };
  return (
    <>
      <Tooltip
        label="No callsign: open BattleOps from the deploy app to create feeds"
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
          New feed
        </Button>
      </Tooltip>
      <Modal opened={opened} onClose={() => setOpened(false)} title="New feed" centered>
        <Stack gap="sm">
          <TextInput
            label="Name"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            error={trimmed.includes("/") ? "A name can't contain /" : undefined}
            data-autofocus
          />
          <Textarea
            label="Description"
            autosize
            minRows={1}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
          />
          <Input.Wrapper
            label="Groups that can see it"
            description={myGroups?.length === 0 ? "TAK gives it your own groups" : undefined}
          >
            <Chip.Group multiple value={groups} onChange={setPicked}>
              <Group gap={6} mt={4}>
                {(myGroups ?? []).map((group) => (
                  <Chip key={group} value={group} size="xs" variant="outline">
                    {group}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Input.Wrapper
            label="New subscribers are"
            description={ROLES_EXPLAINED}
            inputWrapperOrder={["label", "input", "description"]}
          >
            <SegmentedControl
              fullWidth
              size="xs"
              data={roleChoices}
              value={defaultRole}
              onChange={(value) => setDefaultRole(value as MissionRole)}
            />
          </Input.Wrapper>
          <Group grow align="flex-start">
            <PasswordInput
              label="Password (optional)"
              placeholder="None"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPasswordText(e.currentTarget.value)}
            />
            <Select
              label="Keep for"
              data={KEEP_FOR}
              value={keepFor}
              onChange={(value) => setKeepFor(value ?? "")}
              allowDeselect={false}
              comboboxProps={{ withinPortal: true }}
            />
          </Group>
          <TagsInput
            label="Hashtags"
            description="Added to the feed's keywords, searchable in ATAK"
            inputWrapperOrder={["label", "input", "description"]}
            placeholder="#recon_2012"
            value={hashtags}
            onChange={(tags) => setHashtags(asHashtags(tags))}
          />
          <Switch
            label="Invite-only"
            description="Hidden from other users until you invite them"
            checked={inviteOnly}
            onChange={(e) => setInviteOnly(e.currentTarget.checked)}
          />
          <Text fz="xs" c="dimmed">
            You're its owner and can delete it later.
          </Text>
          <Group gap="xs">
            <Button
              size="xs"
              leftSection={<IconCheck size={14} />}
              loading={busy}
              disabled={
                !trimmed || trimmed.includes("/") || (!!myGroups?.length && groups.length === 0)
              }
              onClick={() => void create()}
            >
              Create and subscribe
            </Button>
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>
              Cancel
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
