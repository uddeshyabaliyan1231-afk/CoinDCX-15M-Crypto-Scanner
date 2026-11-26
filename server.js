
app.get("/api/candles/:pair", async (req, res) => {
  const pair = req.params.pair;

  if (!/^B-[A-Z0-9]+_[A-Z0-9]+$/.test(pair)) {
    return res.status(400).json({ error: "Invalid pair" });
  }

  const now = Math.floor(Date.now() / 1000);
  const from = now - 300 * 15 * 60;

  try {
    const url = new URL(`${API}/market_data/candles`);
    url.searchParams.set("pair", pair);
    url.searchParams.set("interval", "15m");
    url.searchParams.set("startTime", String(from * 1000));
    url.searchParams.set("endTime", String(now * 1000));
    url.searchParams.set("limit", "500");

    const data = await api(url.toString());

    if (Array.isArray(data) && data.length) {
      return res.json({ success: true, candles: data });
    }
  } catch (error) {
    console.log("Generic candles unavailable:", error.message);
  }

  try {
    const url = new URL(`${PUBLIC_API}/market_data/candlesticks`);
    url.searchParams.set("pair", pair);
    url.searchParams.set("from", String(from));
    url.searchParams.set("to", String(now));
    url.searchParams.set("resolution", "15");
    url.searchParams.set("pcode", "f");

    const data = await api(url.toString());

    return res.json({
      success: true,
      candles: data.data || []
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: "Both candle endpoints failed: " + error.message
    });
  }
});
