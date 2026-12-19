import {
  Button,
  Group,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import ms from "milsymbol";
import { useState } from "react";
import { editEvent, setCallsign, setRemarks, setSymbol } from "../commands.ts";
import type { CotEvent, Position, TakItem } from "../cot.ts";
import { setFront, setTacticalOverlay } from "../drawing/building-sides.ts";
import { BuildingSidesField } from "../drawing/BuildingSidesField.tsx";
import { LocationErrorSelect } from "../drawing/LocationErrorSelect.tsx";
import type { Mark } from "../drawing/mark-palette.ts";
import { MarkPalette } from "../drawing/MarkPalette.tsx";
import {
  type Affiliation,
  AFFILIATIONS,
  choiceOf,
  retyped,
  sidcOf as catalogueSidcOf,
  type SymbolChoice,
} from "../drawing/symbol-catalogue.ts";
import { describeType, sidcOf, UNIT_STATUSES, type UnitStatus, unitStatusOf } from "../items.ts";
import { ceOf, locationErrorCat } from "../location-error.ts";

type Props = {
  item: TakItem;
  /** Preselected status, e.g. from "Mark destroyed". */
  status?: UnitStatus;
  /** Live mode sends to TAK; with a plan active the change becomes a draft. */
  onSubmit: (event: CotEvent) => void;
  submitLabel: string;
  onDone: () => void;
};

const isAffiliation = (letter: string | undefined): letter is Affiliation =>
  !!letter && letter in AFFILIATIONS;

/**
 * Name, remarks and (for units) affiliation, symbol and 2525 status of an
 * existing item, sent to TAK on save. Live mode: everyone sees the change at once.
 */
export const EditItem = ({ item, status: preset, onSubmit, submitLabel, onDone }: Props) => {
  const sidc = item.type.startsWith("a-") ? sidcOf(item) : undefined;
  // What the form opened with: only fields the user changed are written, so
  // an update arriving meanwhile isn't overwritten by untouched fields.
  const [initial] = useState(() => ({
    name: item.callsign ?? item.uid,
    remarks: item.remarks ?? "",
    status: sidc ? unitStatusOf(sidc) : undefined,
    affiliation: item.type.split("-")[1],
    tacticalOverlay: !!item.tacticalOverlay,
    locationError: locationErrorCat(item.event.ce),
  }));
  const corners: Position[] | undefined =
    item.type === "u-d-r" && item.geometry.type === "Polygon"
      ? item.geometry.coordinates[0]?.slice(0, 4)
      : undefined;
  const [tacticalOverlay, setOverlay] = useState(initial.tacticalOverlay);
  const [front, setFrontEdge] = useState(0);
  const [locationError, setLocationError] = useState(initial.locationError);
  const [name, setName] = useState(initial.name);
  const [remarks, setRemarksText] = useState(initial.remarks);
  const [status, setStatus] = useState<UnitStatus | undefined>(preset ?? initial.status);
  const [affiliation, setAffiliation] = useState(initial.affiliation);
  const [picked, setPicked] = useState<SymbolChoice>();
  const [pickerDraft, setPickerDraft] = useState<Mark>();
  const [choosing, setChoosing] = useState(false);
  // ATAK won't re-type a machine-generated track, nor can a TAK user's own position be: the sender resends it.
  const retypable = !!sidc && !item.team && item.event.how !== "m-g";
  // A TAK user's ce is their own GPS accuracy, resent with every position.
  const isMarker = !item.team && /^(a|b-m-p)-/.test(item.type);
  const symbol = sidc
    ? retyped(
        { type: item.type, sidc },
        {
          picked,
          // A picked symbol is re-framed by whatever the form says now, even the item's old values.
          affiliation:
            isAffiliation(affiliation) && (picked || affiliation !== initial.affiliation)
              ? affiliation
              : undefined,
          status: picked || status !== initial.status ? status : undefined,
        },
      )
    : undefined;
  const symbolName =
    symbol &&
    ((picked ?? choiceOf(symbol.sidc))?.symbol.name ??
      describeType({ ...item, type: symbol.type }));
  const openPicker = () => {
    const current = picked ?? (symbol ? choiceOf(symbol.sidc) : undefined);
    setPickerDraft(
      current && {
        kind: "symbol",
        sidc: catalogueSidcOf({
          ...current,
          affiliation: isAffiliation(affiliation) ? affiliation : current.affiliation,
        }),
      },
    );
    setChoosing(true);
  };
  const closePicker = () => {
    setChoosing(false);
    setPickerDraft(undefined);
  };
  const applyPicked = (mark: Mark | undefined) => {
    const choice = mark?.kind === "symbol" ? choiceOf(mark.sidc) : undefined;
    if (choice) {
      setPicked({ ...choice, status: status ?? choice.status });
      setAffiliation(choice.affiliation);
    }
    closePicker();
  };
  const save = () => {
    const event = editEvent(item, (detail) => {
      if (name.trim() && name !== initial.name) setCallsign(detail, name.trim());
      if (remarks !== initial.remarks) setRemarks(detail, remarks);
      if (symbol && symbol.sidc !== sidc) setSymbol(detail, symbol.sidc);
      if (tacticalOverlay !== initial.tacticalOverlay) setTacticalOverlay(detail, tacticalOverlay);
      if (tacticalOverlay) setFront(detail, front);
    });
    // An exact ce from the sender stays unless the user picks another category.
    const ce = locationError !== initial.locationError ? ceOf(locationError) : event.ce;
    onSubmit({ ...event, ce, ...(symbol && { type: symbol.type }) });
    onDone();
  };
  return (
    <Stack
      gap="xs"
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <TextInput
        size="xs"
        label="Name"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        data-autofocus
      />
      {retypable && (
        <>
          <Input.Wrapper size="xs" label="Affiliation">
            <SegmentedControl
              size="xs"
              fullWidth
              aria-label="Affiliation"
              data={Object.entries(AFFILIATIONS).map(([value, a]) => ({ value, label: a.label }))}
              value={affiliation ?? ""}
              onChange={setAffiliation}
            />
          </Input.Wrapper>
          {symbol && (
            <Input.Wrapper size="xs" label="Symbol">
              <Group gap="xs" wrap="nowrap">
                <img alt="" src={new ms.Symbol(symbol.sidc, { size: 16 }).toDataURL()} />
                <Text fz="xs" truncate style={{ flex: 1 }}>
                  {symbolName}
                </Text>
                <Button size="xs" variant="default" onClick={openPicker}>
                  Change…
                </Button>
              </Group>
            </Input.Wrapper>
          )}
        </>
      )}
      {sidc && (
        <Select
          size="xs"
          label="Status"
          data={Object.entries(UNIT_STATUSES).map(([value, s]) => ({ value, label: s.label }))}
          value={status ?? null}
          onChange={(value) => value && setStatus(value as UnitStatus)}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
      )}
      {corners?.length === 4 && (
        <BuildingSidesField
          corners={corners}
          on={tacticalOverlay}
          onOn={setOverlay}
          front={front}
          onFront={setFrontEdge}
        />
      )}
      {isMarker && <LocationErrorSelect value={locationError} onChange={setLocationError} />}
      <Textarea
        size="xs"
        label="Remarks"
        autosize
        minRows={2}
        maxRows={8}
        value={remarks}
        onChange={(e) => setRemarksText(e.currentTarget.value)}
      />
      <Group gap="xs" justify="flex-end">
        <Button size="xs" variant="default" onClick={onDone}>
          Cancel
        </Button>
        <Button size="xs" type="submit" disabled={!name.trim()}>
          {submitLabel}
        </Button>
      </Group>
      <Modal opened={choosing} onClose={closePicker} title="Change symbol" size="lg" centered>
        <Stack gap="sm">
          <MarkPalette value={pickerDraft} onPick={setPickerDraft} only2525 />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={closePicker}>
              Cancel
            </Button>
            <Button size="xs" disabled={!pickerDraft} onClick={() => applyPicked(pickerDraft)}>
              Use symbol
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
};
