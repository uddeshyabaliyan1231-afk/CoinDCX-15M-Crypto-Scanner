
const $ = id => document.getElementById(id);

let stopRequested = false;
let refreshTimer = null;

function format(value) {
  if (!Number.isFinite(value)) return "—";
  return Number(value.toPrecision(8)).toString();
}

async function request(url) {
  const response = await fetch(url);
  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.error || "API request failed");
  }

  return data;
}

function normalizeCandles(raw) {
  const list = Array.isArray(raw) ? raw : [];

  return list.map(c => ({
    time: Number(c.time ?? c.open_time),
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume || 0)
  }))
  .filter(c =>
    [c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite)
  )
  .sort((a, b) => a.time - b.time)
  .filter((c, i, a) => i === 0 || c.time !== a[i - 1].time);
}

function EMA(values, period) {
  const k = 2 / (period + 1);
  const output = [values[0]];

  for (let i = 1; i < values.length; i++) {
    output.push(values[i] * k + output[i - 1] * (1 - k));
  }

  return output;
}

function RSI(values, period = 14) {
  const result = Array(values.length).fill(50);
  let gain = 0;
  let loss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    gain += Math.max(diff, 0);
    loss += Math.max(-diff, 0);
  }

  gain /= period;
  loss /= period;

  result[period] = loss === 0
    ? 100
    : 100 - 100 / (1 + gain / loss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];

    gain = (gain * (period - 1) + Math.max(diff, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-diff, 0)) / period;

    result[i] = loss === 0
      ? 100
      : 100 - 100 / (1 + gain / loss);
  }

  return result;
}

function ATR(candles, period = 14) {
  const tr = candles.map((c, i) => {
    const previous = i ? candles[i - 1].close : c.open;

    return Math.max(
      c.high - c.low,
      Math.abs(c.high - previous),
      Math.abs(c.low - previous)
    );
  });

  const result = [];

  for (let i = 0; i < tr.length; i++) {
    if (i < period) {
      result.push(
        tr.slice(0, i + 1).reduce((a, b) => a + b, 0) / (i + 1)
      );
    } else {
      result.push(
        (result[i - 1] * (period - 1) + tr[i]) / period
      );
    }
  }

  return result;
}

function average(values, end, period) {
  const start = end - period + 1;

  if (start < 0) return 0;

  return values.slice(start, end + 1)
    .reduce((a, b) => a + b, 0) / period;
}

function highest(candles, start, end, key) {
  return Math.max(...candles.slice(start, end + 1).map(c => c[key]));
}

function lowest(candles, start, end, key) {
  return Math.min(...candles.slice(start, end + 1).map(c => c[key]));
}

function analyse(candles) {
  if (candles.length < 220) return null;

  // Only completed candles are used.
  const data = candles.slice(0, -1);
  const n = data.length;
  const i = n - 1;

  const close = data.map(c => c.close);
  const volumes = data.map(c => c.volume);

  const ema20 = EMA(close, 20);
  const ema50 = EMA(close, 50);
  const ema200 = EMA(close, 200);

  const rsi = RSI(close);
  const atr = ATR(data);

  const current = data[i];
  const previous = data[i - 1];

  const avgVol = average(volumes, i, 20);
  const volumeRatio = avgVol > 0
    ? volumes[i] / avgVol
    : 0;

  const recentHigh = highest(data, i - 20, i - 1, "high");
  const recentLow = lowest(data, i - 20, i - 1, "low");

  const liquiditySweepLow =
    current.low < recentLow && current.close > recentLow;

  const liquiditySweepHigh =
    current.high > recentHigh && current.close < recentHigh;

  const macdFast = EMA(close, 12);
  const macdSlow = EMA(close, 26);

  const macdLine = close.map((_, j) =>
    macdFast[j] - macdSlow[j]
  );

  const signalLine = EMA(macdLine, 9);
  const macd = macdLine[i] - signalLine[i];

  const uptrend =
    close[i] > ema200[i] &&
    ema20[i] > ema50[i] &&
    ema50[i] > ema200[i] &&
    ema20[i] > ema20[i - 4] &&
    ema50[i] > ema50[i - 4];

  const downtrend =
    close[i] < ema200[i] &&
    ema20[i] < ema50[i] &&
    ema50[i] < ema200[i] &&
    ema20[i] < ema20[i - 4] &&
    ema50[i] < ema50[i - 4];

  const hh = current.high > highest(data, i - 5, i - 1, "high");
  const hl = current.low > lowest(data, i - 5, i - 1, "low");

  const ll = current.low < lowest(data, i - 5, i - 1, "low");
  const lh = current.high < highest(data, i - 5, i - 1, "high");

  let buy = 0;
  let sell = 0;

  const buyReasons = [];
  const sellReasons = [];

  if (uptrend) {
    buy += 22;
    buyReasons.push("EMA trend bullish");
  }

  if (downtrend) {
    sell += 22;
    sellReasons.push("EMA trend bearish");
  }

  if (rsi[i] >= 50 && rsi[i] <= 68) {
    buy += 12;
    buyReasons.push("RSI bullish");
  }

  if (rsi[i] <= 50 && rsi[i] >= 32) {
    sell += 12;
    sellReasons.push("RSI bearish");
  }

  if (macd > 0) {
    buy += 10;
    buyReasons.push("MACD positive");
  }

  if (macd < 0) {
    sell += 10;
    sellReasons.push("MACD negative");
  }

  if (volumeRatio >= 1.2 && current.close > current.open) {
    buy += 12;
    buyReasons.push("Volume confirmation");
  }

  if (volumeRatio >= 1.2 && current.close < current.open) {
    sell += 12;
    sellReasons.push("Selling volume confirmation");
  }

  if (liquiditySweepLow) {
    buy += 18;
    buyReasons.push("Liquidity sweep and reclaim");
  }

  if (liquiditySweepHigh) {
    sell += 18;
    sellReasons.push("Liquidity sweep and rejection");
  }

  if (hh && hl) {
    buy += 10;
    buyReasons.push("HH / HL structure");
  }

  if (ll && lh) {
    sell += 10;
    sellReasons.push("LL / LH structure");
  }

  if (current.close > previous.high) {
    buy += 8;
    buyReasons.push("Previous high broken");
  }

  if (current.close < previous.low) {
    sell += 8;
    sellReasons.push("Previous low broken");
  }

  const side = buy >= sell ? "BUY" : "SELL";
  const score = Math.max(buy, sell);

  const entry = current.close;
  const volatility = atr[i];

  let sl, target;

  if (side === "BUY") {
    const swingLow = lowest(data, i - 5, i, "low");

    sl = Math.min(
      entry - volatility * 1.15,
      swingLow - volatility * 0.12
    );

    target = entry + (entry - sl) * 1.8;
  } else {
    const swingHigh = highest(data, i - 5, i, "high");

    sl = Math.max(
      entry + volatility * 1.15,
      swingHigh + volatility * 0.12
    );

    target = entry - (sl - entry) * 1.8;
  }

  return {
    side,
    score,
    entry,
    sl,
    target,
    rsi: rsi[i],
    atr: volatility,
    volumeRatio,
    reasons: side === "BUY" ? buyReasons : sellReasons,
    trend: uptrend ? "UPTREND" :
      downtrend ? "DOWNTREND" : "MIXED",
    candles: data
  };
}

// Simple historical simulation with the same technical scoring.
// Uses future candles only to determine simulated outcomes.
function backtest(candles) {
  let wins = 0;
  let losses = 0;
  let trades = 0;

  for (let k = 220; k < candles.length - 13; k += 2) {
    const history = candles.slice(0, k + 1);
    const signal = analyse([...history, history[history.length - 1]]);

    if (!signal || signal.score < 45) continue;

    let outcome = 0;

    for (let j = k + 1; j < Math.min(candles.length, k + 13); j++) {
      const c = candles[j];

      if (signal.side === "BUY") {
        if (c.low <= signal.sl) {
          outcome = -1;
          break;
        }
        if (c.high >= signal.target) {
          outcome = 1;
          break;
        }
      } else {
        if (c.high >= signal.sl) {
          outcome = -1;
          break;
        }
        if (c.low <= signal.target) {
          outcome = 1;
          break;
        }
      }
    }

    if (outcome !== 0) {
      trades++;

      if (outcome === 1) wins++;
      else losses++;
    }
  }

  return {
    trades,
    wins,
    winRate: trades ? (wins / trades) * 100 : null
  };
}

async function scanOne(pair) {
  const response = await request(
    `/api/candles/${encodeURIComponent(pair)}`
  );

  const candles = normalizeCandles(response.candles);

  if (candles.length < 220) return null;

  const signal = analyse(candles);
  if (!signal) return null;

  return {
    pair,
    ...signal,
    backtest: backtest(candles)
  };
}

async function runPool(items, limit, callback) {
  let index = 0;
  let completed = 0;
  const results = [];

  async function worker() {
    while (index < items.length && !stopRequested) {
      const item = items[index++];

      try {
        const result = await callback(item);
        if (result) results.push(result);
      } catch (error) {
        console.warn("Skipped:", item, error.message);
      }

      completed++;

      $("done").textContent = completed;

      $("progressBar").style.width =
        `${completed / items.length * 100}%`;

      $("status").textContent =
        `Scanning ${completed}/${items.length} · ${results.length} valid candidates`;
    }
  }

  await Promise.all(
    Array.from({ length: limit }, () => worker())
  );

  return results;
}

function renderResults(results) {
  results.sort((a, b) => b.score - a.score);

  const best = results[0];

  $("coin").textContent = best.pair;
  $("side").textContent = best.side;
  $("side").className = best.side === "BUY" ? "buy" : "sell";

  $("reason").textContent =
    best.reasons.join(" · ") || "Best available candidate";

  $("score").textContent = best.score + "/100";

  $("entry").textContent = format(best.entry);
  $("sl").textContent = format(best.sl);
  $("target").textContent = format(best.target);

  $("rsi").textContent = best.rsi.toFixed(2);
  $("atr").textContent = format(best.atr);
  $("volume").textContent = best.volumeRatio.toFixed(2) + "x";

  $("backtest").textContent =
    best.backtest.winRate === null
      ? "Insufficient trades"
      : `${best.backtest.winRate.toFixed(1)}% (${best.backtest.trades})`;

  $("bestScore").textContent = best.score + "/100";

  $("quality").textContent =
    best.score >= 70
      ? "Strongest available technical confluence. Still verify the live price and risk."
      : "Weak setup. This is only the highest-scoring available candidate, not a high-confidence trade.";

  $("results").innerHTML = results.slice(0, 50).map(r => `
    <tr>
      <td><b>${r.pair}</b></td>
      <td class="${r.side.toLowerCase()}">${r.side}</td>
      <td>${r.score}/100</td>
      <td>${format(r.entry)}</td>
      <td>${format(r.sl)}</td>
      <td>${format(r.target)}</td>
      <td>${r.rsi.toFixed(1)}</td>
      <td>${r.backtest.winRate === null
        ? "—"
        : r.backtest.winRate.toFixed(1) + "% (" + r.backtest.trades + ")"
      }</td>
    </tr>
  `).join("");
}

async function startScan() {
  stopRequested = false;

  $("scanBtn").disabled = true;
  $("stopBtn").disabled = false;

  $("done").textContent = "0";
  $("progressBar").style.width = "0%";

  try {
    $("status").textContent = "Loading CoinDCX futures instruments...";

    const response = await request("/api/instruments");
    const instruments = response.instruments;

    $("total").textContent = instruments.length;

    if (!instruments.length) {
      throw new Error("No active futures instruments returned.");
    }

    $("status").textContent =
      `Found ${instruments.length} instruments. Scanning 15m candles...`;

    const results = await runPool(instruments, 4, scanOne);

    if (!results.length) {
      $("status").textContent =
        "No valid candle data received. Check API response and retry.";
      return;
    }

    renderResults(results);

    $("lastScan").textContent =
      new Date().toLocaleTimeString();

    $("status").textContent =
      `Completed. ${results.length} valid candidates from ${instruments.length} instruments.`;

  } catch (error) {
    $("status").textContent = "ERROR: " + error.message;
  } finally {
    $("scanBtn").disabled = false;
    $("stopBtn").disabled = true;
  }
}

$("scanBtn").addEventListener("click", startScan);

$("stopBtn").addEventListener("click", () => {
  stopRequested = true;
  $("status").textContent = "Stopping after current requests...";
});

$("refresh").addEventListener("change", () => {
  if (refreshTimer) clearInterval(refreshTimer);

  const minutes = Number($("refresh").value);

  if (minutes > 0) {
    refreshTimer = setInterval(() => {
      if (!$("scanBtn").disabled) startScan();
    }, minutes * 60 * 1000);
  }
});
