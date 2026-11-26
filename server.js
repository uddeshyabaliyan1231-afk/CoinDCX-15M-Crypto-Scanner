
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const API = "https://api.coindcx.com";
const PUBLIC_API = "https://public.coindcx.com";

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

async function api(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error("API HTTP " + response.status);
  }

  return response.json();
}

// Active futures instruments
app.get("/api/instruments", async (req, res) => {
  try {
    const modes = ["USDT", "INR"];

    const lists = await Promise.all(
      modes.map(async mode => {
        const url =
          API +
          "/exchange/v1/derivatives/futures/data/active_instruments" +
          "?margin_currency_short_name%5B%5D=" + mode;

        return api(url);
      })
    );

    const instruments = [
      ...new Set(
        lists.flat().filter(
          x => typeof x === "string" && x.startsWith("B-")
        )
      )
    ];

    res.json({
      success: true,
      count: instruments.length,
      instruments
    });

  } catch (error) {
    res.status(502).json({
      success: false,
      error: error.message
    });
  }
});

// 15-minute candles
app.get("/api/candles/:pair", async (req, res) => {
  const pair = req.params.pair;

  if (!/^B-[A-Z0-9]+_[A-Z0-9]+$/.test(pair)) {
    return res.status(400).json({
      success: false,
      error: "Invalid pair"
    });
  }

  const now = Math.floor(Date.now() / 1000);
  const from = now - 300 * 15 * 60;

  try {
    const url = new URL(
      PUBLIC_API + "/market_data/candlesticks"
    );

    url.searchParams.set("pair", pair);
    url.searchParams.set("from", String(from));
    url.searchParams.set("to", String(now));
    url.searchParams.set("resolution", "15");
    url.searchParams.set("pcode", "f");

    const data = await api(url.toString());

    const candles = Array.isArray(data)
      ? data
      : data.data || [];

    res.json({
      success: true,
      candles
    });

  } catch (error) {
    res.status(502).json({
      success: false,
      error: error.message
    });
  }
});

// Current futures prices
app.get("/api/prices", async (req, res) => {
  try {
    const data = await api(
      PUBLIC_API +
      "/market_data/v3/current_prices/futures/rt"
    );

    res.json(data);

  } catch (error) {
    res.status(502).json({
      success: false,
      error: error.message
    });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "online",
    exchange: "CoinDCX",
    timeframe: "15m"
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("CoinDCX Scanner running on port " + PORT);
});
