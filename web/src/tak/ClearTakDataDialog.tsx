import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { clearAllTakData } from "./clear-content.ts";

export const ClearTakDataDialog = ({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) => (
  <ConfirmDialog
    opened={opened}
    onClose={onClose}
    title="Clear all TAK data in this browser?"
    confirmLabel="Clear now"
    typeToConfirm="CLEAR"
    onConfirm={clearAllTakData}
  >
    Plans, imported icon sets, offline maps, chat history, the saved picture, notices and all map
    settings are permanently erased from this browser. Events on the BattleLog server and data on
    the TAK server are not touched. Every open BattleLog tab reloads.
  </ConfirmDialog>
);
