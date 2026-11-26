# 🤖 Bollinger Bands Intraday Trading Bot

JavaScript में बना एक intraday trading bot जो **Bollinger Bands** strategy use करता है।  
**Alpaca** (US Market) और **Dhan** (India - NSE/BSE) दोनों brokers को support करता है।

---

## 📁 Project Structure

```
trading-bot/
├── src/
│   ├── bot.js                    ← Main entry point (यहाँ से start होता है)
│   ├── config.js                 ← सभी settings एक जगह
│   ├── brokers/
│   │   ├── alpacaBroker.js       ← Alpaca US Market integration
│   │   └── dhanBroker.js         ← Dhan India integration
│   ├── indicators/
│   │   └── bollingerBands.js     ← BB calculation + Signal logic
│   ├── strategies/
│   │   └── bbStrategy.js         ← Trading strategy (buy/sell decisions)
│   ├── utils/
│   │   └── logger.js             ← Logging (console + file)
│   └── test/
│       └── testIndicators.js     ← API के बिना test करें
├── logs/                         ← Auto-created log files
├── .env.example                  ← इसे copy करके .env बनाएं
├── package.json
└── README.md
```

---

## ⚙️ Setup (Install करना)

### Step 1: Dependencies Install करें
```bash
cd trading-bot
npm install
```

### Step 2: `.env` File बनाएं
```bash
# .env.example को copy करें
copy .env.example .env     # Windows
cp .env.example .env       # Linux/Mac

# फिर .env में अपने API keys डालें
```

### Step 3: API Keys कैसे मिलेंगी?

#### 🇺🇸 Alpaca (US Market):
1. [alpaca.markets](https://alpaca.markets) पर account बनाएं
2. Paper Trading dashboard → API Keys generate करें
3. `APCA_API_KEY_ID` और `APCA_API_SECRET_KEY` .env में डालें

#### 🇮🇳 Dhan (India):
1. [dhanhq.co](https://dhanhq.co) पर account बनाएं
2. Developer Console → App बनाएं → Access Token generate करें
3. `DHAN_CLIENT_ID` और `DHAN_ACCESS_TOKEN` .env में डालें

---

## 🚀 Bot चलाना

```bash
# Alpaca (US Market)
npm run start:alpaca

# Dhan (India)
npm run start:dhan

# Default (.env से broker लेगा)
npm start

# Test (API के बिना)
npm test
```

---

## 📈 Bollinger Bands Strategy समझें

```
Upper Band  ━━━━━━━━━━━━━━━━   ← यहाँ SELL करो (Overbought)
            
Middle Band - - - - - - - - -  ← SMA (20 period average)
            
Lower Band  ━━━━━━━━━━━━━━━━   ← यहाँ BUY करो (Oversold)
```

| Signal | Condition | Strength |
|--------|-----------|----------|
| **BUY** | Price < Lower Band | STRONG |
| **BUY** | %B < 20% | MODERATE |
| **SELL** | Price > Upper Band | STRONG |
| **SELL** | %B > 80% | MODERATE |
| **HOLD** | Bandwidth < 1% (Squeeze) | WEAK |

---

## 🛡️ Risk Management

| Setting | Default | Description |
|---------|---------|-------------|
| `MAX_POSITION_SIZE` | 100 | एक trade में max ₹/$ |
| `STOP_LOSS_PERCENT` | 1.5% | इतना loss हो तो auto exit |
| `TARGET_PERCENT` | 3.0% | इतना profit हो तो auto exit |
| `MAX_TRADES_PER_DAY` | 10 | एक दिन में max trades |

---

## ⚠️ Important Warnings

> **पहले Paper Trading करें!** Real money से शुरू मत करें।  
> Alpaca में `ALPACA_PAPER=true` रखें।

> **यह educational purpose के लिए है।**  
> Trading में हमेशा risk होता है। अपने financial advisor से सलाह लें।

> **Dhan के लिए Security IDs** `dhanBroker.js` के `SECURITY_IDS` map में add करें।  
> Master list यहाँ मिलेगी: [Dhan API Scrip Master](https://images.dhan.co/api-data/api-scrip-master.csv)
