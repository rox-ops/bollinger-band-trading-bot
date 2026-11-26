// =============================================
// logger.js - Logging Utility
// सभी logs console + file दोनों में save होते हैं
// =============================================

const winston = require('winston');
const path = require('path');

// ---- Log format: timestamp के साथ color-coded output ----
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ timestamp, level, message, stack }) => {
    return stack
      ? `[${timestamp}] ${level.toUpperCase()}: ${message}\n${stack}`
      : `[${timestamp}] ${level.toUpperCase()}: ${message}`;
  })
);

const logger = winston.createLogger({
  level: 'info',
  format: logFormat,
  transports: [
    // Console पर colored output
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        logFormat
      ),
    }),
    // File में normal logs save करना
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/trading.log'),
      maxsize: 5 * 1024 * 1024, // 5MB के बाद नई file
      maxFiles: 5,
    }),
    // Error logs अलग file में
    new winston.transports.File({
      filename: path.join(__dirname, '../../logs/errors.log'),
      level: 'error',
    }),
  ],
});

module.exports = logger;
