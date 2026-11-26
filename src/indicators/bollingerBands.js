// =============================================
// bollingerBands.js - Bollinger Bands Indicator
//
// Bollinger Bands क्या होते हैं?
// --------------------------------
// 3 lines होती हैं:
//   1. Middle Band = 20-period Simple Moving Average (SMA)
//   2. Upper Band  = SMA + (2 × Standard Deviation)
//   3. Lower Band  = SMA - (2 × Standard Deviation)
//
// Trading Signal:
//   BUY  → जब price Lower Band को छूए या नीचे जाए (oversold)
//   SELL → जब price Upper Band को छूए या ऊपर जाए (overbought)
//   HOLD → जब price Middle Band के आसपास हो
// =============================================

/**
 * Simple Moving Average (SMA) calculate करता है
 * @param {number[]} prices - closing prices की array
 * @param {number} period   - कितनी candles का average लेना है
 * @returns {number} SMA value
 */
function calculateSMA(prices, period) {
  if (prices.length < period) return null;

  // आखिरी 'period' candles का sum निकालो
  const slice = prices.slice(-period);
  const sum = slice.reduce((acc, price) => acc + price, 0);
  return sum / period;
}

/**
 * Standard Deviation calculate करता है
 * यह बताता है कि prices SMA से कितना ऊपर-नीचे जाती हैं
 * @param {number[]} prices - closing prices
 * @param {number} period   - period
 * @param {number} sma      - पहले से calculate किया हुआ SMA
 * @returns {number} Standard Deviation
 */
function calculateStdDev(prices, period, sma) {
  if (prices.length < period) return null;

  const slice = prices.slice(-period);

  // हर price और SMA का अंतर, फिर उसका square
  const squaredDiffs = slice.map(price => Math.pow(price - sma, 2));

  // सभी squares का average (variance)
  const variance = squaredDiffs.reduce((acc, val) => acc + val, 0) / period;

  // Square root of variance = Standard Deviation
  return Math.sqrt(variance);
}

/**
 * Bollinger Bands calculate करता है
 * @param {number[]} prices     - closing prices की array (कम से कम 'period' values होनी चाहिए)
 * @param {number}   period     - SMA period (default: 20)
 * @param {number}   multiplier - Standard Deviation multiplier (default: 2)
 * @returns {{ upper, middle, lower, bandwidth, percentB } | null}
 */
function calculateBollingerBands(prices, period = 20, multiplier = 2) {
  // Enough data नहीं है?
  if (!prices || prices.length < period) {
    return null;
  }

  // Step 1: Middle Band = SMA निकालो
  const middle = calculateSMA(prices, period);
  if (middle === null) return null;

  // Step 2: Standard Deviation निकालो
  const stdDev = calculateStdDev(prices, period, middle);
  if (stdDev === null) return null;

  // Step 3: Upper और Lower Band बनाओ
  const upper = middle + multiplier * stdDev;
  const lower = middle - multiplier * stdDev;

  // Bandwidth: Bands कितनी चौड़ी हैं (volatility indicator)
  const bandwidth = ((upper - lower) / middle) * 100;

  // %B: Current price bands में कहाँ है? (0 = lower, 1 = upper, 0.5 = middle)
  const currentPrice = prices[prices.length - 1];
  const percentB = (upper - lower) !== 0
    ? (currentPrice - lower) / (upper - lower)
    : 0.5;

  return {
    upper: parseFloat(upper.toFixed(4)),
    middle: parseFloat(middle.toFixed(4)),
    lower: parseFloat(lower.toFixed(4)),
    bandwidth: parseFloat(bandwidth.toFixed(4)),
    percentB: parseFloat(percentB.toFixed(4)),
    stdDev: parseFloat(stdDev.toFixed(4)),
    currentPrice,
  };
}

/**
 * Trading Signal generate करता है Bollinger Bands के आधार पर
 *
 * @param {object} bb         - calculateBollingerBands() का output
 * @param {object} [prev]     - पिछली candle का BB (crossover check के लिए)
 * @returns {{ signal, reason, strength }}
 *   signal:   'BUY' | 'SELL' | 'HOLD'
 *   reason:   human-readable explanation
 *   strength: 'STRONG' | 'MODERATE' | 'WEAK'
 */
function getSignal(bb, prev = null) {
  if (!bb) return { signal: 'HOLD', reason: 'Data insufficient', strength: 'WEAK' };

  const { upper, middle, lower, percentB, currentPrice, bandwidth } = bb;

  // ---- Low Volatility Check ----
  // Bandwidth बहुत कम है तो signal reliable नहीं होता (Squeeze)
  if (bandwidth < 1.0) {
    return {
      signal: 'HOLD',
      reason: `Band Squeeze (bandwidth: ${bandwidth}%) - Wait करें`,
      strength: 'WEAK',
    };
  }

  // ---- STRONG BUY: Price Lower Band से नीचे गई ----
  if (currentPrice < lower) {
    return {
      signal: 'BUY',
      reason: `Price (${currentPrice}) Lower Band (${lower}) से नीचे - Oversold!`,
      strength: 'STRONG',
    };
  }

  // ---- STRONG SELL: Price Upper Band से ऊपर गई ----
  if (currentPrice > upper) {
    return {
      signal: 'SELL',
      reason: `Price (${currentPrice}) Upper Band (${upper}) से ऊपर - Overbought!`,
      strength: 'STRONG',
    };
  }

  // ---- MODERATE BUY: %B 20% से नीचे (Lower Band के करीब) ----
  if (percentB < 0.2) {
    return {
      signal: 'BUY',
      reason: `%B (${percentB}) 20% से नीचे - Lower Band के करीब`,
      strength: 'MODERATE',
    };
  }

  // ---- MODERATE SELL: %B 80% से ऊपर (Upper Band के करीब) ----
  if (percentB > 0.8) {
    return {
      signal: 'SELL',
      reason: `%B (${percentB}) 80% से ऊपर - Upper Band के करीब`,
      strength: 'MODERATE',
    };
  }

  // ---- Middle Band Crossover (Optional - prev data से) ----
  if (prev) {
    // Price ने Middle Band को ऊपर से नीचे cross किया = Bearish
    if (prev.currentPrice > prev.middle && currentPrice < middle) {
      return {
        signal: 'SELL',
        reason: `Middle Band Crossover (Bearish) - Price नीचे आई`,
        strength: 'MODERATE',
      };
    }
    // Price ने Middle Band को नीचे से ऊपर cross किया = Bullish
    if (prev.currentPrice < prev.middle && currentPrice > middle) {
      return {
        signal: 'BUY',
        reason: `Middle Band Crossover (Bullish) - Price ऊपर गई`,
        strength: 'MODERATE',
      };
    }
  }

  // ---- Default: कुछ खास नहीं ----
  return {
    signal: 'HOLD',
    reason: `Price (${currentPrice}) bands के बीच में (${lower} - ${upper})`,
    strength: 'WEAK',
  };
}

module.exports = { calculateBollingerBands, calculateSMA, calculateStdDev, getSignal };
