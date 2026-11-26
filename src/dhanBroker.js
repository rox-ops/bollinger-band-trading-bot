// ============================================================
// dhanBroker.js — Dhan API Integration (Indian Market / NSE)
// Dhan एक Indian trading platform है
// REST API के through orders, positions, और candle data
// Documentation: https://dhanhq.co/docs/v2/
// ============================================================

const axios  = require('axios');  // HTTP requests
const config = require('./config'); // API keys
const logger = require('./logger'); // logging

// ---- Dhan HTTP Client ----
// हर request में Authorization header automatically जाता है
const dhanClient = axios.create({
  baseURL: config.dhan.baseUrl, // https://api.dhan.co
  headers: {
    'access-token': config.dhan.accessToken, // Dhan Access Token
    'Content-Type': 'application/json',      // JSON format
  },
});

/**
 * getDhanFunds — Dhan account का fund balance देखो
 * Available balance, used margin, etc.
 */
async function getDhanFunds() {
  const res = await dhanClient.get('/v2/fundlimit'); // GET /v2/fundlimit
  return res.data;
}

/**
 * getDhanPositions — सभी open positions देखो (Indian stocks)
 */
async function getDhanPositions() {
  const res = await dhanClient.get('/v2/positions'); // GET /v2/positions
  return res.data;
}

/**
 * getDhanHoldings — demat में holdings देखो (long-term stocks)
 */
async function getDhanHoldings() {
  const res = await dhanClient.get('/v2/holdings'); // GET /v2/holdings
  return res.data;
}

/**
 * getDhanHistoricalData — NSE stock की historical candle data
 * @param {string} securityId     — Dhan का security ID (e.g. '2885' for RELIANCE)
 * @param {string} exchangeSegment — 'NSE_EQ' (equity) या 'BSE_EQ'
 * @param {string} instrument     — 'EQUITY' | 'INDEX' | 'FUTIDX'
 * @param {string} interval       — '1' | '5' | '15' | '25' | '60' (minutes) या 'D' (daily)
 * @param {string} fromDate       — 'YYYY-MM-DD' format
 * @param {string} toDate         — 'YYYY-MM-DD' format
 * @returns {Array}               — candles array [{open, high, low, close, volume, timestamp}]
 */
async function getDhanHistoricalData(securityId, exchangeSegment, instrument, interval, fromDate, toDate) {
  const body = {
    securityId,      // stock का unique ID
    exchangeSegment, // NSE_EQ or BSE_EQ
    instrument,      // EQUITY
    interval,        // candle timeframe
    fromDate,        // start date
    toDate,          // end date
  };

  const res = await dhanClient.post('/v2/charts/intraday', body); // POST request
  return res.data; // {open:[], high:[], low:[], close:[], volume:[], timestamp:[]}
}

/**
 * placeDhanOrder — Dhan पर order place करो
 * @param {string} securityId       — Dhan security ID
 * @param {string} exchangeSegment  — 'NSE_EQ'
 * @param {string} transactionType  — 'BUY' या 'SELL'
 * @param {number} quantity         — shares की संख्या
 * @param {string} orderType        — 'MARKET' | 'LIMIT' | 'SL' | 'SL-M'
 * @param {number} [price]          — LIMIT order के लिए price (optional)
 * @param {number} [triggerPrice]   — SL order के लिए trigger price (optional)
 */
async function placeDhanOrder(securityId, exchangeSegment, transactionType, quantity, orderType = 'MARKET', price = 0, triggerPrice = 0) {
  const body = {
    dhanClientId:    config.dhan.clientId,  // Client ID (required by Dhan)
    transactionType, // BUY या SELL
    exchangeSegment, // NSE_EQ
    productType:     'INTRADAY',            // INTRADAY (day trading)
    orderType,       // MARKET या LIMIT
    validity:        'DAY',                 // DAY order = session end पर expire
    securityId,      // stock ID
    quantity,        // shares
    price,           // 0 for market orders
    triggerPrice,    // 0 unless SL order
    disclosedQuantity: 0, // disclosed quantity (0 = full qty disclosed)
    afterMarketOrder:  false, // normal market hours का order
    amoTime:         'OPEN', // AMO time (irrelevant जब afterMarketOrder=false)
    boProfitValue:   0,  // bracket order profit (not used here)
    boStopLossValue: 0,  // bracket order stop loss (not used here)
  };

  logger.debug('Dhan Order Body:', JSON.stringify(body));

  const res = await dhanClient.post('/v2/orders', body); // POST /v2/orders
  logger.trade(`Dhan ${transactionType} ${quantity} shares (secId: ${securityId})`);
  return res.data;
}

/**
 * placeDhanSLOrder — Stop Loss के साथ Dhan order
 * @param {string} securityId
 * @param {string} exchangeSegment
 * @param {string} transactionType  — 'BUY' या 'SELL'
 * @param {number} quantity
 * @param {number} triggerPrice     — SL trigger price
 * @param {number} limitPrice       — SL limit price (trigger से थोड़ा नीचे)
 */
async function placeDhanSLOrder(securityId, exchangeSegment, transactionType, quantity, triggerPrice, limitPrice) {
  return placeDhanOrder(
    securityId, exchangeSegment, transactionType,
    quantity, 'SL',         // SL order type
    limitPrice, triggerPrice // limit और trigger price
  );
}

/**
 * getDhanOrderStatus — placed order का status check करो
 * @param {string} orderId — Dhan order ID
 */
async function getDhanOrderStatus(orderId) {
  const res = await dhanClient.get(`/v2/orders/${orderId}`); // GET /v2/orders/:id
  return res.data;
}

/**
 * cancelDhanOrder — pending order cancel करो
 * @param {string} orderId
 */
async function cancelDhanOrder(orderId) {
  const res = await dhanClient.delete(`/v2/orders/${orderId}`); // DELETE /v2/orders/:id
  logger.warn(`Dhan order cancelled: ${orderId}`);
  return res.data;
}

/**
 * isIndianMarketOpen — क्या NSE/BSE market अभी open है?
 * Indian market timing: 9:15 AM – 3:30 PM IST (Mon-Fri)
 * @returns {boolean}
 */
function isIndianMarketOpen() {
  // IST timezone में current time निकालो
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000; // IST = UTC + 5:30
  const ist = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60000);

  const day     = ist.getDay();     // 0=Sunday, 6=Saturday
  const hours   = ist.getHours();   // 0-23
  const minutes = ist.getMinutes(); // 0-59

  // Weekend पर market बंद रहती है
  if (day === 0 || day === 6) return false;

  // Market open time: 9:15 AM IST
  const marketOpen  = hours > 9  || (hours === 9  && minutes >= 15);
  // Market close time: 3:30 PM IST
  const marketClose = hours < 15 || (hours === 15 && minutes <= 30);

  return marketOpen && marketClose; // दोनों conditions true होनी चाहिए
}

// सभी functions export करो
module.exports = {
  getDhanFunds, getDhanPositions, getDhanHoldings,
  getDhanHistoricalData, placeDhanOrder, placeDhanSLOrder,
  getDhanOrderStatus, cancelDhanOrder, isIndianMarketOpen,
};
