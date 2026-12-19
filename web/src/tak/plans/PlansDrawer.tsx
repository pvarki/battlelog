import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconArrowLeft, IconDownload, IconPlus, IconTrash, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { t } from "../../i18n/index.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { TakItem } from "../cot.ts";
import { download } from "../download.ts";
import type { Sender } from "../identity.ts";
import { InboxSection } from "../inbox/InboxSection.tsx";
import { ItemRow } from "../items/ItemRow.tsx";
import type { Mission } from "../missions/missions.ts";
import { PanelActions, PanelFooter, PanelMenu } from "../panel.tsx";
import { sendPlan } from "../send.ts";
import { kmlBlob } from "./overlay-files.ts";
import {
  createPlan,
  deletePlan,
  exportPlan,
  IMPORT_ACCEPT,
  importPlan,
  type Plan,
  type PlansState,
  publishPlan,
  removeFromPlan,
  renamePlan,
  setActivePlan,
} from "./plans.ts";
import { PublishToMission } from "./PublishToMission.tsx";

type Props = {
  state: PlansState;
  /** Drafts of a plan as map items, whether TAK changed the original since, and staged deletes. */
  draftsOf: (plan: Plan) => { item: TakItem; conflict: boolean; deleted: boolean }[];
  selectedUid: string | undefined;
  onPick: (item: TakItem) => void;
  /** Why publishing is unavailable, or undefined when it is. */
  publishReason: string | undefined;
  /** Named as the creator of drawings imported from overlay files, and the sender of plans sent to people. */
  sender: Sender;
  /** TAK users a plan can be sent to. */
  contacts: RecipientGroup[];
  missions: Mission[];
  /** Who this browser writes to TAK missions as; undefined without a callsign. */
  clientUid: string | undefined;
  /** The plan shown in full, or undefined for the list. */
  open: string | undefined;
  onOpen: (id: string | undefined) => void;
};

const PlanDetail = ({ plan, onBack, ...props }: Props & { plan: Plan; onBack: () => void }) => {
  const now = useNow(10_000);
  const [publishing, setPublishing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [removing, setRemoving] = useState<TakItem>();
  const active = props.state.activeId === plan.id;
  const drafts = props.draftsOf(plan);
  const conflicts = drafts.filter((d) => d.conflict).length;

  const publishAll = async () => {
    setPublishing(true);
    const { sent, kept } = await publishPlan(plan);
    setPublishing(false);
    notifications.show(
      kept
        ? {
            color: "warning",
            title: `${sent} sent, ${kept} not confirmed`,
            message: t("tak.plans.thoseStayInThePlan"),
          }
        : { color: "success", message: `Plan published: ${sent} items sent to TAK` },
    );
  };

  return (
    <Stack gap="xs" h="100%">
      <Group gap="xs" wrap="nowrap">
        <ActionIcon
          variant="subtle"
          color="gray"
          onClick={onBack}
          aria-label={t("tak.plans.backToPlans")}
        >
          <IconArrowLeft size={16} />
        </ActionIcon>
        <TextInput
          size="xs"
          style={{ flex: 1 }}
          aria-label={t("tak.plans.planName")}
          defaultValue={plan.name}
          onBlur={(e) =>
            e.currentTarget.value.trim() && renamePlan(plan, e.currentTarget.value.trim())
          }
        />
      </Group>
      <Button
        size="xs"
        variant={active ? "filled" : "default"}
        onClick={() => setActivePlan(active ? undefined : plan.id)}
      >
        {active ? t("tak.plans.drawingIntoThisPlanSwitch") : t("tak.plans.drawAndEditIntoThis")}
      </Button>
      <Text fz="xs" c="dimmed">
        {t("tak.plans.storedInThisBrowserOnly")}
      </Text>
      {conflicts > 0 && (
        <Text fz="xs" c="warning.4">
          {t("tak.plans.conflicts", { count: conflicts })}
        </Text>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {drafts.length === 0 ? (
          <Box py="md">
            <Placeholder
              title={t("tak.plans.emptyPlan")}
              detail={t("tak.plans.turnOnDrawAndEdit")}
            />
          </Box>
        ) : (
          drafts.map(({ item, conflict, deleted }) => (
            <Group key={item.uid} gap={4} wrap="nowrap">
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  textDecoration: deleted ? "line-through" : undefined,
                }}
              >
                <ItemRow
                  item={item}
                  now={now}
                  selected={item.uid === props.selectedUid}
                  onPick={() => props.onPick(item)}
                />
              </div>
              {deleted && (
                <Badge size="xs" color="danger" variant="outline">
                  {t("common.delete")}
                </Badge>
              )}
              {conflict && (
                <Badge size="xs" color="warning" variant="outline">
                  {t("tak.plans.changed")}
                </Badge>
              )}
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t("tak.plans.removeFromPlan", { name: item.callsign ?? item.uid })}
                onClick={() => setRemoving(item)}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))
        )}
      </ScrollArea>
      <Stack gap={4}>
        <Button
          size="xs"
          onClick={() => void publishAll()}
          loading={publishing}
          disabled={drafts.length === 0 || !!props.publishReason}
          title={props.publishReason}
        >
          {t("tak.plans.publishToTak", { count: drafts.length })}
        </Button>
        <Text fz="xs" c="dimmed">
          {t("tak.plans.everyoneOnTakSeesThe")}
        </Text>
      </Stack>
      {props.clientUid && (
        <Stack gap={4}>
          <PublishToMission
            plan={plan}
            drafts={drafts.map((d) => d.item)}
            missions={props.missions}
            clientUid={props.clientUid}
            disabledReason={props.publishReason}
          />
          <Text fz="xs" c="dimmed">
            {t("tak.plans.publishesThemAndFilesThem")}
          </Text>
        </Stack>
      )}
      <Stack gap={4}>
        <SendTo
          what={plan.name}
          contacts={props.contacts}
          note={t("tak.plans.itArrivesAsAData")}
          disabledReason={drafts.length === 0 ? t("tak.plans.thePlanIsEmpty") : props.publishReason}
          onSend={(callsigns) => sendPlan(plan, props.sender, callsigns)}
        />
        <Text fz="xs" c="dimmed">
          {t("tak.plans.onlyThePeopleYouPick")}
        </Text>
      </Stack>
      <Group gap="xs" grow>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() => download(exportPlan(plan), `${plan.name}.zip`)}
          disabled={drafts.length === 0}
        >
          {t("tak.plans.export")}
        </Button>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() =>
            download(
              kmlBlob(
                plan.name,
                drafts.map((d) => d.item),
              ),
              `${plan.name}.kml`,
            )
          }
          disabled={drafts.length === 0}
        >
          {t("tak.plans.kml")}
        </Button>
      </Group>
      <Button
        size="xs"
        variant="subtle"
        color="danger"
        leftSection={<IconTrash size={14} />}
        onClick={() => setDiscarding(true)}
      >
        {t("tak.plans.discardPlan")}
      </Button>
      <ConfirmDialog
        opened={!!removing}
        onClose={() => setRemoving(undefined)}
        title={t("tak.plans.removeFromPlanQuestion", {
          name: removing?.callsign ?? t("tak.plans.thisDraft"),
        })}
        confirmLabel={t("common.remove")}
        onConfirm={() => removing && removeFromPlan(plan, removing.uid)}
      >
        {t("tak.plans.theDraftExistsOnlyIn")}
      </ConfirmDialog>
      <ConfirmDialog
        opened={discarding}
        onClose={() => setDiscarding(false)}
        title={`Discard ${plan.name}?`}
        confirmLabel={t("tak.plans.discard")}
        onConfirm={() => deletePlan(plan)}
      >
        {drafts.length === 0
          ? t("tak.plans.thePlanIsEmpty2")
          : `Its ${drafts.length} draft${drafts.length === 1 ? "" : "s"} exist only in this browser and can't be recovered.`}
      </ConfirmDialog>
    </Stack>
  );
};

/** Plans: drafts kept in this browser and published to TAK together. */
export const PlansDrawer = (props: Props) => {
  const now = useNow(60_000);
  const importDialog = useFileDialog({
    accept: IMPORT_ACCEPT,
    multiple: true,
    resetOnOpen: true,
    onChange: (files) => {
      if (!files?.length) return;
      importPlan(Array.from(files), props.sender).then(
        (plan) => props.onOpen(plan.id),
        (err) =>
          notifications.show({
            color: "danger",
            title: t("tak.plans.couldnTImport"),
            message: String(err),
          }),
      );
    },
  });
  const open = props.state.plans.find((p) => p.id === props.open);
  if (open) return <PlanDetail {...props} plan={open} onBack={() => props.onOpen(undefined)} />;
  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconUpload size={14} />}
            title={t("tak.plans.aDataPackageKmlGpx")}
            onClick={importDialog.open}
          >
            {t("tak.plans.importPlan")}
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      {props.state.status === "failed" && props.state.activeId && (
        <Alert color="warning" variant="outline" p="xs">
          <Text fz="xs">{t("tak.plans.theActivePlanCouldnT")}</Text>
          <Group mt={6}>
            <Button size="xs" variant="default" onClick={() => setActivePlan(undefined)}>
              {t("tak.plans.switchToLive")}
            </Button>
          </Group>
        </Alert>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {props.state.plans.length === 0 ? (
          <Box py="md">
            <Placeholder
              title={t("tak.plans.noPlans")}
              detail={t("tak.plans.aPlanCollectsDrawingsAnd")}
            />
          </Box>
        ) : (
          props.state.plans.map((plan) => (
            <UnstyledButton key={plan.id} className="tak-row" onClick={() => props.onOpen(plan.id)}>
              <Group gap={6} wrap="nowrap">
                <Text fz="sm" fw={500} truncate style={{ flex: 1 }}>
                  {plan.name}
                </Text>
                {props.state.activeId === plan.id && (
                  <Badge size="xs" variant="filled">
                    {t("tak.plans.active")}
                  </Badge>
                )}
              </Group>
              <Text fz="xs" c="dimmed">
                {t("tak.common.items", { count: plan.entries.length })} ·{" "}
                {t("tak.plans.editedAgo", { age: formatAge(now - plan.updated) })}
              </Text>
            </UnstyledButton>
          ))
        )}
        <InboxSection onOpenPlan={props.onOpen} clientUid={props.clientUid} />
      </ScrollArea>
      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          onClick={() => props.onOpen(createPlan(`Plan ${props.state.plans.length + 1}`).id)}
        >
          {t("tak.plans.newPlan")}
        </Button>
      </PanelFooter>
    </Stack>
  );
};
