// ============================================================
// indicators.js — Technical Indicators की calculations
// SMA, EMA, और Crossover signal यहाँ define हैं
// ============================================================

/**
 * SMA — Simple Moving Average
 * सभी prices को जोड़कर period से divide करो
 * @param {number[]} prices  — closing prices की array
 * @param {number}   period  — कितने candles का average
 * @returns {number|null}    — average value, या null अगर data कम है
 */
function calculateSMA(prices, period) {
  if (prices.length < period) return null; // अगर data कम है तो null return करो

  // आखिरी `period` prices लो और उनका sum निकालो
  const slice = prices.slice(-period);
  const sum = slice.reduce((acc, val) => acc + val, 0); // सभी prices जोड़ो
  return sum / period; // average = sum ÷ period
}

/**
 * EMA — Exponential Moving Average
 * नई prices को ज्यादा weight देता है, पुरानी को कम
 * यह SMA से ज्यादा responsive होता है
 * @param {number[]} prices  — closing prices की array
 * @param {number}   period  — EMA period (जैसे 9, 21)
 * @returns {number[]}       — हर candle का EMA value
 */
function calculateEMA(prices, period) {
  if (prices.length < period) return []; // data कम है तो empty array

  const k = 2 / (period + 1); // smoothing factor (multiplier)
  const emaValues = [];

  // पहला EMA value = पहले `period` candles का simple average
  const initialSMA = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
  emaValues.push(initialSMA); // initial EMA = SMA

  // बाकी candles के लिए EMA formula: EMA = Price × k + Previous_EMA × (1 - k)
  for (let i = period; i < prices.length; i++) {
    const ema = prices[i] * k + emaValues[emaValues.length - 1] * (1 - k);
    emaValues.push(ema); // नया EMA value array में add करो
  }

  return emaValues; // पूरी EMA series return करो
}

/**
 * generateSignal — Moving Average Crossover से trading signal बनाओ
 *
 * Logic:
 *   BUY  → जब Short EMA, Long EMA को ऊपर से cross करे (Golden Cross)
 *   SELL → जब Short EMA, Long EMA को नीचे से cross करे (Death Cross)
 *   HOLD → कोई crossover नहीं हुआ
 *
 * @param {number[]} prices        — closing prices
 * @param {number}   shortPeriod   — short EMA period (e.g. 9)
 * @param {number}   longPeriod    — long EMA period  (e.g. 21)
 * @param {number}   smaPeriod     — SMA period for trend filter (e.g. 50)
 * @returns {{ signal, shortEMA, longEMA, sma50, reason }}
 */
function generateSignal(prices, shortPeriod, longPeriod, smaPeriod) {
  // Short और Long EMA दोनों calculate करो
  const shortEMA = calculateEMA(prices, shortPeriod);
  const longEMA  = calculateEMA(prices, longPeriod);

  // Trend filter के लिए SMA50 calculate करो
  const sma50 = calculateSMA(prices, smaPeriod);

  // अगर EMA values कम हैं तो signal नहीं दे सकते
  if (shortEMA.length < 2 || longEMA.length < 2) {
    return { signal: 'HOLD', reason: 'Insufficient data for crossover detection' };
  }

  // आखिरी दो EMA values लो (current और previous candle)
  const prevShort = shortEMA[shortEMA.length - 2]; // पिछली candle का short EMA
  const currShort = shortEMA[shortEMA.length - 1]; // आज का short EMA
  const prevLong  = longEMA[longEMA.length - 2];   // पिछली candle का long EMA
  const currLong  = longEMA[longEMA.length - 1];   // आज का long EMA

  // आज का latest closing price (trend filter के लिए)
  const latestPrice = prices[prices.length - 1];

  // ---- BUY Signal: Golden Cross ----
  // पहले short EMA < long EMA था, अब short EMA > long EMA हो गया
  // AND price SMA50 से ऊपर है (uptrend confirm)
  if (prevShort < prevLong && currShort > currLong) {
    // Trend filter: price SMA50 से ऊपर होनी चाहिए (bullish confirmation)
    if (sma50 && latestPrice > sma50) {
      return {
        signal: 'BUY',
        shortEMA: currShort,
        longEMA: currLong,
        sma50,
        reason: `Golden Cross: EMA${shortPeriod} crossed above EMA${longPeriod}, price above SMA${smaPeriod}`,
      };
    }
    // Trend filter fail — price SMA के नीचे है, weak signal
    return {
      signal: 'HOLD',
      shortEMA: currShort,
      longEMA: currLong,
      sma50,
      reason: `Golden Cross detected but price below SMA${smaPeriod} — trend filter rejected`,
    };
  }

  // ---- SELL Signal: Death Cross ----
  // पहले short EMA > long EMA था, अब short EMA < long EMA हो गया
  if (prevShort > prevLong && currShort < currLong) {
    return {
      signal: 'SELL',
      shortEMA: currShort,
      longEMA: currLong,
      sma50,
      reason: `Death Cross: EMA${shortPeriod} crossed below EMA${longPeriod}`,
    };
  }

  // ---- HOLD: कोई crossover नहीं ----
  return {
    signal: 'HOLD',
    shortEMA: currShort,
    longEMA: currLong,
    sma50,
    reason: 'No crossover detected',
  };
}

/**
 * calculatePositionSize — Risk के हिसाब से कितने shares खरीदें
 * Formula: Shares = (Portfolio × riskPct) ÷ (Price × stopLossPct)
 *
 * @param {number} portfolioValue  — कुल portfolio value ($)
 * @param {number} price           — stock का current price ($)
 * @param {number} riskPct         — risk percentage (e.g. 0.02 = 2%)
 * @param {number} stopLossPct     — stop loss percentage (e.g. 0.015)
 * @returns {number}               — खरीदने योग्य shares की संख्या
 */
function calculatePositionSize(portfolioValue, price, riskPct, stopLossPct) {
  const riskAmount = portfolioValue * riskPct;    // कितना पैसा risk करना है
  const riskPerShare = price * stopLossPct;       // एक share पर कितना risk
  const shares = Math.floor(riskAmount / riskPerShare); // shares की संख्या (floor = पूरा नंबर)
  return Math.max(1, shares); // कम से कम 1 share तो होना चाहिए
}

// दूसरी files के लिए export करो
module.exports = { calculateSMA, calculateEMA, generateSignal, calculatePositionSize };
