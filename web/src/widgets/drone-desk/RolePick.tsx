import { Button, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { type Role, ROLE_LINE, ROLE_NAME, ROLES } from "./role.ts";

type Props = { value: Role | undefined; onPick: (role: Role) => void; onBack?: () => void };

export const RolePick = ({ value, onPick, onBack }: Props) => (
  <Stack gap="xs" p="sm" h="100%" style={{ overflowY: "auto" }}>
    <Group justify="space-between" wrap="nowrap">
      <SectionHeading>Pick your role</SectionHeading>
      {onBack && (
        <Button size="xs" variant="default" onClick={onBack}>
          Back
        </Button>
      )}
    </Group>
    {ROLES.map((role) => {
      const pressed = role === value;
      return (
        <UnstyledButton
          key={role}
          w="100%"
          p="xs"
          bdrs="sm"
          bd={`1px solid var(--mantine-color-${pressed ? "accent-4" : "dark-4"})`}
          aria-pressed={pressed}
          onClick={() => onPick(role)}
        >
          <Text fw={700} c={pressed ? "accent.4" : undefined}>
            {ROLE_NAME[role]}
          </Text>
          <Text c="dimmed" fz="xs">
            {ROLE_LINE[role]}
          </Text>
        </UnstyledButton>
      );
    })}
  </Stack>
);
