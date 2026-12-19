import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { applySettings, readSettingsFile, settingsFile } from "../settings-file.ts";
import { download } from "./download.ts";

export const exportSettings = () =>
  download(
    new Blob([settingsFile(localStorage)], { type: "application/json" }),
    "battlelog-settings.json",
  );

export const useSettingsImport = () => {
  const [importing, setImporting] = useState<Record<string, string>>();
  const importDialog = useFileDialog({
    accept: ".json,application/json",
    multiple: false,
    resetOnOpen: true,
    onChange: (files) => {
      files?.[0]
        ?.text()
        .then((text) => setImporting(readSettingsFile(text)))
        .catch((err) =>
          notifications.show({
            color: "danger",
            title: "Couldn't import",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
    },
  });

  return {
    open: importDialog.open,
    dialog: (
      <ConfirmDialog
        opened={!!importing}
        onClose={() => setImporting(undefined)}
        title="Import settings?"
        confirmLabel="Import and reload"
        onConfirm={() => {
          if (importing) applySettings(localStorage, importing);
          location.reload();
        }}
      >
        The file's {Object.keys(importing ?? {}).length} settings replace this browser's, and the
        page reloads to use them.
      </ConfirmDialog>
    ),
  };
};
