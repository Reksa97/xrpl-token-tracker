import { useEffect, useState, useRef } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { format as d3format } from "d3-format";
import { formatDate } from "../../shared/datetime.ts";
import {
  buildChartData,
  filterAddresses,
  getColorFromAddress,
  getSupply,
  parseOptionalAmount,
  sortAddresses,
  topHolderEntries,
  validateAmountRange,
  type HolderEntry,
} from "../../shared/stats.ts";
import type { Holders } from "../../shared/types.ts";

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
          >{`Median: ${d3format(".2s")(Number(medianEntry.value)).replace(
            "G",
            "B"
          )}`}</p>
        )}
        {averageEntry && (
          <p
            className="intro"
            style={{ color: averageEntry.color }}
          >{`Average: ${d3format(".2s")(Number(averageEntry.value)).replace(
            "G",
            "B"
          )}`}</p>
        )}
        <h3>Biggest selected holders</h3>
        {sortedPayload.map((entry, index) => (
          <p key={`item-${index}`} style={{ color: entry.color }}>
            {`${index + 1}. ${entry.name}: ${d3format(".2s")(
              Number(entry.value)
            ).replace("G", "B")}`}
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
  const urlParams = new URLSearchParams(globalThis.location.search);
  const highlightedAddress = urlParams.get("highlight") ?? "";
  const selectedToken = urlParams.get("token") ?? "parry";
  const [showMedian, setShowMedian] = useState<boolean>(true);
  const [showAverage, setShowAverage] = useState<boolean>(true);

  const [minAmount, setMinAmount] = useState<string>("");
  const [maxAmount, setMaxAmount] = useState<string>("");
  const [filterByMax, setFilterByMax] = useState<boolean>(false);

  const debounceTimer = useRef<number | undefined>(undefined);
  const errorMessage = validateAmountRange(minAmount, maxAmount);

  useEffect(() => {
    const selectedFile = `${selectedToken.toLowerCase()}-holders.json`;
    let cancelled = false;
    fetch(`/${selectedFile}`)
      .then((response) => response.json())
      .then((holders: Holders) => {
        if (cancelled) return;
        setData(holders);
        setChartData(buildChartData(holders));
        const initial = sortAddresses(holders.accounts).slice(0, 10);
        setSelectedAddresses(
          highlightedAddress
            ? [...new Set([...initial, highlightedAddress])]
            : initial,
        );
      })
      .catch((error) => {
        console.error("Error loading holders file:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedToken, highlightedAddress]);

  useEffect(() => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }

    if (errorMessage) return;

    const parsedMin = parseOptionalAmount(minAmount);
    const parsedMax = parseOptionalAmount(maxAmount);
    if (parsedMin === undefined && parsedMax === undefined) {
      return;
    }

    debounceTimer.current = setTimeout(() => {
      if (!data) return;
      setSelectedAddresses(
        filterAddresses(data.accounts, parsedMin, parsedMax, filterByMax),
      );
    }, 589) as unknown as number;

    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, [minAmount, maxAmount, filterByMax, errorMessage, data]);

  const selectableTokens = [
    "ellis",
    "parry",
    // Add more tokens here as needed
  ];

  if (selectableTokens.indexOf(selectedToken) === -1) {
    return (
      <div style={{ padding: "20px" }}>
        <h1>Invalid token selected</h1>
        <p>
          The token you are trying to access is not available. Please select a
          valid token from the following list:
        </p>
        <ul>
          {selectableTokens.map((token) => (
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
              border:
                errorMessage.includes("Minimum") ||
                errorMessage.includes("Invalid")
                  ? "1px solid red"
                  : "1px solid #ccc",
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
              border:
                errorMessage.includes("maximum") ||
                errorMessage.includes("Invalid") ||
                errorMessage.includes("less than maximum")
                  ? "1px solid red"
                  : "1px solid #ccc",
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
            {chartData?.length})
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
                    {`(${d3format(".2s")(now).replace("G", "B")}${
                      now !== maxHoldings
                        ? ", max " +
                          d3format(".2s")(maxHoldings).replace("G", "B")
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
              tickFormatter={(tick) =>
                d3format(".2s")(Number(tick)).replace("G", "B")
              }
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
