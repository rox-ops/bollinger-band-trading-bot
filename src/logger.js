// ============================================================
// logger.js — Colored console logging utility
// हर message के साथ timestamp और level print होता है
// ============================================================

const LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3 }; // log priority order

// ANSI color codes — terminal में colored output के लिए
const COLORS = {
  reset:  '\x1b[0m',
  cyan:   '\x1b[36m',  // DEBUG
  green:  '\x1b[32m',  // INFO
  yellow: '\x1b[33m',  // WARN
  red:    '\x1b[31m',  // ERROR
  blue:   '\x1b[34m',  // BUY signal
  magenta:'\x1b[35m',  // SELL signal
};

// config से logLevel पढ़ने की कोशिश करो (circular dependency से बचाव)
let configLevel = 'info';
try { configLevel = require('./config').logLevel; } catch (_) {}

const minLevel = LOG_LEVELS[configLevel] ?? LOG_LEVELS.info; // minimum log level

/**
 * log — internal helper: message को format करके print करो
 */
function log(level, color, ...args) {
  if (LOG_LEVELS[level] < minLevel) return; // level कम है तो skip करो
  const ts = new Date().toISOString(); // ISO timestamp (2024-01-01T10:00:00.000Z)
  const prefix = `${color}[${ts}] [${level.toUpperCase()}]${COLORS.reset}`; // colored prefix
  console.log(prefix, ...args); // terminal पर print करो
}

// Public logging methods
const logger = {
  debug: (...a) => log('debug', COLORS.cyan,    ...a), // debug info (verbose)
  info:  (...a) => log('info',  COLORS.green,   ...a), // normal info
  warn:  (...a) => log('warn',  COLORS.yellow,  ...a), // warning
  error: (...a) => log('error', COLORS.red,     ...a), // error

  // Trading-specific colored logs
  buy:   (...a) => log('info',  COLORS.blue,    '📈 BUY  |', ...a),   // BUY signal
  sell:  (...a) => log('info',  COLORS.magenta, '📉 SELL |', ...a),   // SELL signal
  trade: (...a) => log('info',  COLORS.green,   '✅ TRADE|', ...a),   // trade executed
  skip:  (...a) => log('info',  COLORS.yellow,  '⏭️  SKIP |', ...a),  // trade skipped
};

module.exports = logger; // दूसरी files में use के लिए export
