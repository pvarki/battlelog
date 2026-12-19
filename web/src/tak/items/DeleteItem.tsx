import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { t } from "../../i18n/index.ts";
import { deleteEvent } from "../commands.ts";
import type { CotEvent, TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";

type Props = {
  item: TakItem;
  /** Live mode sends to TAK; with a plan active the delete is staged in it. */
  onSubmit: (event: CotEvent) => void;
  opened: boolean;
  onClose: () => void;
};

/** Removes the item from every TAK client's map, as ATAK's delete does, after a confirmation. */
export const DeleteItem = ({ item, onSubmit, opened, onClose }: Props) => (
  <ConfirmDialog
    opened={opened}
    onClose={onClose}
    title={`Delete ${labelOf(item)}?`}
    confirmLabel={t("common.delete")}
    onConfirm={() => onSubmit(deleteEvent(item))}
  >
    {t("tak.items.itIsRemovedFromThe")}
  </ConfirmDialog>
);
