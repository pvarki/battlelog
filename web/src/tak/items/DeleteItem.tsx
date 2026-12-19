import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { deleteEvent } from "../commands.ts";
import type { CotEvent, TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";

type Props = {
  item: TakItem;
  /** Keeps the delete in the local plan; nothing is sent. */
  onSubmit: (event: CotEvent) => void;
  opened: boolean;
  onClose: () => void;
};

/** Deletes the item locally after a confirmation; other TAK users see it only if the delete is broadcast. */
export const DeleteItem = ({ item, onSubmit, opened, onClose }: Props) => (
  <ConfirmDialog
    opened={opened}
    onClose={onClose}
    title={`Delete ${labelOf(item)}?`}
    confirmLabel="Delete"
    onConfirm={() => onSubmit(deleteEvent(item))}
  >
    It is removed from your map here. Other TAK users keep it unless you broadcast the delete from
    Plans. Undo takes it back.
  </ConfirmDialog>
);
