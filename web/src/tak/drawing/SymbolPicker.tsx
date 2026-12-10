import {
  Button,
  Center,
  Checkbox,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconSearch, IconShield } from "@tabler/icons-react";
import ms from "milsymbol";
import { useState } from "react";
import { UNIT_STATUSES } from "../core/items.ts";
import {
  type Affiliation,
  AFFILIATIONS,
  type CatalogueSymbol,
  type Echelon,
  ECHELONS,
  isLandUnit,
  QUICK_SYMBOLS,
  searchSymbols,
  sidcOf,
  SYMBOL_STATUSES,
  type SymbolChoice,
} from "./symbol-catalogue.ts";

const MAX_RESULTS = 60;

export const DEFAULT_SYMBOL: SymbolChoice = {
  symbol: QUICK_SYMBOLS[0]?.symbol as CatalogueSymbol,
  affiliation: "f",
  echelon: "none",
  status: "present",
  headquarters: false,
};

const SymbolImage = ({
  choice,
  size,
  name,
}: {
  choice: SymbolChoice;
  size: number;
  name?: string;
}) => (
  <img
    alt=""
    src={new ms.Symbol(sidcOf(choice), { size, uniqueDesignation: name ?? "" }).toDataURL()}
    // An echelon or headquarters staff makes a symbol taller than its frame;
    // scale it down rather than let it spill out of its button.
    style={{ display: "block", maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
  />
);

const SymbolButton = ({
  label,
  choice,
  selected,
  onClick,
}: {
  label: string;
  choice: SymbolChoice;
  selected: boolean;
  onClick: () => void;
}) => (
  <Tooltip label={label} withArrow openDelay={300}>
    <UnstyledButton
      aria-label={label}
      aria-pressed={selected}
      onClick={onClick}
      style={{
        // Inside the button: an outline outside it overlapped the next symbol
        // in the grid.
        outline: selected ? "2px solid var(--mantine-color-accent-4)" : undefined,
        outlineOffset: -2,
        borderRadius: 4,
        height: 40,
        overflow: "hidden",
      }}
    >
      <Center h="100%" p={4}>
        <SymbolImage choice={choice} size={16} />
      </Center>
    </UnstyledButton>
  </Tooltip>
);

type Props = {
  value: SymbolChoice;
  onChange: (choice: SymbolChoice) => void;
  /** Shown beside the preview as its unique designation. */
  name?: string;
};

/** ATAK's 2525 point dropper: common symbols one click away, the rest by search. */
export const SymbolPicker = ({ value, onChange, name }: Props) => {
  const [query, setQuery] = useState("");
  const [clicked, setClicked] = useState<string>();
  const results = searchSymbols(query);
  const landUnit = isLandUnit(value.symbol);
  const pick = (symbol: CatalogueSymbol) => onChange({ ...value, symbol, headquarters: false });
  const quickChoices = QUICK_SYMBOLS.map((quick) => ({
    label: quick.label,
    choice: {
      ...value,
      symbol: quick.symbol,
      affiliation: quick.affiliation ?? value.affiliation,
      headquarters: !!quick.headquarters,
    } satisfies SymbolChoice,
  }));
  // Quick symbols follow the chosen affiliation, so "Infantry" set to Hostile is the same
  // symbol as "Hostile infantry": mark only one, the one clicked if it still matches.
  const matching = quickChoices
    .filter(({ choice }) => sidcOf(choice) === sidcOf(value))
    .map(({ label }) => label);
  const selectedQuick = clicked && matching.includes(clicked) ? clicked : matching[0];

  return (
    <Group align="flex-start" gap="md" wrap="nowrap">
      <Stack gap="xs" style={{ flex: 1, minWidth: 0 }}>
        <SimpleGrid cols={5} spacing={4} verticalSpacing={4}>
          {quickChoices.map(({ label, choice }) => (
            <SymbolButton
              key={label}
              label={label}
              choice={choice}
              selected={label === selectedQuick}
              onClick={() => {
                setClicked(label);
                onChange(choice);
              }}
            />
          ))}
        </SimpleGrid>
        <TextInput
          size="xs"
          leftSection={<IconSearch size={14} />}
          placeholder="Search all symbols, e.g. tank, mortar, bridge"
          aria-label="Search symbols"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {/* Always there and one height, so typing a search doesn't resize the dialog. */}
        <ScrollArea className="tak-symbol-results" type="auto">
          {query.trim() ? (
            <Stack gap={2}>
              {results.slice(0, MAX_RESULTS).map((symbol) => (
                <UnstyledButton
                  key={symbol.id}
                  aria-pressed={symbol.id === value.symbol.id}
                  onClick={() => pick(symbol)}
                  px={4}
                  py={2}
                  style={{
                    outline:
                      symbol.id === value.symbol.id
                        ? "2px solid var(--mantine-color-accent-4)"
                        : undefined,
                    // Drawn inside the row, or the scroll area clips it.
                    outlineOffset: -2,
                    borderRadius: 4,
                  }}
                >
                  <Group gap="xs" wrap="nowrap">
                    <Center w={36}>
                      <SymbolImage
                        choice={{ ...value, symbol, echelon: "none", headquarters: false }}
                        size={12}
                      />
                    </Center>
                    <div style={{ minWidth: 0 }}>
                      <Text fz="xs" truncate>
                        {symbol.name}
                      </Text>
                      <Text fz={10} c="dimmed">
                        {symbol.group}
                      </Text>
                    </div>
                  </Group>
                </UnstyledButton>
              ))}
              {!results.length && (
                <Text fz="xs" c="dimmed">
                  No such symbol
                </Text>
              )}
              {results.length > MAX_RESULTS && (
                <Text fz="xs" c="dimmed">
                  {results.length - MAX_RESULTS} more; narrow the search
                </Text>
              )}
            </Stack>
          ) : (
            <Text fz="xs" c="dimmed" px={4}>
              The rest of the catalogue is a search away.
            </Text>
          )}
        </ScrollArea>
      </Stack>
      <Stack gap="xs" w={170}>
        {/* A set height: an echelon or headquarters staff makes the symbol taller. */}
        <Center h={90}>
          <SymbolImage choice={value} size={32} name={name} />
        </Center>
        {/* Two lines kept for every name, so a long one doesn't push the controls down. */}
        <Text fz="xs" ta="center" lineClamp={2} className="tak-two-lines" title={value.symbol.name}>
          {value.symbol.name}
        </Text>
        <SegmentedControl
          size="xs"
          fullWidth
          orientation="vertical"
          aria-label="Affiliation"
          data={Object.entries(AFFILIATIONS).map(([key, a]) => ({ value: key, label: a.label }))}
          value={value.affiliation}
          onChange={(affiliation) =>
            onChange({ ...value, affiliation: affiliation as Affiliation })
          }
        />
        <Select
          size="xs"
          label="Echelon"
          data={Object.entries(ECHELONS).map(([key, e]) => ({ value: key, label: e.label }))}
          value={value.echelon}
          onChange={(echelon) => echelon && onChange({ ...value, echelon: echelon as Echelon })}
          allowDeselect={false}
          disabled={!landUnit}
          comboboxProps={{ withinPortal: true }}
        />
        <Select
          size="xs"
          label="Status"
          data={SYMBOL_STATUSES.map((status) => ({
            value: status,
            label: UNIT_STATUSES[status].label,
          }))}
          value={value.status}
          onChange={(status) =>
            status && onChange({ ...value, status: status as SymbolChoice["status"] })
          }
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
        <Checkbox
          size="xs"
          label="Headquarters"
          checked={landUnit && value.headquarters}
          disabled={!landUnit}
          onChange={(e) => onChange({ ...value, headquarters: e.currentTarget.checked })}
        />
      </Stack>
    </Group>
  );
};

type ButtonProps = {
  value: SymbolChoice | undefined;
  onChange: (choice: SymbolChoice) => void;
  disabledReason: string | undefined;
};

/** Toolbar button: choose a symbol first, then click where it goes. */
export const SymbolPickerButton = ({ value, onChange, disabledReason }: ButtonProps) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value ?? DEFAULT_SYMBOL);
  return (
    <>
      <Tooltip label={disabledReason} disabled={!disabledReason} withArrow>
        <Button
          size="compact-xs"
          variant={value ? "filled" : "subtle"}
          color={value ? "primary" : "gray"}
          leftSection={<IconShield size={14} />}
          title="Symbol"
          aria-pressed={!!value}
          disabled={!!disabledReason}
          onClick={() => {
            setDraft(value ?? draft);
            setOpen(true);
          }}
        >
          <span className="tak-tool-label">Symbol</span>
        </Button>
      </Tooltip>
      <Modal opened={open} onClose={() => setOpen(false)} title="Symbol" size="lg" centered>
        <Stack gap="sm">
          <SymbolPicker value={draft} onChange={setDraft} />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
            >
              Place on map
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
