# Trading Bot — Project Structure

```
trading-bot/
├── index.js              ← Main entry point (यहाँ से bot start होता है)
├── .env.example          ← API keys template (copy करके .env बनाओ)
├── package.json
└── src/
    ├── config.js         ← सभी settings एक जगह
    ├── logger.js         ← Colored terminal logging
    ├── indicators.js     ← SMA, EMA, Crossover signal calculations
    ├── alpacaBroker.js   ← Alpaca API (US Market)
    ├── dhanBroker.js     ← Dhan API (Indian Market / NSE)
    └── tradeManager.js   ← Trading logic + position management
```
