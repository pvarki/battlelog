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
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { CotEvent, TakItem } from "../cot.ts";
import { download } from "../download.ts";
import type { Sender } from "../identity.ts";
import { InboxSection } from "../inbox/InboxSection.tsx";
import { count } from "../items.ts";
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
  /**
   * Hears what a published plan sent to TAK, and the feed that has it already, so the feeds that hold
   * a changed item can be told of the change.
   */
  onPublished?: (events: CotEvent[], except?: string) => void;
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
    const { sent, kept, published } = await publishPlan(plan);
    setPublishing(false);
    props.onPublished?.(published);
    notifications.show(
      kept
        ? {
            color: "warning",
            title: `${sent} sent, ${kept} not confirmed`,
            message: "Those stay in the plan; publish again to retry.",
          }
        : { color: "success", message: `Plan published: ${sent} items sent to TAK` },
    );
  };

  return (
    <Stack gap="xs" h="100%">
      <Group gap="xs" wrap="nowrap">
        <ActionIcon variant="subtle" color="gray" onClick={onBack} aria-label="Back to plans">
          <IconArrowLeft size={16} />
        </ActionIcon>
        <TextInput
          size="xs"
          style={{ flex: 1 }}
          aria-label="Plan name"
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
        {active ? "Drawing into this plan — switch to Live" : "Draw and edit into this plan"}
      </Button>
      <Text fz="xs" c="dimmed">
        Stored in this browser only. Nothing reaches TAK until you publish.
      </Text>
      {conflicts > 0 && (
        <Text fz="xs" c="warning.4">
          {conflicts} item{conflicts > 1 ? "s" : ""} changed in TAK after you edited{" "}
          {conflicts > 1 ? "them" : "it"}; publishing overwrites those changes.
        </Text>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {drafts.length === 0 ? (
          <Box py="md">
            <Placeholder
              title="Empty plan"
              detail='Turn on "Draw and edit into this plan", then draw or edit items.'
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
                  Delete
                </Badge>
              )}
              {conflict && (
                <Badge size="xs" color="warning" variant="outline">
                  Changed
                </Badge>
              )}
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Remove ${item.callsign ?? item.uid} from the plan`}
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
          Publish {drafts.length} to TAK
        </Button>
        <Text fz="xs" c="dimmed">
          Everyone on TAK sees the items now, and they leave the plan.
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
            onPublished={props.onPublished}
          />
          <Text fz="xs" c="dimmed">
            Publishes them and files them in a Data Sync feed, for those who follow it.
          </Text>
        </Stack>
      )}
      <Stack gap={4}>
        <SendTo
          what={plan.name}
          contacts={props.contacts}
          note="It arrives as a data package; the plan stays a draft here."
          disabledReason={drafts.length === 0 ? "The plan is empty" : props.publishReason}
          onSend={(callsigns) => sendPlan(plan, props.sender, callsigns)}
        />
        <Text fz="xs" c="dimmed">
          Only the people you pick get a copy to import; nothing is published.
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
          Export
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
          KML
        </Button>
      </Group>
      <Button
        size="xs"
        variant="subtle"
        color="danger"
        leftSection={<IconTrash size={14} />}
        onClick={() => setDiscarding(true)}
      >
        Discard plan
      </Button>
      <ConfirmDialog
        opened={!!removing}
        onClose={() => setRemoving(undefined)}
        title={`Remove ${removing?.callsign ?? "this draft"} from the plan?`}
        confirmLabel="Remove"
        onConfirm={() => removing && removeFromPlan(plan, removing.uid)}
      >
        The draft exists only in this browser and can't be recovered.
      </ConfirmDialog>
      <ConfirmDialog
        opened={discarding}
        onClose={() => setDiscarding(false)}
        title={`Discard ${plan.name}?`}
        confirmLabel="Discard"
        onConfirm={() => deletePlan(plan)}
      >
        {drafts.length === 0
          ? "The plan is empty."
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
          notifications.show({ color: "danger", title: "Couldn't import", message: String(err) }),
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
            title="A data package, KML, GPX, GeoJSON or shapefile"
            onClick={importDialog.open}
          >
            Import plan…
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      {props.state.status === "failed" && props.state.activeId && (
        <Alert color="warning" variant="outline" p="xs">
          <Text fz="xs">
            The active plan couldn't be read from this browser, so changes are held back rather than
            sent to TAK.
          </Text>
          <Group mt={6}>
            <Button size="xs" variant="default" onClick={() => setActivePlan(undefined)}>
              Switch to Live
            </Button>
          </Group>
        </Alert>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {props.state.plans.length === 0 ? (
          <Box py="md">
            <Placeholder
              title="No plans"
              detail="A plan collects drawings and changes in this browser and publishes them to TAK together; export one as a data package to move it to another computer or ATAK."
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
                    Active
                  </Badge>
                )}
              </Group>
              <Text fz="xs" c="dimmed">
                {count(plan.entries.length, "item")} · edited {formatAge(now - plan.updated)} ago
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
          New plan
        </Button>
      </PanelFooter>
    </Stack>
  );
};
