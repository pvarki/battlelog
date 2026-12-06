import { z } from "zod";
import type { MessageKey } from "../i18n/index.ts";

/** Fixed palette: token-friendly Mantine colors that stay legible on dark. */
export const STATUS_COLORS = ["gray", "blue", "green", "yellow", "orange", "red"] as const;
export type StatusColor = (typeof STATUS_COLORS)[number];

export const COLOR_LABEL = {
  gray: "color.gray",
  blue: "color.blue",
  green: "color.green",
  yellow: "color.yellow",
  orange: "color.orange",
  red: "color.red",
} as const satisfies Record<StatusColor, MessageKey>;

export const optionSchema = z.object({
  value: z.string().min(1).max(40),
  color: z.enum(STATUS_COLORS).default("gray"),
  /** Shown as a tooltip when hovering the chip while this option is selected. */
  description: z.string().max(300).optional(),
});
export type StatusOption = z.infer<typeof optionSchema>;

/** How a bound value renders and edits; shared by status rows/properties and table columns. */
export type ValueSpec = {
  kind: "choice" | "count" | "text" | "boolean";
  options: StatusOption[];
  editable: boolean;
};

export const KIND_LABEL = {
  choice: "kind.choice",
  count: "kind.count",
  text: "kind.text",
  boolean: "kind.boolean",
} as const satisfies Record<ValueSpec["kind"], MessageKey>;
