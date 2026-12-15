// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Holders } from "../../shared/types.ts";
import App from "./App.tsx";
import { CHART_KEYBOARD_HELP, SELECT_KEYBOARD_HELP } from "./chartText.ts";

const START = "2024-06-01T00:00:00.000Z";
const END = "2024-07-01T00:00:00.000Z";

function holders(): Holders {
  return {
    startTimestamp: START,
    endTimestamp: END,
    timestamps: [START, END],
    accounts: {
      rAlpha: { now: 20, maxHoldings: 30, [START]: 10, [END]: 20 },
      rBeta: { now: 5, maxHoldings: 5, [START]: 4, [END]: 5 },
    },
  };
}

function stubFetch(body: Holders = holders()) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (/^https?:/i.test(url)) throw new Error(`unexpected network request ${url}`);
    return {
      ok: true,
      json: async () => body,
    };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

class SilentResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", SilentResizeObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 800,
    height: 520,
    top: 0,
    left: 0,
    bottom: 520,
    right: 800,
    x: 0,
    y: 0,
    toJSON() {
      return {};
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("holder chart page", () => {
  it("names the controls, the chart, and the data table", async () => {
    window.history.replaceState(null, "", "/?token=parry");
    const fetchMock = stubFetch();
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole("status").textContent).toContain("Loading holder file");
    const list = await screen.findByRole("listbox", { name: "Holder addresses" });
    expect(fetchMock).toHaveBeenCalledWith("/parry-holders.json");
    expect(document.title).toBe("PARRY holders");
    expect(screen.getByRole("link", { name: "PARRY" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("checkbox", { name: "Show median" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Show average" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Minimum amount" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Maximum amount" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Filter by maximum holdings" })).toBeTruthy();
    expect(list.getAttribute("aria-describedby")).toContain("holders-help");
    expect(screen.getByText(SELECT_KEYBOARD_HELP)).toBeTruthy();

    const chart = screen.getByRole("img", { name: "PARRY holder balances" });
    expect(chart.querySelector("desc")?.textContent).toContain("2 snapshots");
    expect(chart.getAttribute("tabindex")).toBe("0");
    const figure = screen.getByRole("figure", { name: "Balance history" });
    expect(figure.getAttribute("aria-describedby")).toBe("balance-summary");

    const disclosure = screen.getByText("Chart data as a table");
    expect(disclosure.tagName).toBe("SUMMARY");
    disclosure.focus();
    expect(document.activeElement).toBe(disclosure);
    await user.keyboard("{Enter}");
    expect(screen.getByRole("table", { name: "PARRY plotted series" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Median" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Average" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "rAlpha" })).toBeTruthy();
  });

  it("moves through the page from the keyboard and announces a bad amount", async () => {
    window.history.replaceState(null, "", "/?token=ellis");
    stubFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("listbox", { name: "Holder addresses" });

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Skip to chart" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "ELLIS" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "PARRY" }));

    const minimum = screen.getByRole("textbox", { name: "Minimum amount" });
    const maximum = screen.getByRole("textbox", { name: "Maximum amount" });
    minimum.focus();
    await user.keyboard("abc");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Invalid minimum number");
    expect(minimum.getAttribute("aria-invalid")).toBe("true");
    expect(minimum.getAttribute("aria-describedby")).toBe("amount-error");
    expect(maximum.getAttribute("aria-invalid")).toBe("false");

    const chart = screen.getByRole("img", { name: "ELLIS holder balances" });
    expect(screen.getByText(CHART_KEYBOARD_HELP)).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(maximum);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("checkbox", { name: "Filter by maximum holdings" }),
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("listbox", { name: "Holder addresses" }));
    await user.tab();
    expect(document.activeElement).toBe(chart);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(chart);
    await user.tab();
    expect(document.activeElement?.tagName).toBe("SUMMARY");
  });

  it("does not fetch an unknown token", () => {
    window.history.replaceState(null, "", "/?token=other");
    const fetchMock = stubFetch();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Unknown token" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ELLIS" }).getAttribute("href")).toBe("?token=ellis");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.title).toBe("Unknown token");
  });
});
