
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const API = "https://api.coindcx.com";
const PUBLIC_API = "https://public.coindcx.com";

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

async function api(url) {
  const response = await fetch(url, {
    headers: { "Accept": "application/json" },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(`CoinDCX API error: ${response.status}`);
  }

  return response.json();
}

// Get every active futures instrument in both margin modes.
app.get("/api/instruments", async (req, res) => {
  try {
    const modes = ["USDT", "INR"];

    const lists = await Promise.all(modes.map(async mode => {
      const url =
        `${API}/exchange/v1/derivatives/futures/data/active_instruments` +
        `?margin_currency_short_name%5B%5D=${mode}`;

      return api(url);
    }));

    const instruments = [...new Set(lists.flat().filter(
      item => typeof item === "string" && item.startsWith("B-")
    ))];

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

// Fetch 15-minute futures candles.
app.get("/api/candles/:pair", async (req, res) => {
  try {
    const pair = req.params.pair;

    if (!/^B-[A-Z0-9]+_[A-Z0-9]+$/.test(pair)) {
      return res.status(400).json({ error: "Invalid instrument" });
    }

    const now = Math.floor(Date.now() / 1000);
    const from = now - 300 * 15 * 60;

    const url = new URL(`${PUBLIC_API}/market_data/candlesticks`);
    url.searchParams.set("pair", pair);
    url.searchParams.set("from", from);
    url.searchParams.set("to", now);
    url.searchParams.set("resolution", "15");
    url.searchParams.set("pcode", "f");

    let data = await api(url.toString());

    // Fallback to the documented general candle endpoint.
    if (!data.data || !data.data.length) {
      const fallback = new URL(`${API}/market_data/candles`);
      fallback.searchParams.set("pair", pair);
      fallback.searchParams.set("interval", "15m");
      fallback.searchParams.set("limit", "500");
      data = await api(fallback.toString());
    }

    const candles = Array.isArray(data) ? data : (data.data || []);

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

// Current futures prices.
app.get("/api/prices", async (req, res) => {
  try {
    const data = await api(
      `${PUBLIC_API}/market_data/v3/current_prices/futures/rt`
    );
    res.json(data);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/health", (req, res) => {
  res.json({ status: "online", exchange: "CoinDCX" });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CoinDCX scanner running on port ${PORT}`);
});
