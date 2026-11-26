// =============================================
// bot.js - Main Trading Bot Entry Point
//
// यह file पूरे bot को start करती है:
//   1. Config validate करना
//   2. Correct broker select करना (Alpaca या Dhan)
//   3. Strategy setup करना
//   4. Market open होने पर हर minute run करना
//   5. Market close पर square off करना
//
// Run करने के लिए:
//   node src/bot.js          (default broker from .env)
//   BROKER=alpaca node src/bot.js
//   BROKER=dhan node src/bot.js
// =============================================

require('dotenv').config(); // .env file load करना

const cron = require('node-cron');
const { config, validateConfig } = require('./config');
const logger = require('./utils/logger');

// ---- Broker Imports ----
const AlpacaBroker = require('./brokers/alpacaBroker');
const DhanBroker = require('./brokers/dhanBroker');

// ---- Strategy Import ----
const BollingerBandsStrategy = require('./strategies/bbStrategy');

// =============================================
// MAIN BOT FUNCTION
// =============================================
async function startBot() {
  logger.info('='.repeat(60));
  logger.info('  🤖 Bollinger Bands Trading Bot Starting...');
  logger.info('='.repeat(60));

  // ---- Step 1: Config Validation ----
  try {
    validateConfig();
  } catch (err) {
    logger.error(err.message);
    process.exit(1); // Invalid config = bot बंद
  }

  // ---- Step 2: Correct Broker Select करना ----
  let broker;
  if (config.broker === 'alpaca') {
    logger.info('🇺🇸 Broker: Alpaca Markets (US Stocks)');
    broker = new AlpacaBroker();
  } else if (config.broker === 'dhan') {
    logger.info('🇮🇳 Broker: Dhan (India - NSE/BSE)');
    broker = new DhanBroker();
  }

  // ---- Step 3: Account Check ----
  try {
    await broker.getAccount();
  } catch (err) {
    logger.error('Account check failed. API credentials सही हैं? Bot बंद हो रहा है।');
    process.exit(1);
  }

  // ---- Step 4: Strategy Initialize करना ----
  const strategy = new BollingerBandsStrategy(broker);

  logger.info(`📋 Symbols: ${config.symbols.join(', ')}`);
  logger.info(`⚙️  BB Period: ${config.bollingerBands.period} | StdDev: ${config.bollingerBands.stdDev}`);
  logger.info(`💰 Max Position: ${config.broker === 'dhan' ? '₹' : '$'}${config.risk.maxPositionSize}`);
  logger.info(`🛡️  Stop Loss: ${config.risk.stopLossPercent}% | Target: ${config.risk.targetPercent}%`);
  logger.info('='.repeat(60));

  // =============================================
  // CRON JOB: हर minute market check करना
  // Cron Format: "second minute hour day month weekday"
  // "* * * * *" = हर minute (00 seconds पर)
  // =============================================
  const candleInterval = config.bollingerBands.candleInterval;

  // हर 'candleInterval' minutes पर run होगा
  // 1 min candle के लिए: "* * * * *"
  // 5 min candle के लिए: "*/5 * * * *"
  const cronExpression = candleInterval === 1
    ? '* * * * *'
    : `*/${candleInterval} * * * *`;

  logger.info(`⏰ Cron job set: हर ${candleInterval} minute(s) पर run होगा`);

  cron.schedule(cronExpression, async () => {
    try {
      // ---- Market Open है? ----
      let isOpen;

      if (config.broker === 'alpaca') {
        // Alpaca API से market status check करना
        isOpen = await broker.isMarketOpen();
      } else {
        // Dhan के लिए IST time check करना
        isOpen = broker.isMarketOpen();
      }

      if (!isOpen) {
        logger.info('🔴 Market closed है। Wait कर रहे हैं...');
        return;
      }

      // ---- Strategy Run करना ----
      await strategy.runAll();

    } catch (err) {
      logger.error('Cron job error:', err.message);
    }
  });

  // =============================================
  // SQUARE OFF CRON: Market Close से पहले positions बंद करना
  //
  // Alpaca (US): 3:45 PM ET = "45 15 * * 1-5" (Mon-Fri)
  // Dhan (India): 3:15 PM IST = "45 9 * * 1-5" (UTC में, क्योंकि IST = UTC+5:30)
  // =============================================
  let squareOffCron;

  if (config.broker === 'alpaca') {
    squareOffCron = '45 15 * * 1-5'; // 3:45 PM ET (Mon-Fri)
  } else {
    squareOffCron = '45 9 * * 1-5';  // 3:15 PM IST = 9:45 AM UTC (Mon-Fri)
  }

  cron.schedule(squareOffCron, async () => {
    logger.info('🔔 Square Off Time!');
    await broker.squareOffAll();
  }, {
    timezone: config.broker === 'alpaca' ? 'America/New_York' : 'UTC',
  });

  logger.info('✅ Bot चल रहा है! Ctrl+C से बंद करें।\n');
}

// =============================================
// GRACEFUL SHUTDOWN
// Ctrl+C दबाने पर bot safely बंद हो
// =============================================
process.on('SIGINT', async () => {
  logger.info('\n⚠️ Bot बंद हो रहा है... (SIGINT received)');
  logger.info('💡 Tip: Bot बंद करने से पहले manually positions check करें!');
  process.exit(0);
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err.message);
  logger.error(err.stack);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason);
});

// ---- Bot Start करना ----
startBot();
