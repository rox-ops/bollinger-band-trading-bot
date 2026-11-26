// =============================================
// dhanBroker.js - Dhan API Integration (India)
//
// Dhan एक Indian discount broker है जो NSE/BSE पर
// trading की सुविधा देता है।
//
// API Docs: https://dhanhq.co/docs/v2/
// SDK: npm install dhanhq
// =============================================

const DhanHQ = require('dhanhq');
const { config } = require('../config');
const logger = require('../utils/logger');

// ---- Dhan के Exchange Segments ----
const EXCHANGE = {
  NSE_EQ: 'NSE_EQ',  // NSE पर Equity stocks
  BSE_EQ: 'BSE_EQ',  // BSE पर Equity stocks
};

// ---- Order Types ----
const ORDER_TYPE = {
  MARKET: 'MARKET',
  LIMIT: 'LIMIT',
  STOP_LOSS: 'STOP_LOSS',
};

// ---- Product Types ----
const PRODUCT = {
  INTRADAY: 'INTRADAY', // MIS (Margin Intraday Square-off) - intraday के लिए
  DELIVERY: 'CNC',      // CNC - delivery के लिए
  MARGIN: 'MARGIN',
};

// ---- NSE Symbol → Dhan Security ID Mapping ----
// Dhan में symbol name नहीं, security ID use होती है
// Real IDs: https://images.dhan.co/api-data/api-scrip-master.csv
const SECURITY_IDS = {
  RELIANCE: '500325',
  TCS: '532540',
  INFY: '500209',
  HDFCBANK: '500180',
  ICICIBANK: '532174',
  WIPRO: '507685',
  BAJFINANCE: '516034',
  SBIN: '500112',
  ITC: '500875',
  LT: '500510',
};

class DhanBroker {
  constructor() {
    // ---- Dhan client initialize करना ----
    this.client = new DhanHQ(
      config.dhan.clientId,
      config.dhan.accessToken
    );

    // Active positions और trade counter
    this.activePositions = new Map(); // { symbol: { qty, entryPrice, securityId } }
    this.tradesToday = 0;

    logger.info('✅ Dhan Broker initialized [NSE/BSE India]');
  }

  /**
   * Symbol से Dhan Security ID निकालना
   * @param {string} symbol - NSE symbol (e.g., 'RELIANCE')
   * @returns {string} security ID
   */
  getSecurityId(symbol) {
    const id = SECURITY_IDS[symbol.toUpperCase()];
    if (!id) {
      throw new Error(`❌ ${symbol} की Security ID नहीं मिली। SECURITY_IDS map में add करें।`);
    }
    return id;
  }

  /**
   * Account funds check करना
   */
  async getAccount() {
    try {
      const funds = await this.client.getFundLimit();
      const available = funds.data?.availabelBalance || 0;
      logger.info(`💰 Dhan Account - Available Balance: ₹${available}`);
      return funds.data;
    } catch (err) {
      logger.error('Dhan account fetch failed:', err.message);
      throw err;
    }
  }

  /**
   * Historical Candle Data fetch करना
   * Dhan intraday 1-minute OHLCV data provide करता है
   * @param {string} symbol   - NSE symbol (e.g., 'RELIANCE')
   * @param {number} minutes  - Candle interval (1, 5, 15, 25, 60 minutes)
   * @param {number} limit    - कितनी candles चाहिए
   * @returns {number[]} closing prices
   */
  async getCandles(symbol, minutes = 1, limit = 50) {
    try {
      const securityId = this.getSecurityId(symbol);

      // आज की date (India timezone)
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const fromDate = `${yyyy}-${mm}-${dd}`;
      const toDate = fromDate; // आज का ही data

      // ---- Dhan Intraday Data API ----
      const response = await this.client.getIntraday({
        securityId,
        exchangeSegment: EXCHANGE.NSE_EQ,
        instrument: 'EQUITY',
        interval: String(minutes), // '1', '5', '15', '25', '60'
        fromDate,
        toDate,
      });

      if (!response.data || !response.data.close) {
        logger.warn(`⚠️ ${symbol}: कोई data नहीं मिला`);
        return [];
      }

      // आखिरी 'limit' candles ही लेना
      const closes = response.data.close.slice(-limit);
      logger.info(`📊 ${symbol}: ${closes.length} candles fetch हुई [${minutes}min]`);
      return closes;
    } catch (err) {
      logger.error(`Candle fetch failed for ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /**
   * Current LTP (Last Traded Price) fetch करना
   * @param {string} symbol
   * @returns {number} current price
   */
  async getCurrentPrice(symbol) {
    try {
      const securityId = this.getSecurityId(symbol);

      const response = await this.client.getMarketQuote({
        NSE_EQ: [securityId],
      });

      // Response से LTP (Last Traded Price) निकालना
      const quote = response.data?.[securityId];
      if (!quote) throw new Error(`No quote data for ${symbol}`);

      return parseFloat(quote.last_price);
    } catch (err) {
      logger.error(`Price fetch failed for ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /**
   * BUY Order place करना (Intraday - MIS)
   * @param {string} symbol   - NSE symbol
   * @param {number} price    - Current price
   * @param {string} strength - Signal strength
   */
  async placeBuyOrder(symbol, price, strength) {
    try {
      // Max trade limit check
      if (this.tradesToday >= config.risk.maxTradesPerDay) {
        logger.warn(`⚠️ आज का max trade limit (${config.risk.maxTradesPerDay}) पहुँच गया।`);
        return null;
      }

      // Already position है?
      if (this.activePositions.has(symbol)) {
        logger.info(`ℹ️ ${symbol} में already position है। Skip।`);
        return null;
      }

      const securityId = this.getSecurityId(symbol);

      // ---- Quantity Calculate करना ----
      const budget = strength === 'STRONG'
        ? config.risk.maxPositionSize
        : config.risk.maxPositionSize * 0.5;
      const qty = Math.max(1, Math.floor(budget / price));

      logger.info(`🟢 BUY Order: ${symbol} | Qty: ${qty} | Price: ₹${price} | Strength: ${strength}`);

      // ---- Dhan Order Submit (Intraday Market Order) ----
      const order = await this.client.placeOrder({
        dhanClientId: config.dhan.clientId,
        transactionType: 'BUY',
        exchangeSegment: EXCHANGE.NSE_EQ,
        productType: PRODUCT.INTRADAY,       // MIS - Intraday
        orderType: ORDER_TYPE.MARKET,         // Market price पर buy
        validity: 'DAY',                      // Day order
        tradingSymbol: symbol,
        securityId,
        quantity: qty,
        price: 0,                             // Market order में price = 0
        disclosedQuantity: 0,
        afterMarketOrder: false,
      });

      // Position track करना
      this.activePositions.set(symbol, {
        qty,
        entryPrice: price,
        side: 'BUY',
        securityId,
        orderId: order.data?.orderId,
      });
      this.tradesToday++;

      logger.info(`✅ BUY Placed! Order ID: ${order.data?.orderId} | ${symbol} x${qty}`);
      return order;
    } catch (err) {
      logger.error(`BUY order failed for ${symbol}: ${err.message}`);
      return null;
    }
  }

  /**
   * SELL Order place करना (position square off)
   * @param {string} symbol
   * @param {number} price
   */
  async placeSellOrder(symbol, price) {
    try {
      const position = this.activePositions.get(symbol);
      if (!position) {
        logger.info(`ℹ️ ${symbol} में कोई open position नहीं। Sell skip।`);
        return null;
      }

      // P&L calculate करना
      const pnl = (price - position.entryPrice) * position.qty;
      const pnlPct = ((price - position.entryPrice) / position.entryPrice) * 100;

      logger.info(`🔴 SELL Order: ${symbol} | Qty: ${position.qty} | Entry: ₹${position.entryPrice} | Now: ₹${price} | P&L: ₹${pnl.toFixed(2)} (${pnlPct.toFixed(2)}%)`);

      // ---- Dhan Sell Order ----
      const order = await this.client.placeOrder({
        dhanClientId: config.dhan.clientId,
        transactionType: 'SELL',
        exchangeSegment: EXCHANGE.NSE_EQ,
        productType: PRODUCT.INTRADAY,
        orderType: ORDER_TYPE.MARKET,
        validity: 'DAY',
        tradingSymbol: symbol,
        securityId: position.securityId,
        quantity: position.qty,
        price: 0,
        disclosedQuantity: 0,
        afterMarketOrder: false,
      });

      this.activePositions.delete(symbol);
      this.tradesToday++;

      logger.info(`✅ SELL Placed! Order ID: ${order.data?.orderId}`);
      return order;
    } catch (err) {
      logger.error(`SELL order failed for ${symbol}: ${err.message}`);
      return null;
    }
  }

  /**
   * Stop Loss और Target automatically check करना
   */
  async checkStopLossAndTarget(symbol, currentPrice) {
    const position = this.activePositions.get(symbol);
    if (!position) return;

    const { entryPrice } = position;
    const changePct = ((currentPrice - entryPrice) / entryPrice) * 100;

    if (changePct <= -config.risk.stopLossPercent) {
      logger.warn(`🛑 STOP LOSS! ${symbol} | Loss: ${changePct.toFixed(2)}%`);
      await this.placeSellOrder(symbol, currentPrice);
    } else if (changePct >= config.risk.targetPercent) {
      logger.info(`🎯 TARGET HIT! ${symbol} | Profit: +${changePct.toFixed(2)}%`);
      await this.placeSellOrder(symbol, currentPrice);
    }
  }

  /**
   * Market open है? (NSE: 9:15 AM - 3:30 PM IST)
   * India timezone: UTC+5:30
   */
  isMarketOpen() {
    const now = new Date();
    // IST में convert करना (UTC + 5:30)
    const IST = new Date(now.getTime() + (5.5 * 60 * 60 * 1000));
    const hours = IST.getUTCHours();
    const minutes = IST.getUTCMinutes();
    const totalMinutes = hours * 60 + minutes;

    const marketOpen = 9 * 60 + 15;   // 9:15 AM IST
    const marketClose = 15 * 60 + 30; // 3:30 PM IST

    // Square off time (3:15 PM) - 15 minutes before close
    const squareOffTime = 15 * 60 + 15;

    // Weekend check (Saturday=6, Sunday=0)
    const day = IST.getUTCDay();
    if (day === 0 || day === 6) return false;

    return totalMinutes >= marketOpen && totalMinutes < squareOffTime;
  }

  /**
   * Day end पर सभी positions square off करना
   * NSE Intraday (MIS) orders 3:20 PM पर auto square off होते हैं,
   * लेकिन हम manually 3:15 PM पर करेंगे
   */
  async squareOffAll() {
    logger.info('⏰ Square Off Time! सभी positions बंद हो रही हैं...');
    for (const [symbol] of this.activePositions) {
      const price = await this.getCurrentPrice(symbol);
      await this.placeSellOrder(symbol, price);
    }
    logger.info('✅ All positions closed!');
  }
}

module.exports = DhanBroker;
