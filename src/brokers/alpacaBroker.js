// =============================================
// alpacaBroker.js - Alpaca API Integration
//
// Alpaca एक US-based broker है जो commission-free
// trading provide करता है। Paper Trading (fake money)
// से शुरू करें, असली पैसे बाद में लगाएं!
//
// API Docs: https://docs.alpaca.markets/
// =============================================

const Alpaca = require('@alpacahq/alpaca-trade-api');
const { config } = require('../config');
const logger = require('../utils/logger');

class AlpacaBroker {
  constructor() {
    // ---- Alpaca client initialize करना ----
    this.client = new Alpaca({
      keyId: config.alpaca.keyId,
      secretKey: config.alpaca.secretKey,
      paper: config.alpaca.paper, // true = paper trading (safe practice)
    });

    // Active positions track करने के लिए Map
    this.activePositions = new Map(); // { symbol: { qty, entryPrice, side } }
    this.tradesToday = 0;             // आज के trades count

    logger.info(`✅ Alpaca Broker initialized [${config.alpaca.paper ? 'PAPER' : '🔴 LIVE'}]`);
  }

  /**
   * Account की current balance और status check करना
   */
  async getAccount() {
    try {
      const account = await this.client.getAccount();
      logger.info(`💰 Account Balance: $${parseFloat(account.portfolio_value).toFixed(2)} | Buying Power: $${parseFloat(account.buying_power).toFixed(2)}`);
      return account;
    } catch (err) {
      logger.error('Account fetch failed:', err.message);
      throw err;
    }
  }

  /**
   * Historical candle data fetch करना (Bollinger Bands calculation के लिए)
   * @param {string} symbol   - Stock symbol (e.g., 'AAPL')
   * @param {number} minutes  - Candle size in minutes (1, 5, 15)
   * @param {number} limit    - कितनी candles चाहिए (BB period से ज्यादा होनी चाहिए)
   * @returns {number[]} closing prices की array
   */
  async getCandles(symbol, minutes = 1, limit = 50) {
    try {
      // आज की date और कुछ घंटे पहले की time
      const now = new Date();
      const start = new Date(now.getTime() - (limit + 10) * minutes * 60 * 1000);

      const timeframe = `${minutes}Min`; // '1Min', '5Min', '15Min'

      // Alpaca से bars (candles) fetch करना
      const barsIterator = this.client.getBarsV2(symbol, {
        start: start.toISOString(),
        end: now.toISOString(),
        timeframe,
        limit,
        feed: 'iex', // IEX free data feed (या 'sip' paid)
      });

      const closes = [];
      for await (const bar of barsIterator) {
        closes.push(bar.ClosePrice); // सिर्फ closing price चाहिए
      }

      logger.info(`📊 ${symbol}: ${closes.length} candles fetch हुई [${timeframe}]`);
      return closes;
    } catch (err) {
      logger.error(`Candle fetch failed for ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /**
   * Current market price fetch करना
   * @param {string} symbol
   * @returns {number} latest price
   */
  async getCurrentPrice(symbol) {
    try {
      const trade = await this.client.getLatestTrade(symbol);
      return trade.Price;
    } catch (err) {
      logger.error(`Price fetch failed for ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /**
   * BUY Order place करना
   * @param {string} symbol   - Stock symbol
   * @param {number} price    - Current price (qty calculate करने के लिए)
   * @param {string} strength - Signal strength ('STRONG' | 'MODERATE')
   */
  async placeBuyOrder(symbol, price, strength) {
    try {
      // Max trade limit check करना
      if (this.tradesToday >= config.risk.maxTradesPerDay) {
        logger.warn(`⚠️ आज का max trade limit (${config.risk.maxTradesPerDay}) पहुँच गया। कोई नया trade नहीं।`);
        return null;
      }

      // Already position है? तो दूसरा buy नहीं करेंगे
      if (this.activePositions.has(symbol)) {
        logger.info(`ℹ️ ${symbol} में already position है। Duplicate buy skip।`);
        return null;
      }

      // ---- Quantity Calculate करना ----
      // STRONG signal पर पूरा budget, MODERATE पर आधा
      const budget = strength === 'STRONG'
        ? config.risk.maxPositionSize
        : config.risk.maxPositionSize * 0.5;
      const qty = Math.max(1, Math.floor(budget / price));

      logger.info(`🟢 BUY Order: ${symbol} | Qty: ${qty} | Price: $${price} | Strength: ${strength}`);

      // ---- Alpaca Order Submit ----
      const order = await this.client.createOrder({
        symbol,
        qty,
        side: 'buy',
        type: 'market',         // Market order = तुरंत execute
        time_in_force: 'day',   // Day order = market close पर expire
      });

      // Position track करना
      this.activePositions.set(symbol, { qty, entryPrice: price, side: 'long', orderId: order.id });
      this.tradesToday++;

      logger.info(`✅ BUY Placed! Order ID: ${order.id} | ${symbol} x${qty}`);
      return order;
    } catch (err) {
      logger.error(`BUY order failed for ${symbol}: ${err.message}`);
      return null;
    }
  }

  /**
   * SELL Order place करना (position close करना)
   * @param {string} symbol   - Stock symbol
   * @param {number} price    - Current price
   */
  async placeSellOrder(symbol, price) {
    try {
      const position = this.activePositions.get(symbol);

      // कोई position नहीं है sell करने के लिए?
      if (!position) {
        logger.info(`ℹ️ ${symbol} में कोई open position नहीं। Sell skip।`);
        return null;
      }

      // Profit/Loss calculate करना
      const pnl = (price - position.entryPrice) * position.qty;
      const pnlPct = ((price - position.entryPrice) / position.entryPrice) * 100;

      logger.info(`🔴 SELL Order: ${symbol} | Qty: ${position.qty} | Entry: $${position.entryPrice} | Current: $${price} | P&L: $${pnl.toFixed(2)} (${pnlPct.toFixed(2)}%)`);

      // ---- Alpaca Order Submit ----
      const order = await this.client.createOrder({
        symbol,
        qty: position.qty,
        side: 'sell',
        type: 'market',
        time_in_force: 'day',
      });

      // Position हटाना
      this.activePositions.delete(symbol);
      this.tradesToday++;

      logger.info(`✅ SELL Placed! Order ID: ${order.id} | ${symbol} x${position.qty}`);
      return order;
    } catch (err) {
      logger.error(`SELL order failed for ${symbol}: ${err.message}`);
      return null;
    }
  }

  /**
   * Stop Loss / Target check करना
   * यह automatically position close करता है अगर:
   *   - Price entry से X% नीचे आए (Stop Loss)
   *   - Price entry से Y% ऊपर जाए (Target)
   * @param {string} symbol
   * @param {number} currentPrice
   */
  async checkStopLossAndTarget(symbol, currentPrice) {
    const position = this.activePositions.get(symbol);
    if (!position) return;

    const { entryPrice } = position;
    const changePct = ((currentPrice - entryPrice) / entryPrice) * 100;

    // ---- Stop Loss Hit? ----
    if (changePct <= -config.risk.stopLossPercent) {
      logger.warn(`🛑 STOP LOSS HIT! ${symbol} | Entry: ${entryPrice} | Now: ${currentPrice} | Loss: ${changePct.toFixed(2)}%`);
      await this.placeSellOrder(symbol, currentPrice);
    }

    // ---- Target Hit? ----
    else if (changePct >= config.risk.targetPercent) {
      logger.info(`🎯 TARGET HIT! ${symbol} | Entry: ${entryPrice} | Now: ${currentPrice} | Profit: +${changePct.toFixed(2)}%`);
      await this.placeSellOrder(symbol, currentPrice);
    }
  }

  /**
   * Market open है या नहीं check करना (US Market: 9:30 AM - 4:00 PM ET)
   */
  async isMarketOpen() {
    try {
      const clock = await this.client.getClock();
      return clock.is_open;
    } catch (err) {
      logger.error('Market clock fetch failed:', err.message);
      return false;
    }
  }

  /**
   * Day close होने पर सभी positions square off करना
   * Intraday में overnight position नहीं रखनी चाहिए
   */
  async squareOffAll() {
    logger.info('⏰ Market Close! सभी positions square off हो रही हैं...');
    for (const [symbol] of this.activePositions) {
      const price = await this.getCurrentPrice(symbol);
      await this.placeSellOrder(symbol, price);
    }
    logger.info('✅ Square off complete!');
  }
}

module.exports = AlpacaBroker;
