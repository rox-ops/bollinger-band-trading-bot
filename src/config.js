// =============================================
// config.js - सभी settings एक जगह पर
// यहाँ से पूरा bot configure होता है
// =============================================

require('dotenv').config();

const config = {
  // ---- कौन सा broker use करना है ----
  broker: (process.env.BROKER || 'alpaca').toLowerCase(),

  // ---- Alpaca (US Market) Settings ----
  alpaca: {
    keyId: process.env.APCA_API_KEY_ID,
    secretKey: process.env.APCA_API_SECRET_KEY,
    paper: process.env.ALPACA_PAPER !== 'false', // default: paper trading ON
  },

  // ---- Dhan (India - NSE/BSE) Settings ----
  dhan: {
    clientId: process.env.DHAN_CLIENT_ID,
    accessToken: process.env.DHAN_ACCESS_TOKEN,
  },

  // ---- Bollinger Bands Parameters ----
  bollingerBands: {
    period: parseInt(process.env.BB_PERIOD) || 20,       // SMA period
    stdDev: parseFloat(process.env.BB_STD_DEV) || 2.0,   // Band width
    candleInterval: parseInt(process.env.CANDLE_INTERVAL) || 1, // minutes
  },

  // ---- Symbols जिनपर trading करनी है ----
  // .env से पढ़ता है, नहीं मिला तो default list use करता है
  symbols: (process.env.SYMBOLS || 'AAPL,TSLA').split(',').map(s => s.trim()),

  // ---- Risk Management ----
  risk: {
    maxPositionSize: parseFloat(process.env.MAX_POSITION_SIZE) || 100, // max $ या Rs per trade
    stopLossPercent: parseFloat(process.env.STOP_LOSS_PERCENT) || 1.5,
    targetPercent: parseFloat(process.env.TARGET_PERCENT) || 3.0,
    maxTradesPerDay: parseInt(process.env.MAX_TRADES_PER_DAY) || 10,
  },

  // ---- Dhan के लिए Exchange Type ----
  // NSE = National Stock Exchange (India)
  dhanExchangeSegment: {
    NSE_EQ: 'NSE_EQ',   // NSE Equity (normal stocks)
    BSE_EQ: 'BSE_EQ',   // BSE Equity
  },
};

// ---- Validation: जरूरी credentials check करना ----
function validateConfig() {
  if (config.broker === 'alpaca') {
    if (!config.alpaca.keyId || !config.alpaca.secretKey) {
      throw new Error('Alpaca API Key और Secret .env में डालें! (APCA_API_KEY_ID और APCA_API_SECRET_KEY)');
    }
  } else if (config.broker === 'dhan') {
    if (!config.dhan.clientId || !config.dhan.accessToken) {
      throw new Error('Dhan Client ID और Access Token .env में डालें! (DHAN_CLIENT_ID और DHAN_ACCESS_TOKEN)');
    }
  } else {
    throw new Error(`Invalid BROKER: "${config.broker}". सिर्फ "alpaca" या "dhan" लिखें।`);
  }
}

module.exports = { config, validateConfig };
