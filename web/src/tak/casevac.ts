/**
 * ATAK's CASEVAC / MEDEVAC 9-line, as its MedicalDetailHandler writes it into
 * `<_medevac_>`: every line a flat attribute, plus one `<zMist>` per patient
 * under `<zMistsMap>`.
 */
export type Medevac = {
  fields: Record<string, string>;
  zmists: Zmist[];
};

/** Zap number, Mechanism of injury, Injury, Signs and symptoms, Treatment. */
export type Zmist = { title: string; z: string; m: string; i: string; s: string; t: string };

export const ZMIST_ROWS = [
  ["z", "Zap number"],
  ["m", "Mechanism of injury"],
  ["i", "Injury sustained"],
  ["s", "Signs and symptoms"],
  ["t", "Treatment given"],
] as const;

export const medevacOf = (el: Element | undefined): Medevac | undefined => {
  if (!el) return undefined;
  const fields = Object.fromEntries(
    Array.from(el.attributes, (a) => [a.name, a.value.trim()] as const).filter(([, v]) => v),
  );
  const zmists = Array.from(el.getElementsByTagName("zMist"), (z) => {
    const get = (name: string) => z.getAttribute(name)?.trim() ?? "";
    return { title: get("title"), z: get("z"), m: get("m"), i: get("i"), s: get("s"), t: get("t") };
  });
  return { fields, zmists };
};

const PRECEDENCE = [
  ["urgent", "A Urgent"],
  ["urgent_surgical", "B Urgent surgical"],
  ["priority", "C Priority"],
  ["routine", "D Routine"],
  ["convenience", "E Convenience"],
] as const;

const EQUIPMENT = [
  ["equipment_none", "A None"],
  ["hoist", "B Hoist"],
  ["extraction_equipment", "C Extraction equipment"],
  ["ventilator", "D Ventilator"],
] as const;

const PATIENT_TYPE = [
  ["litter", "Litter"],
  ["ambulatory", "Ambulatory"],
] as const;

// ATAK's spinner order; the wire carries the index.
const SECURITY = [
  "N No enemy troops in area",
  "P Possible enemy troops in area",
  "E Enemy troops, approach with caution",
  "X Enemy troops, armed escort required",
];

const MARKING = ["A Panels", "B Pyrotechnic signal", "C Smoke", "D None"];
const MARKING_OTHER = 4;

// ATAK's own order: non-US military is C, non-US civilian D.
const NATIONALITY = [
  ["us_military", "A US military"],
  ["us_civilian", "B US civilian"],
  ["nonus_military", "C Non-US military"],
  ["nonus_civilian", "D Non-US civilian"],
  ["epw", "E EPW"],
  ["child", "F Child"],
] as const;

const TERRAIN = [
  ["terrain_none", "None"],
  ["terrain_slope", "Sloping terrain"],
  ["terrain_rough", "Rough terrain"],
  ["terrain_loose", "Loose sand/dirt"],
] as const;

/** ATAK's HLZ brief, sent with the 9-line. */
export const HLZ_FIELDS = [
  ["zone_protected_coord", "Zone protected"],
  ["marked_by", "Marked by"],
  ["obstacles", "Obstacles"],
  ["winds_are_from", "Winds are from"],
  ["friendlies", "Friendlies"],
  ["enemy", "Enemy"],
  ["hlz_remarks", "HLZ remarks"],
] as const;

export type NineLine = { line: number; label: string; value: string };

/** The nine lines as ATAK's readout words them, one entry per text line; an empty line reads "–". */
export const nineLines = (
  { fields }: Medevac,
  location: string,
  callsign: string | undefined,
): NineLine[] => {
  const counts = (pairs: readonly (readonly [string, string])[]) =>
    pairs
      .filter(([key]) => Number(fields[key]) > 0)
      .map(([key, label]) => `${fields[key]} × ${label}`)
      .join("\n");
  const flags = (pairs: readonly (readonly [string, string])[]) =>
    pairs.filter(([key]) => fields[key] === "true").map(([, label]) => label);
  const other = (flag: string, detail: string) =>
    fields[flag] === "true" ? [`Other: ${fields[detail] ?? ""}`.trim()] : [];

  const terrain = flags(TERRAIN).map((t) =>
    t === "Sloping terrain" ? `Sloping terrain to the ${fields.terrain_slope_dir ?? "N"}` : t,
  );
  const marking = Number(fields.hlz_marking ?? 3);

  return [
    { line: 1, label: "Location", value: location },
    {
      line: 2,
      label: "Callsign and frequency",
      value: [callsign, fields.freq].filter(Boolean).join(" · "),
    },
    { line: 3, label: "Patients by precedence", value: counts(PRECEDENCE) },
    {
      line: 4,
      label: "Special equipment",
      value: [...flags(EQUIPMENT), ...other("equipment_other", "equipment_detail")].join("\n"),
    },
    { line: 5, label: "Patients by type", value: counts(PATIENT_TYPE) },
    {
      line: 6,
      label: "Security at pick-up site",
      value: SECURITY[Number(fields.security)] ?? "",
    },
    {
      line: 7,
      label: "Method of marking",
      value:
        marking === MARKING_OTHER ? `Other: ${fields.hlz_other ?? ""}` : (MARKING[marking] ?? ""),
    },
    { line: 8, label: "Patient nationality and status", value: counts(NATIONALITY) },
    {
      line: 9,
      label: "HLZ terrain",
      value: [...terrain, ...other("terrain_other", "terrain_other_detail")].join("\n"),
    },
  ].map((l) => ({ ...l, value: l.value.trim() || "–" }));
};

/** Patients in the request: the precedence counts, which ATAK requires on line 3. */
export const patientCount = ({ fields }: Medevac): number =>
  PRECEDENCE.reduce((sum, [key]) => sum + Math.max(Number(fields[key]) || 0, 0), 0);
