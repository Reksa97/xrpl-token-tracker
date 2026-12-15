import { useEffect, useState, useRef } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { formatDate } from "../../shared/datetime.ts";
import {
  amountRangeState,
  buildChartData,
  filterAction,
  filterAddresses,
  formatTokenAmount,
  getColorFromAddress,
  getSupply,
  initialSelection,
  parseOptionalAmount,
  sortAddresses,
  topHolderEntries,
  type HolderEntry,
} from "../../shared/stats.ts";
import type { Holders } from "../../shared/types.ts";

const SELECTABLE_TOKENS = ["ellis", "parry"];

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

    return (
      <div
        className="custom-tooltip"
        style={{
          backgroundColor: "#333",
          color: "#fff",
          padding: "10px",
          borderRadius: "5px",
        }}
      >
        <p className="label">{`Time: ${formatDate(
          new Date(label ?? ""),
          "dd.MM.yyyy HH:mm:ss"
        )}`}</p>
        {medianEntry && (
          <p
            className="intro"
            style={{ color: medianEntry.color }}
          >{`Median: ${formatTokenAmount(Number(medianEntry.value))}`}</p>
        )}
        {averageEntry && (
          <p
            className="intro"
            style={{ color: averageEntry.color }}
          >{`Average: ${formatTokenAmount(Number(averageEntry.value))}`}</p>
        )}
        <h3>Biggest selected holders</h3>
        {sortedPayload.map((entry, index) => (
          <p key={`item-${index}`} style={{ color: entry.color }}>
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
  const [chartData, setChartData] = useState<ReturnType<typeof buildChartData>>();
  const [selectedAddresses, setSelectedAddresses] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const urlParams = new URLSearchParams(globalThis.location.search);
  const highlightedAddress = (urlParams.get("highlight") ?? "").trim();
  const selectedToken = (urlParams.get("token") ?? "parry").trim().toLowerCase();
  const tokenIsKnown = SELECTABLE_TOKENS.includes(selectedToken);
  const [showMedian, setShowMedian] = useState<boolean>(true);
  const [showAverage, setShowAverage] = useState<boolean>(true);

  const [minAmount, setMinAmount] = useState<string>("");
  const [maxAmount, setMaxAmount] = useState<string>("");
  const [filterByMax, setFilterByMax] = useState<boolean>(false);

  const debounceTimer = useRef<number | undefined>(undefined);
  const appliedFilter = useRef({ min: "", max: "" });
  const validation = amountRangeState(minAmount, maxAmount);
  const errorMessage = validation.message;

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
    }, delay) as unknown as number;

    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, [minAmount, maxAmount, filterByMax, errorMessage, data, highlightedAddress]);

  if (!tokenIsKnown) {
    return (
      <div style={{ padding: "20px" }}>
        <h1>Invalid token selected</h1>
        <p>
          The token you are trying to access is not available. Please select a
          valid token from the following list:
        </p>
        <ul>
          {SELECTABLE_TOKENS.map((token) => (
            <li key={token}>
              <a href={`?token=${token}`}>{token.toUpperCase()}</a>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div style={{ padding: "20px" }}>
      <h1>{selectedToken.toUpperCase()} holders</h1>
      {loadError && <p>{loadError}</p>}

      <div style={{ marginBottom: "20px" }}>
        <label style={{ display: "block", marginBottom: "5px" }}>
          <input
            type="checkbox"
            checked={showMedian}
            onChange={() => setShowMedian(!showMedian)}
            style={{ marginRight: "10px" }}
          />
          Show Median
        </label>
        <label style={{ display: "block", marginBottom: "5px" }}>
          <input
            type="checkbox"
            checked={showAverage}
            onChange={() => setShowAverage(!showAverage)}
            style={{ marginRight: "10px" }}
          />
          Show Average
        </label>
      </div>

      <div style={{ marginBottom: "20px" }}>
        <label>
          Minimum amount:
          <input
            type="text"
            value={minAmount}
            onChange={(e) => {
              setMinAmount(e.target.value);
            }}
            style={{
              marginLeft: "10px",
              marginRight: "20px",
              border: validation.minInvalid ? "1px solid red" : "1px solid #ccc",
            }}
          />
        </label>
        <label>
          Maximum amount:
          <input
            type="text"
            value={maxAmount}
            onChange={(e) => {
              setMaxAmount(e.target.value);
            }}
            style={{
              marginLeft: "10px",
              border: validation.maxInvalid ? "1px solid red" : "1px solid #ccc",
            }}
          />
        </label>
        {errorMessage && (
          <span style={{ color: "red", marginLeft: "10px" }}>
            {errorMessage}
          </span>
        )}
      </div>
      <div style={{ marginBottom: "20px" }}>
        <label>
          <input
            type="checkbox"
            checked={filterByMax}
            onChange={() => setFilterByMax(!filterByMax)}
            style={{ marginRight: "10px" }}
          />
          Filter by maxHoldings (if not checked, filter by current holdings)
        </label>
        <p style={{ fontSize: "12px", color: "#555", marginTop: "5px" }}>
          If this box is checked, addresses are filtered using their maxHoldings
          values. Otherwise, their current holdings are used.
        </p>
      </div>

      {data && (
        <>
          <p>
            Selected Addresses: ({selectedAddresses.length} out of{" "}
            {Object.keys(data.accounts).length})
          </p>
          <select
            multiple
            onChange={(e) => {
              const selected = Array.from(e.target.selectedOptions).map(
                (option) => option.value
              );
              setSelectedAddresses(selected);
            }}
            style={{
              width: "600px",
              height: "300px",
              padding: "10px",
              border: "1px solid #ccc",
              borderRadius: "4px",
              fontSize: "14px",
              overflowY: "scroll",
            }}
            value={selectedAddresses}
          >
            {sortAddresses(data.accounts).map((address, index) => {
                const { maxHoldings = 0, now = 0 } = data.accounts[address];
                return (
                  <option key={address} value={address}>
                    {index + 1}: {address}{" "}
                    {`(${formatTokenAmount(now)}${
                      now !== maxHoldings
                        ? ", max " + formatTokenAmount(maxHoldings)
                        : ""
                    }) ${((now * 100) / getSupply(selectedToken)).toFixed(1)}%`}
                  </option>
                );
              })}
          </select>
        </>
      )}

      {chartData && (
        <div
          style={{
            marginTop: "20px",
            display: "flex",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <LineChart width={1100} height={700} data={chartData}>
            <XAxis
              dataKey="timestamp"
              tickFormatter={(tick) => formatDate(new Date(tick), "dd.MM.")}
              minTickGap={40}
            />
            <YAxis
              tickFormatter={(tick) => formatTokenAmount(Number(tick))}
              /*  domain={[0, 65_000_000]} */
              allowDataOverflow
            />
            <Tooltip content={<CustomTooltip />} offset={40} />
            {showMedian && (
              <Line
                type="monotone"
                dataKey="median"
                stroke="cyan"
                dot={false}
              />
            )}
            {showAverage && (
              <Line
                type="monotone"
                dataKey="average"
                stroke="white"
                dot={false}
              />
            )}
            {selectedAddresses.length > 0 &&
              selectedAddresses.map((address: string) => (
                <Line
                  key={address}
                  type="monotone"
                  dataKey={address}
                  stroke={
                    address === highlightedAddress
                      ? "magenta"
                      : getColorFromAddress(address)
                  }
                  dot={false}
                />
              ))}
          </LineChart>
        </div>
      )}
    </div>
  );
};

export default App;
