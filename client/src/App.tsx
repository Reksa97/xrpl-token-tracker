import { useEffect, useState, useRef } from "react";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { formatDate } from "../../shared/datetime.ts";
import {
  amountRangeState,
  buildChartData,
  filterAction,
  filterAddresses,
  formatTokenAmount,
  getSupply,
  initialSelection,
  parseOptionalAmount,
  sortAddresses,
  topHolderEntries,
  type ChartRow,
  type HolderEntry,
} from "../../shared/stats.ts";
import type { Holders } from "../../shared/types.ts";
import {
  CHART_KEYBOARD_HELP,
  chartDescription,
  plottedSeries,
  SELECT_KEYBOARD_HELP,
  summarizeSeries,
} from "./chartText.ts";
import "./App.css";

const SELECTABLE_TOKENS = ["ellis", "parry"];
const HOLDER_COLORS = 10;

const axisTick = { fill: "var(--muted)", fontSize: 12 };

function tokenHref(token: string, highlight: string): string {
  const params = new URLSearchParams();
  params.set("token", token);
  if (highlight) params.set("highlight", highlight);
  return `?${params.toString()}`;
}

function seriesStroke(address: string, index: number, highlight: string): string {
  if (address === highlight) return "var(--series-highlight)";
  return `var(--holder-${index % HOLDER_COLORS})`;
}

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: HolderEntry[];
  label?: string | number;
}) => {
  if (active && payload && payload.length) {
    const sortedPayload = topHolderEntries(payload);
    const medianEntry = payload.find((entry) => entry.dataKey === "median");
    const averageEntry = payload.find((entry) => entry.dataKey === "average");
    const summaryLine = (entry: HolderEntry, name: string) => (
      <p key={name}>
        <span className="swatch" style={{ background: entry.color }} />
        {`${name}: ${formatTokenAmount(Number(entry.value))}`}
      </p>
    );

    return (
      <div className="chart-tooltip" role="status" aria-live="polite">
        <p>{`Time: ${formatDate(new Date(label ?? ""), "dd.MM.yyyy HH:mm:ss")}`}</p>
        {medianEntry && summaryLine(medianEntry, "Median")}
        {averageEntry && summaryLine(averageEntry, "Average")}
        <p>Biggest selected holders</p>
        {sortedPayload.map((entry, index) => (
          <p key={`${entry.dataKey ?? index}`}>
            <span className="swatch" style={{ background: entry.color }} />
            {`${index + 1}. ${entry.name}: ${formatTokenAmount(Number(entry.value))}`}
          </p>
        ))}
      </div>
    );
  }

  return null;
};

const App = () => {
  const [data, setData] = useState<Holders>();
  const [chartData, setChartData] = useState<ChartRow[]>();
  const [selectedAddresses, setSelectedAddresses] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const urlParams = new URLSearchParams(globalThis.location.search);
  const highlightedAddress = (urlParams.get("highlight") ?? "").trim();
  const selectedToken = (urlParams.get("token") ?? "parry").trim().toLowerCase();
  const tokenIsKnown = SELECTABLE_TOKENS.includes(selectedToken);
  const [requestToken, setRequestToken] = useState(selectedToken);
  if (requestToken !== selectedToken) {
    setRequestToken(selectedToken);
    setData(undefined);
    setChartData(undefined);
    setSelectedAddresses([]);
    setLoadError("");
  }
  const loading = tokenIsKnown && !data && !loadError;
  const [showMedian, setShowMedian] = useState<boolean>(true);
  const [showAverage, setShowAverage] = useState<boolean>(true);

  const [minAmount, setMinAmount] = useState<string>("");
  const [maxAmount, setMaxAmount] = useState<string>("");
  const [filterByMax, setFilterByMax] = useState<boolean>(false);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const appliedFilter = useRef({ min: "", max: "" });
  const validation = amountRangeState(minAmount, maxAmount);
  const errorMessage = validation.message;
  const amountDescribedBy = errorMessage ? "amount-error" : undefined;

  useEffect(() => {
    document.title = tokenIsKnown
      ? `${selectedToken.toUpperCase()} holders`
      : "Unknown token";
  }, [selectedToken, tokenIsKnown]);

  useEffect(() => {
    if (!tokenIsKnown) return;
    const selectedFile = `${selectedToken}-holders.json`;
    let cancelled = false;
    fetch(`/${selectedFile}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<Holders>;
      })
      .then((holders) => {
        if (cancelled) return;
        if (!holders?.accounts || !Array.isArray(holders.timestamps)) {
          throw new Error("Holders file is missing accounts");
        }
        setLoadError("");
        setData(holders);
        setChartData(buildChartData(holders));
        setSelectedAddresses(initialSelection(holders.accounts, highlightedAddress));
      })
      .catch((error) => {
        console.error("Error loading holders file:", error);
        if (cancelled) return;
        setData(undefined);
        setChartData(undefined);
        setLoadError(`Could not load ${selectedFile}`);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedToken, highlightedAddress, tokenIsKnown]);

  useEffect(() => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }
    if (errorMessage) return;

    const action = filterAction(
      appliedFilter.current.min,
      appliedFilter.current.max,
      minAmount,
      maxAmount,
    );
    if (action === "ignore") return;

    const delay = action === "restore" ? 0 : 589;
    if (action === "restore") appliedFilter.current = { min: "", max: "" };
    else appliedFilter.current = { min: minAmount, max: maxAmount };
    const parsedMin = parseOptionalAmount(minAmount);
    const parsedMax = parseOptionalAmount(maxAmount);
    debounceTimer.current = setTimeout(() => {
      if (!data) return;
      setSelectedAddresses(
        action === "restore"
          ? initialSelection(data.accounts, highlightedAddress)
          : filterAddresses(data.accounts, parsedMin, parsedMax, filterByMax),
      );
    }, delay);

    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, [minAmount, maxAmount, filterByMax, errorMessage, data, highlightedAddress]);

  const description = chartDescription({
    token: selectedToken,
    start: data?.startTimestamp,
    end: data?.endTimestamp,
    snapshotCount: chartData?.length ?? 0,
    selectedCount: selectedAddresses.length,
    showMedian,
    showAverage,
  });
  const series = plottedSeries({
    showMedian,
    showAverage,
    addresses: selectedAddresses,
  });
  const tableRows = chartData ? summarizeSeries(chartData, series) : [];

  if (!tokenIsKnown) {
    return (
      <main className="page">
        <h1>Unknown token</h1>
        <p>Choose one of the tokens this page can chart.</p>
        <nav className="token-nav" aria-label="Token">
          <ul>
            {SELECTABLE_TOKENS.map((token) => (
              <li key={token}>
                <a href={`?token=${token}`}>{token.toUpperCase()}</a>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    );
  }

  return (
    <>
      <a className="skip-link" href="#balance-history">
        Skip to chart
      </a>
      <main className="page">
        <h1>{selectedToken.toUpperCase()} holders</h1>
        <nav className="token-nav" aria-label="Token">
          <ul>
            {SELECTABLE_TOKENS.map((token) => (
              <li key={token}>
                <a
                  href={tokenHref(token, highlightedAddress)}
                  aria-current={token === selectedToken ? "page" : undefined}
                >
                  {token.toUpperCase()}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {loading && !loadError && <p role="status">Loading holder file…</p>}
        {loadError && (
          <p className="form-error" role="alert">
            {loadError}
          </p>
        )}

        <fieldset className="checks">
          <legend>Chart lines</legend>
          <label>
            <input
              type="checkbox"
              checked={showMedian}
              onChange={() => setShowMedian(!showMedian)}
            />
            Show median
          </label>
          <label>
            <input
              type="checkbox"
              checked={showAverage}
              onChange={() => setShowAverage(!showAverage)}
            />
            Show average
          </label>
        </fieldset>

        <fieldset>
          <legend>Amount filter</legend>
          <div className="amount-fields">
            <label htmlFor="min-amount">
              Minimum amount
              <input
                id="min-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={minAmount}
                aria-invalid={validation.minInvalid}
                aria-describedby={amountDescribedBy}
                onChange={(event) => {
                  setMinAmount(event.target.value);
                }}
              />
            </label>
            <label htmlFor="max-amount">
              Maximum amount
              <input
                id="max-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={maxAmount}
                aria-invalid={validation.maxInvalid}
                aria-describedby={amountDescribedBy}
                onChange={(event) => {
                  setMaxAmount(event.target.value);
                }}
              />
            </label>
          </div>
          {errorMessage && (
            <p id="amount-error" className="form-error" role="alert">
              {errorMessage}
            </p>
          )}
          <label className="filter-option">
            <input
              type="checkbox"
              checked={filterByMax}
              aria-describedby="filter-hint"
              onChange={() => setFilterByMax(!filterByMax)}
            />
            Filter by maximum holdings
          </label>
          <p id="filter-hint" className="hint">
            When this is checked, addresses are filtered by their highest balance.
            Otherwise their current balance is used. Leave a field empty for no bound.
          </p>
        </fieldset>

        {data && (
          <div className="holders">
            <label htmlFor="holders">Holder addresses</label>
            <p id="holders-count">
              Selected addresses: {selectedAddresses.length} out of{" "}
              {Object.keys(data.accounts).length}.
            </p>
            <p id="holders-help" className="hint">
              {SELECT_KEYBOARD_HELP}
            </p>
            <select
              id="holders"
              multiple
              aria-describedby="holders-count holders-help"
              value={selectedAddresses}
              onChange={(event) => {
                const selected = Array.from(event.target.selectedOptions).map(
                  (option) => option.value,
                );
                setSelectedAddresses(selected);
              }}
            >
              {sortAddresses(data.accounts).map((address, index) => {
                const { maxHoldings = 0, now = 0 } = data.accounts[address];
                return (
                  <option key={address} value={address}>
                    {index + 1}: {address}{" "}
                    {`(${formatTokenAmount(now)}${
                      now !== maxHoldings ? ", max " + formatTokenAmount(maxHoldings) : ""
                    }) ${((now * 100) / getSupply(selectedToken)).toFixed(1)}%`}
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {chartData && (
          <figure
            id="balance-history"
            tabIndex={-1}
            aria-labelledby="balance-heading"
            aria-describedby="balance-summary"
          >
            <h2 id="balance-heading">Balance history</h2>
            <p id="balance-summary">{description}</p>
            <p className="hint">{CHART_KEYBOARD_HELP}</p>
            <ul className="legend">
              {showMedian && (
                <li>
                  <span
                    className="swatch swatch-line"
                    style={{ borderTopColor: "var(--series-median)" }}
                  />
                  Median
                </li>
              )}
              {showAverage && (
                <li>
                  <span
                    className="swatch swatch-line swatch-dashed"
                    style={{ borderTopColor: "var(--series-average)" }}
                  />
                  Average
                </li>
              )}
              {selectedAddresses.map((address, index) => (
                <li key={address}>
                  <span
                    className="swatch"
                    style={{ background: seriesStroke(address, index, highlightedAddress) }}
                  />
                  {address}
                </li>
              ))}
            </ul>
            <div className="chart-frame">
              <ResponsiveContainer width="100%" height={520}>
                <LineChart
                  data={chartData}
                  accessibilityLayer
                  role="img"
                  title={`${selectedToken.toUpperCase()} holder balances`}
                  desc={description}
                  margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                >
                  <XAxis
                    dataKey="timestamp"
                    tickFormatter={(tick) => formatDate(new Date(tick), "dd.MM.")}
                    minTickGap={40}
                    tick={axisTick}
                    stroke="var(--border)"
                  />
                  <YAxis
                    tickFormatter={(tick) => formatTokenAmount(Number(tick))}
                    allowDataOverflow
                    width={72}
                    tick={axisTick}
                    stroke="var(--border)"
                  />
                  <Tooltip content={<CustomTooltip />} offset={40} />
                  {showMedian && (
                    <Line
                      type="monotone"
                      dataKey="median"
                      name="Median"
                      stroke="var(--series-median)"
                      strokeWidth={2.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                  {showAverage && (
                    <Line
                      type="monotone"
                      dataKey="average"
                      name="Average"
                      stroke="var(--series-average)"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                  {selectedAddresses.map((address, index) => (
                    <Line
                      key={address}
                      type="monotone"
                      dataKey={address}
                      name={address}
                      stroke={seriesStroke(address, index, highlightedAddress)}
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <details>
              <summary tabIndex={0}>Chart data as a table</summary>
              <div className="table-wrap">
                <table>
                  <caption>{`${selectedToken.toUpperCase()} plotted series`}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Series</th>
                      <th scope="col">Start</th>
                      <th scope="col">End</th>
                      <th scope="col">Lowest</th>
                      <th scope="col">Highest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">{row.label}</th>
                        <td>{row.start}</td>
                        <td>{row.end}</td>
                        <td>{row.lowest}</td>
                        <td>{row.highest}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </figure>
        )}
      </main>
    </>
  );
};

export default App;
