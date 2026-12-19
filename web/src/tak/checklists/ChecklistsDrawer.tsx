import {
  Box,
  Button,
  Group,
  Loader,
  Menu,
  Modal,
  ScrollArea,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useContext, useEffect, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { t } from "../../i18n/index.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { Sender } from "../identity.ts";
import type { MissionFile } from "../missions/missions.ts";
import { useWrite } from "../missions/shared.tsx";
import { PanelActions, PanelFooter, PanelMenu } from "../panel.tsx";
import {
  createTemplate,
  fetchActiveChecklists,
  fetchTemplates,
  startChecklist,
  templateName,
} from "./api.ts";
import { ChecklistDetail, ReadOnlyReason } from "./ChecklistDetail.tsx";
import { type Checklist, progress } from "./excheck.ts";

const POLL_MS = 60_000;

const NewButton = ({
  label,
  writer,
  onClick,
}: {
  label: string;
  writer: Sender | undefined;
  onClick: () => void;
}) => {
  const readOnlyReason = useContext(ReadOnlyReason);
  return (
    <Tooltip label={readOnlyReason} disabled={!!writer} withArrow>
      <Button
        size="xs"
        variant="default"
        leftSection={<IconPlus size={14} />}
        disabled={!writer}
        onClick={onClick}
      >
        {label}
      </Button>
    </Tooltip>
  );
};

const NewChecklist = ({
  writer,
  onStarted,
}: {
  writer: Sender | undefined;
  onStarted: (uid: string) => void;
}) => {
  const [opened, setOpened] = useState(false);
  const [templates, setTemplates] = useState<MissionFile[] | null>();
  const [templateUid, setTemplateUid] = useState<string | null>(null);
  const [name, setName] = useState("");
  const { busy, run } = useWrite();
  useEffect(() => {
    if (!opened) return;
    setTemplates(undefined);
    fetchTemplates().then(setTemplates, (err) => {
      console.warn("TAK checklist templates failed", err);
      setTemplates(null);
    });
  }, [opened]);
  const trimmed = name.trim();
  const start = async () => {
    if (!writer || !templateUid) return;
    let started: Checklist | undefined;
    const ok = await run("Checklist not started", async () => {
      started = await startChecklist(writer, templateUid, trimmed);
    });
    if (!ok || !started) return;
    setOpened(false);
    setName("");
    setTemplateUid(null);
    onStarted(started.uid);
  };
  return (
    <>
      <NewButton
        label={t("tak.checklists.newChecklist")}
        writer={writer}
        onClick={() => setOpened(true)}
      />
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t("tak.checklists.newChecklist")}
        centered
      >
        <Stack gap="sm">
          <Select
            label={t("dashboard.template")}
            placeholder={
              templates === undefined ? t("common.loading") : t("tak.checklists.pickATemplate")
            }
            data={(templates ?? []).map((t) => ({ value: t.uid, label: templateName(t) }))}
            value={templateUid}
            onChange={(value) => {
              setTemplateUid(value);
              const picked = templates?.find((t) => t.uid === value);
              if (picked && !trimmed) setName(templateName(picked));
            }}
            error={
              templates === null
                ? t("tak.checklists.couldnTLoadTemplatesFrom")
                : templates?.length === 0
                  ? t("tak.checklists.takHasNoTemplatesYet")
                  : undefined
            }
            comboboxProps={{ withinPortal: true }}
            data-autofocus
          />
          <TextInput
            label={t("common.name")}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              loading={busy}
              disabled={!templateUid || !trimmed}
              onClick={() => void start()}
            >
              {t("tak.checklists.start")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};

const NewTemplate = ({
  writer,
  opened,
  onClose,
}: {
  writer: Sender | undefined;
  opened: boolean;
  onClose: () => void;
}) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [taskText, setTaskText] = useState("");
  const { busy, run } = useWrite();
  const trimmed = name.trim();
  const tasks = taskText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const create = async () => {
    if (!writer) return;
    const template = { name: trimmed, description: description.trim(), tasks };
    if (await run("Template not created", () => createTemplate(writer, template))) {
      onClose();
      setName("");
      setDescription("");
      setTaskText("");
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t("tak.checklists.newTemplate")} centered>
      <Stack gap="sm">
        <TextInput
          label={t("common.name")}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          data-autofocus
        />
        <Textarea
          label={t("common.description")}
          autosize
          minRows={2}
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />
        <Textarea
          label={t("tak.checklists.tasks")}
          description={t("tak.checklists.onePerLine")}
          autosize
          minRows={5}
          value={taskText}
          onChange={(e) => setTaskText(e.currentTarget.value)}
        />
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            size="xs"
            loading={busy}
            disabled={!trimmed || tasks.length === 0}
            onClick={() => void create()}
          >
            {t("common.create")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

const ChecklistList = ({
  checklists,
  onOpen,
}: {
  checklists: Checklist[] | null | undefined;
  onOpen: (uid: string) => void;
}) => {
  const now = useNow(10_000);
  if (checklists === undefined) return <Loader size="xs" m="xs" />;
  if (checklists === null || checklists.length === 0)
    return (
      <Box py="md">
        {checklists === null ? (
          <Placeholder
            title={t("tak.checklists.couldnTLoadChecklistsFrom")}
            detail={t("tak.checklists.theListIsFetchedAgain")}
          />
        ) : (
          <Placeholder
            title={t("tak.checklists.noActiveChecklists")}
            detail={t("tak.checklists.newChecklistStartsOneFrom")}
          />
        )}
      </Box>
    );
  return (
    <ScrollArea style={{ flex: 1, minHeight: 0 }} offsetScrollbars="present">
      {checklists.map((checklist) => {
        const { done, total } = progress(checklist);
        const started = checklist.startTime ? Date.parse(checklist.startTime) : Number.NaN;
        return (
          <UnstyledButton
            key={checklist.uid}
            className="tak-row"
            display="block"
            w="100%"
            onClick={() => onOpen(checklist.uid)}
          >
            <Text fz="sm" fw={500} truncate>
              {checklist.name}
            </Text>
            <Text fz="xs" c="dimmed" truncate>
              {t("tak.checklists.complete", { done, total })}
              {checklist.templateName ? ` · ${checklist.templateName}` : ""}
              {Number.isNaN(started)
                ? ""
                : t("tak.checklists.startedAgo", { age: formatAge(now - started) })}
            </Text>
          </UnstyledButton>
        );
      })}
    </ScrollArea>
  );
};

/** ExCheck: TAK's shared checklists, started from templates and ticked off by anyone. */
export const ChecklistsDrawer = ({
  writer,
  readOnlyReason,
}: {
  writer: Sender | undefined;
  /** Shown on disabled controls when there's no writer. */
  readOnlyReason: string;
}) => (
  <ReadOnlyReason.Provider value={readOnlyReason}>
    <Checklists writer={writer} />
  </ReadOnlyReason.Provider>
);

const Checklists = ({ writer }: { writer: Sender | undefined }) => {
  const [open, setOpen] = useState<string>();
  const [templateOpen, setTemplateOpen] = useState(false);
  const readOnlyReason = useContext(ReadOnlyReason);
  const [checklists, setChecklists] = useState<Checklist[] | null>();
  const writerUid = writer?.uid;
  useEffect(() => {
    if (open) return;
    let current = true;
    const load = () =>
      fetchActiveChecklists(writerUid).then(
        (loaded) => current && setChecklists(loaded),
        (err) => {
          console.warn("TAK checklists failed", err);
          if (current) setChecklists((known) => known ?? null);
        },
      );
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [open, writerUid]);
  if (open) return <ChecklistDetail uid={open} writer={writer} onBack={() => setOpen(undefined)} />;
  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconPlus size={14} />}
            disabled={!writer}
            title={writer ? undefined : readOnlyReason}
            onClick={() => setTemplateOpen(true)}
          >
            {t("tak.checklists.newTemplate2")}
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      <NewTemplate writer={writer} opened={templateOpen} onClose={() => setTemplateOpen(false)} />
      <ChecklistList checklists={checklists} onOpen={setOpen} />
      <PanelFooter>
        <NewChecklist writer={writer} onStarted={setOpen} />
      </PanelFooter>
    </Stack>
  );
};
