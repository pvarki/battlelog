import { expect, test } from "vitest";
import {
  behaviorChanged,
  blankRule,
  pickReference,
  pickSource,
  pickTargetField,
  problem,
  ruleForms,
} from "./model.ts";

const forms = ruleForms([
  {
    id: "1",
    type: "form",
    config: {
      reportType: "kit",
      title: "Kit",
      fields: [
        { id: "a", kind: "data", label: "Count", input: "number", options: [] },
        { id: "b", kind: "data", label: "Ready", input: "checkbox", options: [] },
        { id: "c", kind: "data", label: "State", input: "radio", options: ["Free", "Busy"] },
        { id: "d", kind: "data", label: "Items", input: "multiselect", options: ["A", "B"] },
      ],
    },
  },
]);
const rule = { ...blankRule(), sourceType: "form-task", field: "state", active: "go" };

test("rules offer radio values and omit fields that store lists", () => {
  const { fields } = forms[0]!;
  expect(fields.find((f) => f.path === "state")?.values?.map((v) => v.value)).toEqual([
    "Free",
    "Busy",
  ]);
  expect(fields.some((f) => f.path === "items")).toBe(false);
});

test("a target field's type decides how its values are written", () => {
  const referred = pickReference(rule, 0, "kit", "form-kit", forms);
  const counted = pickTargetField(referred, 0, "count", forms);
  expect(counted.targets[0]!.valueType).toBe("number");
  expect(pickTargetField(counted, 0, "ready", forms).targets[0]!.valueType).toBe("boolean");
  expect(pickTargetField(counted, 0, "other", forms).targets[0]).not.toHaveProperty("valueType");
});

test("picking the same choice again keeps what follows it", () => {
  expect(pickSource(rule, "form-task")).toBe(rule);
  expect(pickSource(rule, "form-kit")).toMatchObject({ field: "", active: "" });
});

test("a rename is not a change in behaviour", () => {
  expect(behaviorChanged(rule, { ...rule, name: "Other" })).toBe(false);
  expect(behaviorChanged(rule, { ...rule, active: "stop" })).toBe(true);
});

test("a reserved item needs a value to go back to", () => {
  const filled = {
    ...rule,
    name: "R",
    targets: [{ ...blankRule().targets[0]!, reference: "kit", targetType: "t", active: "x" }],
  };
  expect(problem(filled)).toBe("Choose what to set reserved items back to.");
  expect(
    problem({ ...filled, targets: [{ ...filled.targets[0]!, released: "y" }] }),
  ).toBeUndefined();
});
