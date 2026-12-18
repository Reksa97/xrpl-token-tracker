import { describe, expect, it } from "vitest";
import { formatDate } from "./datetime.ts";

describe("formatDate", () => {
  const date = new Date(2024, 0, 5, 9, 7, 3);

  it("formats the chart tooltip timestamp in local time", () => {
    expect(formatDate(date, "dd.MM.yyyy HH:mm:ss")).toBe("05.01.2024 09:07:03");
  });

  it("formats the axis tick", () => {
    expect(formatDate(date, "dd.MM.")).toBe("05.01.");
  });

  it("returns an empty string for an invalid date", () => {
    expect(formatDate(new Date("nope"), "dd.MM.yyyy HH:mm:ss")).toBe("");
  });

  it("keeps text that is not a known token", () => {
    expect(formatDate(date, "yyyy-MM-dd")).toBe("2024-01-05");
    expect(formatDate(date, "on yyyy")).toBe("on 2024");
    expect(formatDate(date, "")).toBe("");
  });
});
