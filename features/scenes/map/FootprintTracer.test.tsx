import { fireEvent, render, screen } from "@testing-library/react";
import { FootprintTracer } from "./FootprintTracer";

describe("FootprintTracer", () => {
  beforeEach(() => {
    jest
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue({ left: 0, top: 0, width: 100, height: 100 } as DOMRect);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("traces, saves, and exports image-normalized vertices for a selected building", () => {
    render(<FootprintTracer />);
    const map = screen.getByRole("application", { name: "Tap the map to add outline vertices" });

    fireEvent.click(map, { clientX: 10, clientY: 20 });
    fireEvent.click(map, { clientX: 30, clientY: 20 });
    fireEvent.click(map, { clientX: 20, clientY: 40 });

    expect(screen.getByText(/3 draft points/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save outline" }));

    const building = screen.getByLabelText("Building") as HTMLSelectElement;
    const exported = screen.getByLabelText("Saved footprints by place id") as HTMLTextAreaElement;
    expect(exported.value).toContain(
      `"${building.value}": [\n    {\n      "x": 0.1,\n      "y": 0.2\n    }`,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("allows undoing points and does not save fewer than three vertices", () => {
    render(<FootprintTracer />);
    const map = screen.getByRole("application", { name: "Tap the map to add outline vertices" });

    fireEvent.click(map, { clientX: 25, clientY: 25 });
    fireEvent.click(screen.getByRole("button", { name: "Undo point" }));
    expect(screen.getByText(/0 draft points/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save outline" })).toBeDisabled();
  });
});
