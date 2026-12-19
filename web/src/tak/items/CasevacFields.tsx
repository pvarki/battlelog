import { Text } from "@mantine/core";
import { Fragment } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { HLZ_FIELDS, type Medevac, nineLines, ZMIST_ROWS } from "../casevac.ts";

const Line = ({ label, value }: { label: string; value: string }) => (
  <div>
    <Text fz="xs" c="dimmed">
      {label}
    </Text>
    <Text fz="sm" style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
      {value}
    </Text>
  </div>
);

/** ATAK's 9-line, its ZMIST patient records and HLZ brief, numbered as read over the radio. */
export const CasevacFields = ({
  medevac,
  location,
  callsign,
}: {
  medevac: Medevac;
  location: string;
  callsign: string | undefined;
}) => {
  const hlz = HLZ_FIELDS.filter(([key]) => medevac.fields[key]);
  return (
    <>
      <SectionHeading>9-line</SectionHeading>
      {nineLines(medevac, location, callsign).map(({ line, label, value }) => (
        <Line key={line} label={`${line} · ${label}`} value={value} />
      ))}
      {medevac.zmists.map((zmist, index) => (
        <Fragment key={`${index}-${zmist.title}`}>
          <SectionHeading>{zmist.title || `ZMIST${index + 1}`}</SectionHeading>
          {ZMIST_ROWS.map(([letter, label]) => (
            <Line
              key={letter}
              label={`${letter.toUpperCase()} · ${label}`}
              value={zmist[letter] || "–"}
            />
          ))}
        </Fragment>
      ))}
      {hlz.length > 0 && (
        <>
          <SectionHeading>HLZ brief</SectionHeading>
          {hlz.map(([key, label]) => (
            <Line key={key} label={label} value={medevac.fields[key] ?? ""} />
          ))}
        </>
      )}
    </>
  );
};
