import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FirstVisit } from "./FlatsPage";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("shows the walk-through once, and not again after Got it", async () => {
  render(<FirstVisit />);
  expect(await screen.findByRole("complementary", { name: "How this works" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(screen.queryByRole("complementary", { name: "How this works" })).toBeNull();
  cleanup();
  render(<FirstVisit />);
  await Promise.resolve();
  expect(screen.queryByRole("complementary", { name: "How this works" })).toBeNull();
});
