import { describe, expect, it } from "vitest";
import { camDate } from "./SecOsd";

describe("camDate", () => {
  it("reads like a camcorder stamp, 12-hour with AM/PM", () => {
    expect(camDate(new Date(2026, 11, 15, 0, 5, 9))).toBe("DEC 15 2026  12:05:09 AM");
    expect(camDate(new Date(2026, 0, 3, 13, 40, 0))).toBe("JAN 03 2026  01:40:00 PM");
  });
});
