// =============================================
// bbStrategy.js - Bollinger Bands Strategy
//
// यह file strategy की main logic handle करती है:
//   1. हर symbol के लिए candle data fetch करना
//   2. Bollinger Bands calculate करना
//   3. Signal (BUY/SELL/HOLD) generate करना
//   4. Broker को order देना
//   5. Stop Loss / Target monitor करना
// =============================================

const { calculateBollingerBands, getSignal } = require('../indicators/bollingerBands');
const { config } = require('../config');
const logger = require('../utils/logger');

class BollingerBandsStrategy {
  /**
   * @param {AlpacaBroker | DhanBroker} broker - broker instance (Alpaca या Dhan)
   */
  constructor(broker) {
    this.broker = broker;

    // हर symbol का पिछला BB data store करना (crossover detection के लिए)
    this.prevBBData = new Map(); // { symbol: previousBB }

    // BB settings config से लेना
    this.period = config.bollingerBands.period;       // e.g., 20
    this.stdDev = config.bollingerBands.stdDev;       // e.g., 2.0
    this.interval = config.bollingerBands.candleInterval; // e.g., 1 minute

    logger.info(`📈 BB Strategy: Period=${this.period}, StdDev=${this.stdDev}, Interval=${this.interval}min`);
  }

  /**
   * एक symbol के लिए पूरा analysis और trading करना
   * यह function हर candle पर call होता है
   * @param {string} symbol - Stock symbol
   */
  async runForSymbol(symbol) {
    try {
      logger.info(`\n--- 🔍 Analyzing: ${symbol} ---`);

      // ---- Step 1: Candle data fetch करना ----
      // BB के लिए कम से कम 'period' candles चाहिए
      // Extra 10 लेते हैं ताकि data stable रहे
      const closes = await this.broker.getCandles(symbol, this.interval, this.period + 10);

      if (closes.length < this.period) {
        logger.warn(`⚠️ ${symbol}: Enough data नहीं (${closes.length}/${this.period} candles)`);
        return;
      }

      // ---- Step 2: Bollinger Bands Calculate करना ----
      const bb = calculateBollingerBands(closes, this.period, this.stdDev);
      if (!bb) {
        logger.warn(`⚠️ ${symbol}: BB calculate नहीं हो सका`);
        return;
      }

      // ---- Step 3: BB Values Log करना ----
      logger.info(
        `📊 ${symbol} BB | Price: ${bb.currentPrice} | ` +
        `Upper: ${bb.upper} | Middle: ${bb.middle} | Lower: ${bb.lower} | ` +
        `%B: ${bb.percentB} | BW: ${bb.bandwidth}%`
      );

      // ---- Step 4: Signal Generate करना ----
      const prevBB = this.prevBBData.get(symbol);
      const { signal, reason, strength } = getSignal(bb, prevBB);

      logger.info(`📡 Signal: ${signal} | Strength: ${strength} | Reason: ${reason}`);

      // ---- Step 5: Stop Loss / Target Check (existing position के लिए) ----
      await this.broker.checkStopLossAndTarget(symbol, bb.currentPrice);

      // ---- Step 6: Order Execute करना ----
      if (signal === 'BUY' && (strength === 'STRONG' || strength === 'MODERATE')) {
        await this.broker.placeBuyOrder(symbol, bb.currentPrice, strength);
      } else if (signal === 'SELL') {
        await this.broker.placeSellOrder(symbol, bb.currentPrice);
      } else {
        logger.info(`⏸️ ${symbol}: HOLD - कोई action नहीं`);
      }

      // ---- Step 7: पिछला BB data save करना (अगली candle के लिए) ----
      this.prevBBData.set(symbol, bb);

    } catch (err) {
      logger.error(`Strategy error for ${symbol}: ${err.message}`);
    }
  }

  /**
   * सभी configured symbols के लिए एक साथ analysis करना
   */
  async runAll() {
    const symbols = config.symbols;
    logger.info(`\n🚀 Running BB Strategy for: ${symbols.join(', ')}`);

    // सभी symbols को parallel में analyze करना (faster)
    const promises = symbols.map(symbol => this.runForSymbol(symbol));
    await Promise.allSettled(promises);

    logger.info(`✅ Analysis cycle complete!`);
  }
}

module.exports = BollingerBandsStrategy;
