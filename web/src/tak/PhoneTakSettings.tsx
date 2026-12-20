import { Button, Group, Modal, Stack } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { ClearTakDataDialog } from "./ClearTakDataDialog.tsx";
import { Identity } from "./position/Identity.tsx";
import { useMapSettings } from "./settings.ts";

/** What a phone, with no Map page, still needs: who it is on TAK, and wiping what it keeps. */
const PhoneTakSettings = ({ onClose }: { onClose: () => void }) => {
  const settings = useMapSettings();
  const [clearing, setClearing] = useState(false);
  return (
    <>
      <Modal opened onClose={onClose} title="TAK settings" centered>
        <Stack gap="lg">
          <Identity settings={settings} />
          <Group>
            <Button
              size="xs"
              variant="default"
              c="danger"
              leftSection={<IconTrash size={14} />}
              onClick={() => setClearing(true)}
            >
              Clear all TAK data…
            </Button>
          </Group>
        </Stack>
      </Modal>
      <ClearTakDataDialog opened={clearing} onClose={() => setClearing(false)} />
    </>
  );
};

export default PhoneTakSettings;
