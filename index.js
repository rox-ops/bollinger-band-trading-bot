// ============================================================
// index.js — Main Entry Point (Bot Start करने की जगह)
// यह file scheduler setup करती है और bot को start करती है
// node-cron की मदद से हर 5 minutes में strategy run होती है
// ============================================================

require('dotenv').config(); // .env file load करो (सबसे पहले!)

const cron   = require('node-cron');       // cron scheduler
const logger = require('./src/logger');    // logger utility
const config = require('./src/config');    // configuration
const { runAllStrategies } = require('./src/tradeManager'); // main strategy

// ---- API Keys Validation ----
// Bot start होने से पहले check करो कि keys set हैं या नहीं
function validateConfig() {
  const missing = []; // missing keys की list

  if (!config.alpaca.apiKey    || config.alpaca.apiKey    === 'your_alpaca_api_key_here')
    missing.push('ALPACA_API_KEY');
  if (!config.alpaca.secretKey || config.alpaca.secretKey === 'your_alpaca_secret_key_here')
    missing.push('ALPACA_SECRET_KEY');
  if (!config.dhan.accessToken || config.dhan.accessToken === 'your_dhan_access_token_here')
    missing.push('DHAN_ACCESS_TOKEN');
  if (!config.dhan.clientId    || config.dhan.clientId    === 'your_dhan_client_id_here')
    missing.push('DHAN_CLIENT_ID');

  if (missing.length > 0) {
    // Keys missing हैं — user को बताओ
    logger.warn('⚠️  Missing API keys detected! Bot running in DEMO mode (no real orders).');
    logger.warn(`   Please set these in your .env file: ${missing.join(', ')}`);
    return false; // config incomplete
  }

  return true; // सब ठीक है
}

// ---- Bot Startup Banner ----
function printBanner() {
  console.log('\n' + '='.repeat(60));
  console.log('  📊 MA CROSSOVER TRADING BOT');
  console.log('  Brokers: Alpaca (US) + Dhan (India/NSE)');
  console.log(`  Mode: ${config.trading.mode.toUpperCase()}`);
  console.log(`  Short EMA: ${config.trading.shortMAPeriod} | Long EMA: ${config.trading.longMAPeriod} | SMA: ${config.trading.smaPeriod}`);
  console.log(`  Risk/Trade: ${config.trading.riskPerTrade * 100}% | SL: ${config.trading.stopLossPct * 100}% | TP: ${config.trading.takeProfitPct * 100}%`);
  console.log(`  Alpaca Watchlist: ${require('./src/config').alpacaWatchlist.join(', ')}`);
  console.log(`  Dhan Watchlist: ${require('./src/config').dhanWatchlist.map(s => s.symbol).join(', ')}`);
  console.log('='.repeat(60) + '\n');
}

// ---- Demo Mode ----
// जब API keys नहीं हैं तो fake data पर indicators test करो
async function runDemoMode() {
  logger.info('Running in DEMO mode — Testing indicators with synthetic data');

  const { calculateSMA, calculateEMA, generateSignal } = require('./src/indicators');

  // ---- Fake price data बनाओ (uptrend simulation) ----
  const fakePrices = [];
  let price = 100; // शुरुआती price ₹100
  for (let i = 0; i < 80; i++) {
    // Random walk: हर candle में छोटा random change
    price += (Math.random() - 0.45) * 2; // slight upward bias
    fakePrices.push(+price.toFixed(2));
  }

  // SMA calculate करो
  const sma50 = calculateSMA(fakePrices, 50);
  // EMA series calculate करो
  const ema9  = calculateEMA(fakePrices, 9);
  const ema21 = calculateEMA(fakePrices, 21);
  // Signal generate करो
  const result = generateSignal(fakePrices, 9, 21, 50);

  logger.info(`Demo — Last Price: ${fakePrices[fakePrices.length - 1]}`);
  logger.info(`Demo — SMA50: ${sma50?.toFixed(2)}`);
  logger.info(`Demo — EMA9 (last): ${ema9[ema9.length - 1]?.toFixed(2)}`);
  logger.info(`Demo — EMA21 (last): ${ema21[ema21.length - 1]?.toFixed(2)}`);
  logger.info(`Demo — Signal: ${result.signal}`);
  logger.info(`Demo — Reason: ${result.reason}`);

  console.log('\n✅ Demo complete! Configure your .env file to start live/paper trading.\n');
}

// ============================================================
// ==================  MAIN FUNCTION  ========================
// ============================================================
async function main() {
  printBanner(); // welcome banner print करो

  const isConfigured = validateConfig(); // API keys check करो

  if (!isConfigured) {
    // Demo mode: indicator calculations test करो
    await runDemoMode();
    return;
  }

  // ---- Live / Paper Mode ----
  logger.info(`Bot starting in ${config.trading.mode.toUpperCase()} mode...`);

  // ---- पहला scan तुरंत run करो ----
  await runAllStrategies();

  // ---- Cron Job Setup: हर 5 minutes में strategy run करो ----
  // Cron format: "*/5 * * * *" = हर 5 minutes
  const cronExpression = '*/5 * * * *';
  logger.info(`Scheduler set: running every 5 minutes (${cronExpression})`);

  cron.schedule(cronExpression, async () => {
    logger.info('⏰ Cron triggered — running strategy scan...');
    await runAllStrategies(); // strategy scan चलाओ
  });

  // ---- EOD (End of Day) Cleanup: 3:25 PM IST पर सब positions close करो ----
  // Indian market 3:30 PM पर बंद होती है, 5 min पहले exit करो
  cron.schedule('25 15 * * 1-5', async () => {
    // Mon-Fri (1-5), 15:25 IST
    logger.warn('EOD: Closing all Dhan INTRADAY positions before market close...');
    const { openTrades } = require('./src/tradeManager');
    for (const [key, trade] of openTrades) {
      if (trade.broker === 'dhan') {
        try {
          // SELL order place करके position close करो
          await require('./src/dhanBroker').placeDhanOrder(
            trade.securityId, 'NSE_EQ', 'SELL', trade.qty, 'MARKET'
          );
          openTrades.delete(key);
          logger.trade(`EOD closed: ${trade.symbol}`);
        } catch (e) {
          logger.error(`EOD close failed for ${trade.symbol}:`, e.message);
        }
      }
    }
  }, { timezone: 'Asia/Kolkata' }); // IST timezone set करो

  // ---- Process Exit Handler ----
  // Ctrl+C press करने पर graceful shutdown
  process.on('SIGINT', () => {
    logger.warn('\nBot stopped by user (SIGINT). Goodbye! 👋');
    process.exit(0);
  });

  logger.info('Bot is running. Press Ctrl+C to stop.');
}

// main() function call करो और errors catch करो
main().catch(err => {
  logger.error('Fatal error:', err.message);
  process.exit(1); // error होने पर exit करो
});
