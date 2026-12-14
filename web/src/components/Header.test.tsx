import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Header } from "./Header";

describe("Header", () => {
  it("renders the SKYGATE wordmark and the version badge in a panel", () => {
    const { container } = render(<Header meta={{ version: "v1", color: "blue", buildVersion: "v0.3.0" }} />);
    expect(screen.getByText("SKYGATE")).toBeInTheDocument();
    expect(screen.getByText(/v1 · BLUE/)).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass("panel");
  });

  it("no longer contains the legend or the stats", () => {
    render(<Header meta={{ version: "v1", color: "blue", buildVersion: "v0.3.0" }} />);
    expect(screen.queryByText("Airborne")).not.toBeInTheDocument();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
