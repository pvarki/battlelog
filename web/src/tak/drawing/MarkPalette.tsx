import {
  ActionIcon,
  Button,
  Checkbox,
  Chip,
  FileButton,
  Group,
  Kbd,
  Popover,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconMapPin, IconPlus, IconSearch, IconStar, IconStarFilled } from "@tabler/icons-react";
import ms from "milsymbol";
import { useState } from "react";
import { type Iconset, iconsetPath, importIconsets, useIconsets } from "../map/iconsets.ts";
import {
  type Mark,
  markKey,
  markLabel,
  type PaletteTab,
  shortSymbolName,
  SPOT_COLORS,
  symbolMark,
  toggledFavourite,
  useFavouriteMarks,
  usePaletteState,
  useRecentMarks,
} from "./mark-palette.ts";
import {
  type Affiliation,
  AFFILIATIONS,
  choiceOf,
  type Echelon,
  ECHELONS,
  isLandUnit,
  searchSymbols,
  sidcOf,
  SYMBOL_CATALOGUE,
  withAffiliation,
} from "./symbol-catalogue.ts";

const MAX_RESULTS = 60;
const GROUPS = [...new Set(SYMBOL_CATALOGUE.map((s) => s.group))];
// Black frames and unfilled symbols need a light outline on the dark palette.
const ON_DARK_STYLE = { infoColor: "#f6f7f9", outlineColor: "#f6f7f9", outlineWidth: 2 };

// ponytail: never freed; bounded by the catalogue and the imported icons.
const imageCache = new Map<string, string>();
const cached = (key: string, make: () => string) => {
  let url = imageCache.get(key);
  if (!url) imageCache.set(key, (url = make()));
  return url;
};

const iconByPath = (sets: Iconset[], path: string) => {
  for (const set of sets)
    for (const icon of set.icons) if (iconsetPath(set, icon) === path) return { set, icon };
  return undefined;
};

/** The mark as it will be drawn on the map. */
export const MarkImage = ({ mark, size = 28 }: { mark: Mark; size?: number }) => {
  const { sets } = useIconsets();
  if (mark.kind === "spot")
    return (
      <span
        className="tak-mark-spot"
        style={{ background: mark.color, width: size * 0.7, height: size * 0.7 }}
      />
    );
  if (mark.kind === "symbol")
    return (
      <img
        alt=""
        src={cached(`${mark.sidc}@${size}`, () =>
          new ms.Symbol(mark.sidc, { size: size * 0.6, ...ON_DARK_STYLE }).toDataURL(),
        )}
      />
    );
  const found = iconByPath(sets, mark.path);
  if (!found) return <span className="tak-mark-spot" style={{ width: size * 0.7 }} />;
  const { set, icon } = found;
  const url = cached(`${set.uid}|${set.imported}|${mark.path}`, () =>
    URL.createObjectURL(new Blob([icon.image.slice()], { type: icon.mime })),
  );
  return <img alt="" src={url} width={size} height={size} style={{ objectFit: "contain" }} />;
};

const Tile = ({
  mark,
  label,
  selected,
  onPick,
}: {
  mark: Mark;
  label?: string;
  selected: boolean;
  onPick: (mark: Mark) => void;
}) => {
  const text = label ?? markLabel(mark);
  return (
    <UnstyledButton
      className="tak-mark-tile"
      aria-pressed={selected}
      title={text}
      onClick={() => onPick(mark)}
    >
      <span className="tak-mark-tile-image">
        <MarkImage mark={mark} />
      </span>
      <span className="tak-mark-tile-label">{text}</span>
    </UnstyledButton>
  );
};

const Grid = ({
  marks,
  value,
  onPick,
  empty,
}: {
  marks: { mark: Mark; label?: string }[];
  value: Mark | undefined;
  onPick: (mark: Mark) => void;
  empty: string;
}) =>
  marks.length ? (
    <div className="tak-mark-grid">
      {marks.map(({ mark, label }) => (
        <Tile
          key={markKey(mark)}
          mark={mark}
          label={label}
          selected={!!value && markKey(value) === markKey(mark)}
          onPick={onPick}
        />
      ))}
    </div>
  ) : (
    <Text fz="xs" c="dimmed" py="sm">
      {empty}
    </Text>
  );

const Categories = ({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) =>
  options.length > 1 ? (
    <Chip.Group value={value} onChange={(v) => onChange(v as string)}>
      <Group gap={6}>
        {options.map((option) => (
          <Chip key={option} value={option} size="xs" variant="outline">
            {option}
          </Chip>
        ))}
      </Group>
    </Chip.Group>
  ) : null;

const symbolTile = (symbol: (typeof SYMBOL_CATALOGUE)[number], affiliation: Affiliation) => ({
  mark: symbolMark(symbol, affiliation),
  label: shortSymbolName(symbol.name),
});

/** Echelon and headquarters for a land unit, as ATAK's 2525 dropper offers them. */
const Modifiers = ({ mark, onPick }: { mark: Mark; onPick: (mark: Mark) => void }) => {
  const choice = mark.kind === "symbol" ? choiceOf(mark.sidc) : undefined;
  if (!choice || !isLandUnit(choice.symbol)) return null;
  const pick = (change: Partial<typeof choice>) =>
    onPick({ kind: "symbol", sidc: sidcOf({ ...choice, ...change }) });
  return (
    <Group gap="xs" wrap="nowrap">
      <Select
        size="xs"
        aria-label="Echelon"
        w={130}
        data={Object.entries(ECHELONS).map(([key, e]) => ({
          value: key,
          label: key === "none" ? "No echelon" : e.label,
        }))}
        value={choice.echelon}
        onChange={(echelon) => echelon && pick({ echelon: echelon as Echelon })}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
      />
      <Checkbox
        size="xs"
        label="HQ"
        checked={choice.headquarters}
        onChange={(e) => pick({ headquarters: e.currentTarget.checked })}
      />
    </Group>
  );
};

type Props = {
  value: Mark | undefined;
  onPick: (mark: Mark) => void;
  /** Changing the selected symbol's affiliation should leave the phone palette open. */
  onAdjust?: (mark: Mark) => void;
  /** Only 2525 symbols: changing an existing unit's symbol. */
  only2525?: boolean;
  /** Under the selection: what happens next. */
  hint?: string;
};

/**
 * ATAK's point dropper as one palette: Favourites, Recent, Spot, 2525 and one
 * tab per imported icon set, searched all at once; opens on the tab used last.
 */
export const MarkPalette = ({ value, onPick, onAdjust = onPick, only2525, hint }: Props) => {
  const [state, setState] = usePaletteState();
  const [favourites, setFavourites] = useFavouriteMarks();
  const [recent] = useRecentMarks();
  const { sets } = useIconsets();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<Record<string, string>>({});
  const usable = (m: Mark) => !only2525 || m.kind === "symbol";
  const tabs: { id: PaletteTab; label: string }[] = [
    { id: "favourites", label: "Favourites" },
    { id: "recent", label: "Recent" },
    ...(only2525 ? [] : [{ id: "spot" as const, label: "Spot" }]),
    { id: "2525", label: "2525" },
    ...(only2525 ? [] : sets.map((set) => ({ id: `set:${set.uid}` as const, label: set.name }))),
  ];
  const tab = tabs.some((t) => t.id === state.tab) ? state.tab : "favourites";
  const affiliation = state.affiliation;
  const favourite = !!value && favourites.some((m) => markKey(m) === markKey(value));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((w) => text.toLowerCase().includes(w));

  const importSet = (file: File | null) =>
    file &&
    importIconsets(file).then(
      (imported) => {
        const first = imported[0];
        if (first) setState({ ...state, tab: `set:${first.uid}` });
      },
      (err) =>
        notifications.show({
          color: "danger",
          title: "Couldn't import icon set",
          message: err instanceof Error ? err.message : String(err),
        }),
    );

  const iconTiles = (set: Iconset) =>
    set.icons.map((icon) => ({
      group: icon.group,
      mark: { kind: "icon", path: iconsetPath(set, icon), type: icon.type } as Mark,
    }));

  const searchResults = () => [
    ...favourites
      .filter(
        (m) =>
          usable(m) &&
          matches(markLabel(m)) &&
          (m.kind !== "symbol" || choiceOf(m.sidc)?.affiliation === affiliation),
      )
      .map((mark) => ({ mark })),
    ...searchSymbols(query).map((s) => symbolTile(s, affiliation)),
    ...(only2525
      ? []
      : [
          ...SPOT_COLORS.filter((s) => matches(`${s.label} spot`)).map((s) => ({
            mark: { kind: "spot", color: s.color } as Mark,
          })),
          ...sets.flatMap((set) =>
            iconTiles(set).filter((t) => matches(`${t.group} ${markLabel(t.mark)}`)),
          ),
        ]),
  ];

  const body = () => {
    if (words.length) {
      const results = searchResults();
      const unique = [...new Map(results.map((r) => [markKey(r.mark), r])).values()];
      return (
        <>
          <Grid
            marks={unique.slice(0, MAX_RESULTS)}
            value={value}
            onPick={onPick}
            empty="Nothing by that name"
          />
          {unique.length > MAX_RESULTS && (
            <Text fz="xs" c="dimmed">
              {unique.length - MAX_RESULTS} more; narrow the search
            </Text>
          )}
        </>
      );
    }
    if (tab === "favourites")
      return (
        <Grid
          marks={favourites.filter(usable).map((mark) => ({ mark }))}
          value={value}
          onPick={onPick}
          empty="No favourites: pick a mark and star it"
        />
      );
    if (tab === "recent")
      return (
        <Grid
          marks={recent.filter(usable).map((mark) => ({ mark }))}
          value={value}
          onPick={onPick}
          empty="Markers you place show here"
        />
      );
    if (tab === "spot")
      return (
        <Grid
          marks={SPOT_COLORS.map((s) => ({ mark: { kind: "spot", color: s.color } as Mark }))}
          value={value}
          onPick={onPick}
          empty=""
        />
      );
    if (tab === "2525") {
      const current = group["2525"] ?? "Land unit";
      return (
        <>
          <Categories
            options={GROUPS}
            value={current}
            onChange={(g) => setGroup({ ...group, "2525": g })}
          />
          <Grid
            marks={SYMBOL_CATALOGUE.filter((s) => s.group === current).map((s) =>
              symbolTile(s, affiliation),
            )}
            value={value}
            onPick={onPick}
            empty=""
          />
        </>
      );
    }
    const set = sets.find((s) => `set:${s.uid}` === tab);
    if (!set) return null;
    const tiles = iconTiles(set);
    const groups = [...new Set(tiles.map((t) => t.group))];
    const current = group[tab] ?? groups[0] ?? "";
    return (
      <>
        <Categories
          options={groups}
          value={current}
          onChange={(g) => setGroup({ ...group, [tab]: g })}
        />
        <Grid
          marks={tiles.filter((t) => groups.length < 2 || t.group === current)}
          value={value}
          onPick={onPick}
          empty="This set has no icons"
        />
      </>
    );
  };

  return (
    <Stack gap="xs" className="tak-mark-palette">
      <TextInput
        size="xs"
        leftSection={<IconSearch size={14} />}
        placeholder={
          only2525
            ? "Search symbols: tank, mortar, bridge"
            : "Search symbols and icons: tank, mortar, car"
        }
        aria-label="Search symbols and icons"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      <Group gap={4} wrap="nowrap" align="flex-end">
        <Tabs
          value={tab}
          onChange={(t) => t && setState({ ...state, tab: t as PaletteTab })}
          style={{ flex: 1, minWidth: 0 }}
        >
          <Tabs.List className="tak-mark-tabs">
            {tabs.map((t) => (
              <Tabs.Tab
                key={t.id}
                value={t.id}
                leftSection={t.id === "favourites" ? <IconStar size={14} /> : undefined}
              >
                {t.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
        {!only2525 && (
          <FileButton accept=".zip,application/zip" onChange={importSet}>
            {(p) => (
              <Button
                {...p}
                size="compact-xs"
                variant="subtle"
                color="gray"
                leftSection={<IconPlus size={14} />}
                title="Import an ATAK icon set"
              >
                Set
              </Button>
            )}
          </FileButton>
        )}
      </Group>
      {(tab === "2525" || words.length > 0) && (
        <SegmentedControl
          size="xs"
          fullWidth
          aria-label="Affiliation"
          className="tak-mark-affiliation"
          data={(["f", "h", "n", "u"] as const).map((a) => ({
            value: a,
            label: AFFILIATIONS[a].label,
          }))}
          value={affiliation}
          onChange={(a) => {
            const next = a as Affiliation;
            setState({ ...state, affiliation: next });
            if (value?.kind === "symbol")
              onAdjust({ kind: "symbol", sidc: withAffiliation(value.sidc, next) });
          }}
        />
      )}
      <ScrollArea.Autosize mah="min(340px, 45dvh)" type="auto" offsetScrollbars>
        <Stack gap="xs">{body()}</Stack>
      </ScrollArea.Autosize>
      {value && (
        <Stack gap={6} className="tak-mark-selection">
          <Group gap="sm" wrap="nowrap">
            <span className="tak-mark-tile-image">
              <MarkImage mark={value} size={32} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text fz="sm" fw={600} truncate>
                {markLabel(value)}
              </Text>
              {hint && (
                <Text fz="xs" c="dimmed">
                  {hint}
                </Text>
              )}
            </div>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-pressed={favourite}
              aria-label={favourite ? "Remove from favourites" : "Add to favourites"}
              title={favourite ? "Remove from favourites" : "Add to favourites"}
              onClick={() => setFavourites(toggledFavourite(favourites, value))}
            >
              {favourite ? <IconStarFilled size={16} /> : <IconStar size={16} />}
            </ActionIcon>
          </Group>
          <Modifiers mark={value} onPick={onPick} />
        </Stack>
      )}
    </Stack>
  );
};

/** The Mark button and its palette: pick a mark, then click the map where it goes. */
export const MarkButton = ({
  opened,
  onChange,
  value,
  onPick,
  markKey: key,
  compact,
}: {
  opened: boolean;
  onChange: (opened: boolean) => void;
  /** What the marker tool places now. */
  value: Mark | undefined;
  onPick: (mark: Mark) => void;
  markKey: string | undefined;
  /** A phone: icon only, and the palette gets out of the way once a mark is picked. */
  compact: boolean;
}) => (
  <Popover
    opened={opened}
    onChange={onChange}
    position="bottom-start"
    shadow="md"
    width={480}
    withinPortal
    trapFocus={compact}
    returnFocus={compact}
    closeOnEscape
  >
    <Popover.Target>
      <Button
        className="tak-mark"
        leftSection={<IconMapPin size={16} />}
        rightSection={!compact && key ? <Kbd size="xs">{key.toUpperCase()}</Kbd> : undefined}
        onClick={() => onChange(!opened)}
        aria-label="Mark"
        aria-expanded={opened}
        title={key ? `Place a marker (${key.toUpperCase()})` : "Place a marker"}
      >
        {!compact && "Mark"}
      </Button>
    </Popover.Target>
    <Popover.Dropdown className="tak-mark-dropdown" p="sm">
      {compact && (
        <Group justify="flex-end" mb={4}>
          <Button
            variant="default"
            style={{ width: 72, height: 44 }}
            onClick={() => onChange(false)}
          >
            Close
          </Button>
        </Group>
      )}
      <MarkPalette
        value={value}
        onAdjust={onPick}
        onPick={(mark) => {
          onPick(mark);
          if (compact) onChange(false);
        }}
        hint={value && `${compact ? "Tap" : "Click"} the map to place it`}
      />
    </Popover.Dropdown>
  </Popover>
);
