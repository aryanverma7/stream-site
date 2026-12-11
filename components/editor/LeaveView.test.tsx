import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { LeaveView } from "./LeaveView";
import { editorBackend } from "@/lib/testUtils";

const balance = { sick: { used: 1, allowed: 2, month: "2026-12" }, exam: { used: 0, allowed: 4, quarter: "2026-Q4" } };
const mine = { id: 1, kind: "exam", day: "2999-01-01", note: "Maths", created_by: "ed", created_at: 0, cancelled_at: null };
const old = { ...mine, id: 2, day: "2000-01-01", note: null };

describe("LeaveView", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the balance, Cancel only where allowed, and the server's refusal as is", async () => {
    editorBackend({
      "/leaves": { leaves: [mine, old], balance },
      "POST /leaves": { status: 400, body: { error: "No sick leave left this month." } },
    });
    render(<LeaveView role="editor" username="ed" />);
    expect(await screen.findByText("Sick 1 of 2 left this month · Exam 4 of 4 left this quarter")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel leave on 2999-01-01" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel leave on 2000-01-01" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take leave" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No sick leave left this month.");
  });

  it("says so and updates the list on success", async () => {
    editorBackend({
      "/leaves": { leaves: [], balance },
      "POST /leaves": { leaves: [mine], balance },
    });
    render(<LeaveView role="editor" username="ed" />);
    await screen.findByText("No leave coming up.");
    fireEvent.click(screen.getByRole("button", { name: "Take leave" }));
    expect(await screen.findByText("Leave taken.")).toBeInTheDocument();
    expect(screen.getByText("Maths")).toBeInTheDocument();
  });
});
