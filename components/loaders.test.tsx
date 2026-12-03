import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BusyButton } from "./BusyButton";
import { PageLoader } from "./PageLoader";
import { WidgetLoader } from "./WidgetLoader";

describe("PageLoader", () => {
  it("is a named status, full screen unless it fills a content area", () => {
    const { rerender } = render(<PageLoader label="Loading the editor" />);
    const el = screen.getByRole("status", { name: "Loading the editor" });
    expect(el).toHaveClass("page-loader");
    expect(el).not.toHaveClass("page-loader-fill");
    rerender(<PageLoader fill />);
    expect(screen.getByRole("status")).toHaveClass("page-loader-fill");
  });
});

describe("WidgetLoader", () => {
  it("is a named status that shares no animation class with the page loader", () => {
    const { container } = render(<WidgetLoader label="Loading followers" />);
    expect(screen.getByRole("status", { name: "Loading followers" })).toHaveTextContent("Loading followers");
    expect(container.querySelector(".page-loader")).toBeNull();
  });

  it("keeps its name without the words", () => {
    render(<WidgetLoader label="Loading image" bare />);
    expect(screen.getByRole("status", { name: "Loading image" })).toHaveTextContent("");
  });
});

describe("BusyButton", () => {
  it("is busy and refuses a second click until the request ends, then works again", async () => {
    let finish = () => {};
    const onClick = vi.fn(() => new Promise<void>((r) => (finish = r)));
    render(<BusyButton onClick={onClick}>Go</BusyButton>);
    const b = screen.getByRole("button");
    fireEvent.click(b);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(b).toHaveAttribute("aria-busy", "true");
    await act(async () => finish());
    expect(b).toHaveAttribute("aria-busy", "false");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it("recovers when the request throws", async () => {
    render(<BusyButton onClick={() => Promise.reject(new Error("no"))}>Go</BusyButton>);
    await act(async () => fireEvent.click(screen.getByRole("button")));
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "false");
  });
});
