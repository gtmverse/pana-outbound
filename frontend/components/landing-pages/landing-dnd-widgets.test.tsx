import { fireEvent, render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { PaletteDraggableBlock } from "./landing-dnd-widgets";

describe("PaletteDraggableBlock", () => {
  it("a single click asks the editor to jump to (or add) the block", () => {
    const onActivate = jest.fn();
    render(
      <DndContext>
        <PaletteDraggableBlock type="tickets" onActivate={onActivate} onPage />
      </DndContext>,
    );
    fireEvent.click(screen.getByText("Tickets"));
    expect(onActivate).toHaveBeenCalledWith("tickets");
    expect(screen.getByLabelText("On this page")).toBeTruthy();
  });
});
