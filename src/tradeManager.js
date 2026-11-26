// ============================================================
// tradeManager.js — Trading Logic & Position Management
// यह file दोनों brokers (Alpaca + Dhan) को combine करती है
// और MA signals के basis पर trades execute करती है
// ============================================================

const config   = require('./config');
const logger   = require('./logger');
const { generateSignal, calculatePositionSize } = require('./indicators');

// Alpaca broker functions import
const alpaca = require('./alpacaBroker');
// Dhan broker functions import
const dhan   = require('./dhanBroker');

// ---- In-memory state ----
// (production में Redis/DB use करना बेहतर होगा)
const openTrades = new Map(); // symbol → trade detail (active positions track करने के लिए)

// ============================================================
// ==================  ALPACA SECTION  =======================
// ============================================================

/**
 * runAlpacaStrategy — एक US stock के लिए MA strategy चलाओ
 * @param {string} symbol — stock ticker (e.g. 'AAPL')
 */
async function runAlpacaStrategy(symbol) {
  try {
    logger.info(`Analyzing Alpaca symbol: ${symbol}`);

    // ---- Step 1: Historical candle data fetch करो ----
    const bars = await alpaca.getBars(
      symbol,
      config.trading.candleInterval, // '5Min'
      100 // आखिरी 100 candles
    );

    if (!bars || bars.length < config.trading.longMAPeriod + 10) {
      logger.warn(`${symbol}: Not enough bars (${bars?.length}), skipping`);
      return; // data कम है तो skip करो
    }

    // ---- Step 2: Closing prices निकालो ----
    const closes = bars.map(b => b.c); // 'c' = closing price
    const latestPrice = closes[closes.length - 1]; // सबसे नई price

    // ---- Step 3: MA Signal generate करो ----
    const { signal, shortEMA, longEMA, sma50, reason } = generateSignal(
      closes,
      config.trading.shortMAPeriod, // EMA 9
      config.trading.longMAPeriod,  // EMA 21
      config.trading.smaPeriod      // SMA 50
    );

    // Signal का detail log करो
    logger.info(`${symbol} | Price: $${latestPrice.toFixed(2)} | EMA${config.trading.shortMAPeriod}: ${shortEMA?.toFixed(2)} | EMA${config.trading.longMAPeriod}: ${longEMA?.toFixed(2)} | SMA50: ${sma50?.toFixed(2)} | Signal: ${signal}`);
    logger.debug(`${symbol} Reason: ${reason}`);

    // ---- Step 4: Account info fetch करो ----
    const account = await alpaca.getAccount();
    const portfolioValue = parseFloat(account.portfolio_value); // total portfolio value
    const buyingPower    = parseFloat(account.buying_power);    // available cash

    // ---- Step 5: Existing position check करो ----
    const existingPosition = await alpaca.getPosition(symbol);

    // ---- Step 6: Signal के basis पर action लो ----
    if (signal === 'BUY') {
      logger.buy(`${symbol} — ${reason}`);

      // अगर पहले से position है तो दोबारा buy नहीं करेंगे
      if (existingPosition) {
        logger.skip(`${symbol}: Already holding ${existingPosition.qty} shares`);
        return;
      }

      // Open positions की limit check करो
      const positions = await alpaca.getPositions();
      if (positions.length >= config.trading.maxPositions) {
        logger.skip(`Max positions (${config.trading.maxPositions}) reached, skipping ${symbol}`);
        return;
      }

      // Position size calculate करो (risk management)
      const qty = calculatePositionSize(
        portfolioValue,
        latestPrice,
        config.trading.riskPerTrade,  // 2% risk
        config.trading.stopLossPct    // 1.5% SL
      );

      // Cost check: क्या इतना पैसा है?
      const cost = qty * latestPrice;
      if (cost > buyingPower) {
        logger.warn(`${symbol}: Insufficient buying power ($${buyingPower.toFixed(2)} < $${cost.toFixed(2)})`);
        return;
      }

      // Bracket order place करो (SL + TP के साथ)
      const order = await alpaca.placeBracketOrder(
        symbol, qty, latestPrice,
        config.trading.stopLossPct,    // 1.5% stop loss
        config.trading.takeProfitPct   // 3% take profit
      );

      // Trade details memory में save करो
      openTrades.set(`ALPACA_${symbol}`, {
        broker:     'alpaca',
        symbol,
        qty,
        entryPrice: latestPrice,
        orderId:    order.id,
        openedAt:   new Date().toISOString(),
      });

    } else if (signal === 'SELL') {
      logger.sell(`${symbol} — ${reason}`);

      // अगर position है तो close करो
      if (existingPosition) {
        await alpaca.closePosition(symbol);
        openTrades.delete(`ALPACA_${symbol}`); // memory से remove करो
        logger.trade(`Closed Alpaca position: ${symbol}`);
      } else {
        logger.skip(`${symbol}: No position to sell`);
      }

    } else {
      // HOLD — कोई action नहीं
      logger.skip(`${symbol}: HOLD — ${reason}`);
    }

  } catch (err) {
    logger.error(`Alpaca strategy error for ${symbol}:`, err.response?.data || err.message);
  }
}

// ============================================================
// ====================  DHAN SECTION  =======================
// ============================================================

/**
 * runDhanStrategy — एक Indian stock के लिए MA strategy चलाओ
 * @param {{ symbol, securityId, exchangeSegment }} stockInfo
 */
async function runDhanStrategy(stockInfo) {
  const { symbol, securityId, exchangeSegment } = stockInfo;

  try {
    logger.info(`Analyzing Dhan symbol: ${symbol}`);

    // ---- Step 1: आज की और कल की date calculate करो ----
    const toDate   = new Date();
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - 10); // आखिरी 10 दिनों का data

    const fmt = d => d.toISOString().split('T')[0]; // 'YYYY-MM-DD' format

    // ---- Step 2: Historical intraday candle data fetch करो ----
    const rawData = await dhan.getDhanHistoricalData(
      securityId,
      exchangeSegment,
      'EQUITY',                          // instrument type
      config.trading.dhanCandleInterval, // '5' (5-minute candles)
      fmt(fromDate),                     // from date
      fmt(toDate)                        // to date
    );

    // Dhan API arrays format में data देता है
    const closes = rawData?.close || rawData?.data?.close || [];

    if (closes.length < config.trading.longMAPeriod + 10) {
      logger.warn(`${symbol}: Not enough Dhan candles (${closes.length}), skipping`);
      return;
    }

    const latestPrice = closes[closes.length - 1]; // आखिरी closing price

    // ---- Step 3: MA Signal generate करो ----
    const { signal, shortEMA, longEMA, sma50, reason } = generateSignal(
      closes,
      config.trading.shortMAPeriod,
      config.trading.longMAPeriod,
      config.trading.smaPeriod
    );

    logger.info(`${symbol} | Price: ₹${latestPrice.toFixed(2)} | EMA${config.trading.shortMAPeriod}: ${shortEMA?.toFixed(2)} | EMA${config.trading.longMAPeriod}: ${longEMA?.toFixed(2)} | Signal: ${signal}`);
    logger.debug(`${symbol} Reason: ${reason}`);

    // ---- Step 4: Funds check करो ----
    const funds = await dhan.getDhanFunds();
    const availableBalance = funds?.data?.availableBalance || 0; // available cash (₹)

    // ---- Step 5: Existing positions check करो ----
    const positions = await dhan.getDhanPositions();
    const existingPos = (positions?.data || []).find(
      p => p.securityId === securityId && p.positionType === 'INTRADAY'
    );

    // ---- Step 6: Signal के basis पर action लो ----
    if (signal === 'BUY') {
      logger.buy(`${symbol} — ${reason}`);

      // पहले से position है? तो skip करो
      if (existingPos && existingPos.netQty > 0) {
        logger.skip(`${symbol}: Already holding ${existingPos.netQty} shares (Dhan)`);
        return;
      }

      // Position size calculate करो
      const qty = calculatePositionSize(
        availableBalance,
        latestPrice,
        config.trading.riskPerTrade,
        config.trading.stopLossPct
      );

      const cost = qty * latestPrice;
      if (cost > availableBalance) {
        logger.warn(`${symbol}: Insufficient funds (₹${availableBalance.toFixed(2)} < ₹${cost.toFixed(2)})`);
        return;
      }

      // ---- BUY order place करो ----
      const buyOrder = await dhan.placeDhanOrder(
        securityId, exchangeSegment, 'BUY', qty, 'MARKET'
      );
      logger.trade(`Dhan BUY order placed: ${symbol} x${qty}`);

      // ---- Stop Loss order place करो ----
      const slPrice = +(latestPrice * (1 - config.trading.stopLossPct)).toFixed(2);
      const slLimit = +(slPrice * 0.999).toFixed(2); // थोड़ा नीचे limit
      await dhan.placeDhanSLOrder(
        securityId, exchangeSegment, 'SELL', qty, slPrice, slLimit
      );
      logger.trade(`Dhan SL order placed: ${symbol} @ ₹${slPrice}`);

      // Trade details save करो
      openTrades.set(`DHAN_${symbol}`, {
        broker:     'dhan',
        symbol,
        securityId,
        qty,
        entryPrice: latestPrice,
        slPrice,
        buyOrderId: buyOrder?.orderId,
        openedAt:   new Date().toISOString(),
      });

    } else if (signal === 'SELL') {
      logger.sell(`${symbol} — ${reason}`);

      if (existingPos && existingPos.netQty > 0) {
        // SELL order place करो (position close करने के लिए)
        await dhan.placeDhanOrder(
          securityId, exchangeSegment, 'SELL',
          existingPos.netQty, 'MARKET'
        );
        openTrades.delete(`DHAN_${symbol}`);
        logger.trade(`Dhan SELL order placed: ${symbol} x${existingPos.netQty}`);
      } else {
        logger.skip(`${symbol}: No Dhan position to sell`);
      }

    } else {
      logger.skip(`${symbol}: HOLD — ${reason}`);
    }

  } catch (err) {
    logger.error(`Dhan strategy error for ${symbol}:`, err.response?.data || err.message);
  }
}

/**
 * runAllStrategies — सभी watchlist stocks को scan करो
 * Alpaca और Dhan दोनों के लिए एक साथ
 */
async function runAllStrategies() {
  logger.info('='.repeat(60));
  logger.info('Starting strategy scan...');
  logger.info('='.repeat(60));

  // ---- Alpaca: US Market Check ----
  const alpacaOpen = await alpaca.isMarketOpen().catch(() => false);
  if (alpacaOpen) {
    logger.info('US Market is OPEN — Running Alpaca strategies');
    // सभी US stocks के लिए parallel scan
    await Promise.allSettled(
      config.alpacaWatchlist.map(sym => runAlpacaStrategy(sym))
    );
  } else {
    logger.info('US Market is CLOSED — Skipping Alpaca');
  }

  // ---- Dhan: Indian Market Check ----
  const dhanOpen = dhan.isIndianMarketOpen();
  if (dhanOpen) {
    logger.info('Indian Market (NSE) is OPEN — Running Dhan strategies');
    // सभी Indian stocks के लिए parallel scan
    await Promise.allSettled(
      config.dhanWatchlist.map(stock => runDhanStrategy(stock))
    );
  } else {
    logger.info('Indian Market (NSE) is CLOSED — Skipping Dhan');
  }

  // ---- Active trades summary ----
  if (openTrades.size > 0) {
    logger.info(`Active trades (${openTrades.size}):`);
    for (const [key, trade] of openTrades) {
      logger.info(`  ${key}: ${trade.qty} shares @ entry ${trade.entryPrice}`);
    }
  }

  logger.info('Strategy scan complete.');
}

module.exports = { runAllStrategies, runAlpacaStrategy, runDhanStrategy, openTrades };
