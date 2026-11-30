/**
 * Notes condition filter: the four conditions, their wording, the text box for
 * contains / does not contain, and encoding into the `flt` URL token.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { ConditionFilterRow } from "@/components/filters/ConditionFilterRow";
import { LEAD_CONDITION_FIELDS } from "@/lib/filters/leadFields";
import type { FilterCondition, FilterOperator } from "@/lib/filters/types";
import {
  conditionsToQueryParams,
  decodeConditionToken,
  parseConditionsFromQuery,
} from "@/lib/filters/url";

const notesField = LEAD_CONDITION_FIELDS.find((f) => f.key === "notes")!;

function renderRow(operator: FilterOperator, value = "") {
  const onChange = jest.fn();
  const condition: FilterCondition = { id: "c0", field: "notes", operator, value };
  render(
    <ConditionFilterRow
      fields={LEAD_CONDITION_FIELDS}
      condition={condition}
      onChange={onChange}
      onRemove={jest.fn()}
    />,
  );
  return onChange;
}

describe("Notes filter field", () => {
  test("offers exactly the four Notes conditions", () => {
    expect(notesField).toBeDefined();
    expect(notesField.type).toBe("text");
    expect(notesField.operators).toEqual([
      "contains",
      "not_contains",
      "empty",
      "not_empty",
    ]);
  });

  test.each([
    ["empty", "is empty"],
    ["not_empty", "is not empty"],
  ] as const)("%s reads '%s' and has no text box", (op, label) => {
    renderRow(op);
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  test.each([
    ["contains", "contains"],
    ["not_contains", "does not contain"],
  ] as const)("%s reads '%s' and shows a text box", (op, label) => {
    renderRow(op, "pricing");
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("pricing");
  });

  test("typed text is applied", () => {
    const onChange = renderRow("contains");
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "Follow Up" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ field: "notes", operator: "contains", value: "Follow Up" }),
    );
  });

  test("other fields keep their usual wording", () => {
    const onChange = jest.fn();
    render(
      <ConditionFilterRow
        fields={LEAD_CONDITION_FIELDS}
        condition={{ id: "c1", field: "company", operator: "empty", value: "" }}
        onChange={onChange}
        onRemove={jest.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "empty" })).toBeInTheDocument();
  });
});

describe("Notes conditions in the URL / saved views", () => {
  test("round-trip text with spaces, pipes, percent signs and accents", () => {
    const value = "50% | prix réduit";
    const { flt } = conditionsToQueryParams([
      { id: "a", field: "notes", operator: "not_contains", value },
      { id: "b", field: "notes", operator: "empty", value: "" },
    ]);
    expect(flt).toHaveLength(2);
    const decoded = decodeConditionToken((flt as string[])[0], "x");
    expect(decoded).toMatchObject({ field: "notes", operator: "not_contains", value });

    const restored = parseConditionsFromQuery({ flt });
    expect(restored.map((c) => [c.field, c.operator, c.value])).toEqual([
      ["notes", "not_contains", value],
      ["notes", "empty", "1"],
    ]);
  });
});
