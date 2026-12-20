import { type ChatRoom, EVERYONE, teamRoom } from "../chat/chat.ts";
import type { TakItem } from "../cot.ts";

/**
 * "Log this…": a report on a map item into the command post's diary in
 * BattleOps. ATAK has no report forms in core, so the templates are
 * BattleOps's own event types; the copy to chat is plain ATAK GeoChat.
 */

export type TemplateId = "observation" | "situation" | "free";
export type ReportField = { key: string; label: string; placeholder?: string };
export type Template = { label: string; type: string; fields: ReportField[] };

export const TEMPLATES: Record<TemplateId, Template> = {
  observation: {
    label: "Observation",
    type: "tak-observation",
    fields: [
      { key: "size", label: "Size", placeholder: "How many, vehicles and people" },
      { key: "activity", label: "Activity", placeholder: "What they are doing" },
      { key: "location", label: "Location" },
      { key: "unit", label: "Unit", placeholder: "Markings, uniform" },
      { key: "time", label: "Time" },
      { key: "equipment", label: "Equipment", placeholder: "Weapons, vehicles" },
    ],
  },
  situation: {
    label: "Situation",
    type: "tak-situation",
    fields: [
      { key: "enemy", label: "Enemy" },
      { key: "own", label: "Own troops" },
      { key: "actions", label: "Actions" },
      { key: "needs", label: "Needs" },
    ],
  },
  free: { label: "Free text", type: "tak-note", fields: [{ key: "text", label: "Text" }] },
};

export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];

/** What the item already says, per template field; each is marked "from the item" in the form. */
export const prefill = (
  template: TemplateId,
  { location, time, remarks }: { location?: string; time: string; remarks?: string },
): Record<string, string> => {
  const said = remarks?.trim();
  switch (template) {
    case "observation":
      return {
        ...(location ? { location } : {}),
        time,
        ...(said ? { activity: said } : {}),
      };
    case "situation":
      return said ? { enemy: said } : {};
    case "free":
      return said ? { text: said } : {};
  }
};

/** The report as one text, field by field; empty fields are left out. */
export const reportText = (template: TemplateId, values: Record<string, string>) => {
  const { fields } = TEMPLATES[template];
  if (template === "free") return values.text?.trim() ?? "";
  return fields
    .map(({ key, label }) => [label, values[key]?.trim()] as const)
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");
};

export const formatDiaryNumber = (n: number) => `#${String(n).padStart(4, "0")}`;

export const IMMEDIATE_TAG = "immediate";

/** The GeoChat copy: what ATAK users read, numbered when it went into the diary. */
export const chatText = ({
  header,
  text,
  diaryNumber,
  immediate,
}: {
  header: string;
  text: string;
  diaryNumber: number | null | undefined;
  immediate: boolean;
}) => {
  const number = diaryNumber ? ` ${formatDiaryNumber(diaryNumber)}` : "";
  const title = `${immediate ? "IMMEDIATE REPORT" : "Report"}${number}: ${header}`;
  return text ? `${title}\n${text}` : title;
};

export type ChatTarget = "hq" | "team" | "all";

export const CHAT_TARGET_LABEL: Record<ChatTarget, string> = {
  hq: "HQ role",
  team: "My team",
  all: "All Chat Rooms",
};

/**
 * The chat room a copy goes to. HQ is ATAK's `RoleGroup`: a group whose uid
 * and name are the role, holding everyone who has it now. Undefined when no
 * one would get it.
 */
export const chatRoomFor = (
  target: ChatTarget,
  { items, team, selfUid }: { items: TakItem[]; team: string; selfUid: string },
): ChatRoom | undefined => {
  if (target === "all") return EVERYONE;
  const users = items.filter((i) => i.callsign && i.team && i.uid !== selfUid);
  const members = users
    .filter((u) => (target === "hq" ? u.role === "HQ" : u.team === team))
    .map(({ uid, callsign }) => ({ uid, callsign }));
  if (members.length === 0) return undefined;
  return target === "hq"
    ? { kind: "group", id: "HQ", name: "HQ", members }
    : { ...teamRoom(team), members };
};
