// ============================================================
// alpacaBroker.js — Alpaca API Integration (US Market)
// REST API के through orders place करना, positions देखना,
// और historical candle data fetch करना
// ============================================================

const axios  = require('axios');  // HTTP requests के लिए
const config = require('./config'); // API keys और settings
const logger = require('./logger'); // logging utility

// ---- Alpaca REST client (Trading) ----
// हर request के साथ API keys headers में भेजे जाते हैं
const alpacaClient = axios.create({
  baseURL: config.alpaca.baseUrl,         // paper या live URL
  headers: {
    'APCA-API-KEY-ID':     config.alpaca.apiKey,    // API Key header
    'APCA-API-SECRET-KEY': config.alpaca.secretKey, // Secret Key header
    'Content-Type':        'application/json',       // JSON format
  },
});

// ---- Alpaca Data client (Market Data) ----
// Market data के लिए अलग base URL use होता है
const alpacaDataClient = axios.create({
  baseURL: config.alpaca.dataUrl,
  headers: {
    'APCA-API-KEY-ID':     config.alpaca.apiKey,
    'APCA-API-SECRET-KEY': config.alpaca.secretKey,
  },
});

/**
 * getAccount — Alpaca account info fetch करो
 * Portfolio value, buying power, cash balance दिखाता है
 */
async function getAccount() {
  const res = await alpacaClient.get('/v2/account'); // GET /v2/account endpoint
  return res.data; // account object return करो
}

/**
 * getBars — Historical OHLCV candle data fetch करो
 * @param {string} symbol   — stock ticker (e.g. 'AAPL')
 * @param {string} timeframe — candle size (e.g. '5Min', '1Hour')
 * @param {number} limit    — कितनी candles चाहिए (max 200)
 * @returns {Array}         — candles की array [{t, o, h, l, c, v}]
 */
async function getBars(symbol, timeframe = '5Min', limit = 100) {
  const res = await alpacaDataClient.get(`/v2/stocks/${symbol}/bars`, {
    params: {
      timeframe,  // candle timeframe
      limit,      // candles की संख्या
      feed: 'iex', // IEX data feed (free tier के लिए)
    },
  });
  return res.data.bars || []; // candles array return करो
}

/**
 * getPositions — सभी open positions देखो
 * Bot को पता चलता है कि कौन से stocks पहले से hold हैं
 */
async function getPositions() {
  const res = await alpacaClient.get('/v2/positions'); // GET /v2/positions
  return res.data; // positions array return करो
}

/**
 * getPosition — किसी specific stock की position देखो
 * @param {string} symbol — stock ticker
 * @returns {Object|null} — position object या null अगर नहीं है
 */
async function getPosition(symbol) {
  try {
    const res = await alpacaClient.get(`/v2/positions/${symbol}`);
    return res.data;
  } catch (err) {
    if (err.response?.status === 404) return null; // position नहीं है → null
    throw err; // दूसरी error को ऊपर भेजो
  }
}

/**
 * placeOrder — Alpaca पर order place करो
 * @param {string} symbol   — stock ticker
 * @param {number} qty      — shares की संख्या
 * @param {string} side     — 'buy' या 'sell'
 * @param {Object} extras   — optional: stop loss, take profit
 * @returns {Object}        — placed order का detail
 */
async function placeOrder(symbol, qty, side, extras = {}) {
  // Order का basic body बनाओ
  const body = {
    symbol,         // कौन सा stock
    qty,            // कितने shares
    side,           // buy या sell
    type: 'market', // market order = current price पर execute
    time_in_force: 'day', // day order = आज expire हो जाएगा
    ...extras,      // stop loss, take profit etc. merge करो
  };

  logger.debug('Alpaca Order Body:', JSON.stringify(body)); // order details log करो

  const res = await alpacaClient.post('/v2/orders', body); // POST /v2/orders
  logger.trade(`Alpaca ${side.toUpperCase()} ${qty} ${symbol} @ market`);
  return res.data; // order response return करो
}

/**
 * placeBracketOrder — Stop Loss + Take Profit के साथ order
 * यह एक advanced order type है जो automatically exit करता है
 * @param {string} symbol       — stock ticker
 * @param {number} qty          — shares
 * @param {number} entryPrice   — expected entry price
 * @param {number} stopLossPct  — stop loss % (e.g. 0.015)
 * @param {number} takeProfitPct — take profit % (e.g. 0.03)
 */
async function placeBracketOrder(symbol, qty, entryPrice, stopLossPct, takeProfitPct) {
  const stopPrice   = +(entryPrice * (1 - stopLossPct)).toFixed(2);  // stop loss price
  const targetPrice = +(entryPrice * (1 + takeProfitPct)).toFixed(2); // take profit price

  const body = {
    symbol,
    qty,
    side: 'buy',
    type: 'market',
    time_in_force: 'gtc',   // good-till-cancelled (SL/TP expire न हो)
    order_class: 'bracket', // bracket order type
    take_profit: { limit_price: targetPrice }, // take profit level
    stop_loss: {
      stop_price:  stopPrice, // stop loss trigger price
      limit_price: +(stopPrice * 0.999).toFixed(2), // थोड़ा नीचे limit (slippage buffer)
    },
  };

  logger.debug(`Bracket order: Entry≈${entryPrice}, SL=${stopPrice}, TP=${targetPrice}`);

  const res = await alpacaClient.post('/v2/orders', body);
  logger.trade(`Bracket BUY ${qty} ${symbol} | SL: $${stopPrice} | TP: $${targetPrice}`);
  return res.data;
}

/**
 * closePosition — किसी stock की पूरी position बंद करो
 * @param {string} symbol — stock ticker
 */
async function closePosition(symbol) {
  const res = await alpacaClient.delete(`/v2/positions/${symbol}`); // DELETE request
  logger.trade(`Closed Alpaca position: ${symbol}`);
  return res.data;
}

/**
 * isMarketOpen — क्या US market अभी open है?
 * @returns {boolean}
 */
async function isMarketOpen() {
  const res = await alpacaClient.get('/v2/clock'); // GET /v2/clock
  return res.data.is_open; // true/false
}

// सभी functions export करो
module.exports = { getAccount, getBars, getPositions, getPosition, placeOrder, placeBracketOrder, closePosition, isMarketOpen };
