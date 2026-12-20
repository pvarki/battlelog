import { Box, Button, Center, Group, Loader, Stack } from "@mantine/core";
import { IconUser } from "@tabler/icons-react";
import { useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { Board } from "./Board.tsx";
import { ROLE_NAME, useDeskRole } from "./role.ts";
import { RolePick } from "./RolePick.tsx";

const DroneDeskView = () => {
  const plugins = useOpendefencePlugins();
  const [role, setRole] = useDeskRole();
  const [picking, setPicking] = useState(false);

  if (plugins === undefined) {
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  }
  if (plugins === null) {
    return (
      <Placeholder
        title="Could not reach the server"
        detail="BattleOps could not ask the server for its settings."
        action={{ label: "Reload", onClick: () => window.location.reload() }}
      />
    );
  }
  if (!plugins) {
    return (
      <Placeholder
        title="OpenDefence plugins support is off in this deployment"
        detail="Ask an administrator to turn it on."
      />
    );
  }
  if (role === undefined || picking) {
    return (
      <RolePick
        value={role}
        onPick={(picked) => {
          setRole(picked);
          setPicking(false);
        }}
        onBack={role === undefined ? undefined : () => setPicking(false)}
      />
    );
  }
  return (
    <Stack gap={0} h="100%">
      <Group p="xs">
        <Button
          size="xs"
          variant="default"
          leftSection={<IconUser size={14} />}
          onClick={() => setPicking(true)}
        >
          {`Role: ${ROLE_NAME[role]}`}
        </Button>
      </Group>
      <Box flex={1} mih={0} style={{ overflowY: "auto" }}>
        <Board />
      </Box>
    </Stack>
  );
};

export default DroneDeskView;
