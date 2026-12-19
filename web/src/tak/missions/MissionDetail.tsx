import {
  ActionIcon,
  Anchor,
  Badge,
  Box,
  Button,
  FileButton,
  Group,
  Loader,
  PasswordInput,
  ScrollArea,
  Stack,
  Switch,
  TagsInput,
  Text,
} from "@mantine/core";
import { IconArrowLeft, IconDownload, IconTrash, IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { t } from "../../i18n/index.ts";
import { formatAge, formatDate } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { download } from "../download.ts";
import { labelOf } from "../items.ts";
import { ItemRow } from "../items/ItemRow.tsx";
import { CopyMission } from "./CopyMission.tsx";
import { MissionFamily } from "./MissionFamily.tsx";
import { MissionLayers } from "./MissionLayers.tsx";
import { MissionLog, NewLogEntry } from "./MissionLog.tsx";
import { MissionMembers } from "./MissionMembers.tsx";
import {
  fetchMissionExport,
  fileUrl,
  type Mission,
  type MissionExport,
  ROLE_LABELS,
} from "./missions.ts";
import type { MissionsDrawerProps } from "./MissionsDrawer.tsx";
import { RemoveButton, Section, useWrite } from "./shared.tsx";
import {
  addFile,
  addLogEntry,
  canDelete,
  canWriteAs,
  deleteMission,
  loadSubscription,
  removeFile,
  removeItem,
  setKeywords,
  subscribe,
  unsubscribe,
  useSubscriptions,
} from "./writes.ts";

const formatSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1_048_576
      ? `${Math.round(bytes / 1024)} kB`
      : `${(bytes / 1_048_576).toFixed(1)} MB`;

const DeleteMission = ({
  mission,
  disabled,
  onDelete,
}: {
  mission: Mission;
  disabled: boolean;
  onDelete: () => void;
}) => {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button
        size="xs"
        variant="light"
        color="danger"
        leftSection={<IconTrash size={14} />}
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        {t("tak.missions.deleteFeed")}
      </Button>
      <ConfirmDialog
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${mission.name}?`}
        confirmLabel={t("common.delete")}
        onConfirm={onDelete}
      >
        {t("tak.missions.theFeedIsRemovedFrom")}
      </ConfirmDialog>
    </>
  );
};

export const MissionDetail = ({
  mission,
  ...props
}: MissionsDrawerProps & { mission: Mission }) => {
  const now = useNow(10_000);
  const { busy, run } = useWrite();
  const [logKey, setLogKey] = useState(0);
  const [password, setPasswordText] = useState("");
  const [keywordDraft, setKeywordDraft] = useState<string[]>();
  const { clientUid } = props;
  const subscription = useSubscriptions().get(mission.name);
  const subscribed = !!subscription;
  const role = subscription?.role;
  const owner = role === "MISSION_OWNER";
  const writable = !!clientUid && subscribed && canWriteAs(role);
  const canWrite = writable && !busy;
  useEffect(() => {
    if (clientUid)
      void loadSubscription(mission.name, clientUid, { fresh: true }).catch(() => undefined);
  }, [mission.name, clientUid]);
  const contents = props.state.contents.get(mission.name);
  const creator =
    mission.creatorUid && (props.callsignOf(mission.creatorUid) ?? mission.creatorUid);
  const exportAs = (kind: MissionExport, fileName: string) =>
    void run("Couldn't export the feed", async () =>
      download(await fetchMissionExport(mission.name, kind), fileName),
    );
  return (
    <Stack gap="xs" h="100%">
      <Group gap="xs" wrap="nowrap">
        <ActionIcon
          variant="subtle"
          color="gray"
          onClick={() => props.onOpen(undefined)}
          aria-label={t("tak.missions.backToFeeds")}
        >
          <IconArrowLeft size={16} />
        </ActionIcon>
        <Text fw={600} truncate>
          {mission.name}
        </Text>
      </Group>
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        <Stack gap="sm">
          {mission.description && (
            <Text fz="sm" style={{ whiteSpace: "pre-wrap" }}>
              {mission.description}
            </Text>
          )}
          <Text fz="xs" c="dimmed">
            {t("tak.missions.created", { date: formatDate(mission.createTime) })}
            {creator ? t("tak.missions.createdBy", { name: creator }) : ""}
            {mission.inviteOnly ? t("tak.missions.inviteOnlySuffix") : ""}
            {mission.passwordProtected ? t("tak.missions.passwordProtected2") : ""}
          </Text>
          {writable ? (
            <TagsInput
              size="xs"
              aria-label={t("tak.missions.keywords")}
              placeholder={t("tak.missions.addKeyword")}
              value={keywordDraft ?? mission.keywords}
              disabled={busy}
              onChange={(keywords) => {
                setKeywordDraft(keywords);
                void run("Keywords not saved", () =>
                  setKeywords(mission.name, keywords, clientUid),
                ).then(() => setKeywordDraft(undefined));
              }}
            />
          ) : (
            mission.keywords.length > 0 && (
              <Group gap={4}>
                {mission.keywords.map((k) => (
                  <Badge key={k} size="xs" variant="outline" color="gray">
                    {k}
                  </Badge>
                ))}
              </Group>
            )
          )}
          <MissionFamily
            mission={mission}
            missions={props.state.missions ?? []}
            onOpen={props.onOpen}
            clientUid={clientUid}
            owner={owner}
          />
          <Switch
            size="xs"
            label={t("tak.missions.showOnTheMap")}
            checked={props.shown.has(mission.name)}
            onChange={() => props.onToggleShown(mission.name)}
          />
          {clientUid ? (
            <Group gap="xs" align="flex-end">
              {mission.passwordProtected && !subscribed && (
                <PasswordInput
                  size="xs"
                  style={{ flex: 1, minWidth: 120 }}
                  placeholder={t("tak.missions.feedPassword")}
                  aria-label={t("tak.missions.feedPassword")}
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPasswordText(e.currentTarget.value)}
                />
              )}
              <Button
                size="xs"
                variant={subscribed ? "default" : "filled"}
                disabled={busy}
                onClick={() =>
                  void (subscribed
                    ? run("Couldn't unsubscribe", () => unsubscribe(mission.name, clientUid))
                    : run("Couldn't subscribe", () =>
                        subscribe(mission.name, clientUid, password || undefined, mission),
                      ).then((ok) => ok && setPasswordText("")))
                }
              >
                {subscribed ? t("tak.missions.unsubscribe") : t("tak.missions.subscribe")}
              </Button>
              {role && (
                <Text fz="xs" c="dimmed">
                  {t("tak.missions.yourRole", { role: ROLE_LABELS[role] })}
                </Text>
              )}
              {canDelete(mission, clientUid, role) && (
                <DeleteMission
                  mission={mission}
                  disabled={busy}
                  onDelete={() =>
                    void run("Feed not deleted", () => deleteMission(mission, clientUid)).then(
                      (ok) => ok && props.onOpen(undefined),
                    )
                  }
                />
              )}
            </Group>
          ) : (
            <Text fz="xs" c="dimmed">
              {t("tak.missions.noCallsignOpenBattlelogFrom")}
            </Text>
          )}
          <Group gap="xs">
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              disabled={busy}
              onClick={() => exportAs("kml", `${mission.name}.kml`)}
            >
              {t("tak.missions.downloadKml")}
            </Button>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              disabled={busy}
              onClick={() => exportAs("archive", `${mission.name}.zip`)}
            >
              {t("tak.missions.downloadArchive")}
            </Button>
            {clientUid && (
              <CopyMission
                mission={mission}
                clientUid={clientUid}
                disabled={busy}
                onCopied={props.onOpen}
              />
            )}
          </Group>
          {clientUid && !subscribed && (
            <Text fz="xs" c="dimmed">
              {t("tak.missions.subscribeToAddItemsFiles")}
            </Text>
          )}
          {subscribed && !writable && (
            <Text fz="xs" c="dimmed">
              {t("tak.missions.youReAReadOnly")}
            </Text>
          )}
          <Section
            title={`Items ${contents?.kind === "loaded" ? contents.items.length : mission.itemUids.length}`}
          >
            {contents?.kind === "no-access" && (
              <Box py="md">
                <Placeholder
                  title={t("tak.missions.takDidnTLetYou")}
                  detail={
                    mission.passwordProtected || mission.inviteOnly
                      ? t("tak.missions.passwordOrInvitationNeeded")
                      : t("tak.missions.yourTakUserHasNo")
                  }
                />
              </Box>
            )}
            {contents?.kind === "failed" && (
              <Box py="md">
                <Placeholder
                  title={t("tak.missions.couldnTLoadTheItems")}
                  detail={t("tak.missions.theyAreFetchedAgainAutomatically")}
                />
              </Box>
            )}
            {(contents === undefined || contents.kind === "loading") && <Loader size="xs" m="xs" />}
            {contents?.kind === "loaded" && contents.items.length < mission.itemUids.length && (
              <Text fz="xs" c="dimmed" px="xs">
                {t("tak.missions.notMapItems", {
                  count: mission.itemUids.length - contents.items.length,
                })}
              </Text>
            )}
            {contents?.kind === "loaded" &&
              contents.items.map((item) => (
                <Group key={item.uid} gap={4} wrap="nowrap">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <ItemRow
                      item={item}
                      now={now}
                      selected={item.uid === props.selectedUid}
                      onPick={() => props.onPick(item)}
                    />
                  </div>
                  {writable && (
                    <RemoveButton
                      label={t("tak.missions.removeItemFromFeed", { name: labelOf(item) })}
                      disabled={!canWrite}
                      onClick={() =>
                        void run("Item not removed", () =>
                          removeItem(mission.name, item.uid, clientUid),
                        )
                      }
                    />
                  )}
                </Group>
              ))}
            {contents?.kind === "loaded" && contents.items.length === 0 && writable && (
              <Text fz="xs" c="dimmed" p="xs">
                {t("tak.missions.addItemsFromTheirDetails")}
              </Text>
            )}
          </Section>
          <Section title={`Files ${mission.files.length}`}>
            {mission.files.map((file) => (
              <Group key={file.uid} gap={4} wrap="nowrap" className="tak-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Anchor
                    fz="sm"
                    href={fileUrl(file)}
                    download={file.name}
                    style={{ overflowWrap: "anywhere" }}
                  >
                    {file.name}
                  </Anchor>
                  <Text fz="xs" c="dimmed">
                    {formatSize(file.size)} · {t("time.ago", { age: formatAge(now - file.time) })}
                    {file.submitter ? ` · ${file.submitter}` : ""}
                  </Text>
                </div>
                {writable && (
                  <RemoveButton
                    label={t("tak.missions.removeItemFromFeed", { name: file.name })}
                    disabled={!canWrite}
                    onClick={() =>
                      void run("File not removed", () =>
                        removeFile(mission.name, file.hash, clientUid),
                      )
                    }
                  />
                )}
              </Group>
            ))}
            {writable && (
              <FileButton
                onChange={(file) =>
                  file && void run("File not added", () => addFile(mission.name, file, clientUid))
                }
              >
                {(fileProps) => (
                  <Button
                    {...fileProps}
                    size="xs"
                    variant="default"
                    leftSection={<IconUpload size={14} />}
                    disabled={!canWrite}
                  >
                    {t("tak.missions.uploadFile")}
                  </Button>
                )}
              </FileButton>
            )}
          </Section>
          <MissionLayers mission={mission} />
          <Section title={t("tak.missions.log")}>
            {writable && (
              <NewLogEntry
                disabled={!canWrite}
                onAdd={async (text) => {
                  const ok = await run("Log entry not added", () =>
                    addLogEntry(mission.name, text, clientUid),
                  );
                  if (ok) setLogKey((k) => k + 1);
                  return ok;
                }}
              />
            )}
            <MissionLog key={logKey} name={mission.name} callsignOf={props.callsignOf} />
          </Section>
          {clientUid && (
            <MissionMembers
              key={mission.name}
              mission={mission}
              clientUid={clientUid}
              owner={owner}
              callsignOf={props.callsignOf}
            />
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
