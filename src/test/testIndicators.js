// =============================================
// testIndicators.js - Bollinger Bands Test
//
// Real API के बिना Bollinger Bands logic test करना
// Run: node src/test/testIndicators.js
// =============================================

const { calculateBollingerBands, getSignal } = require('../indicators/bollingerBands');

// ---- Fake price data (20+ candles) ----
// यह real market data जैसा है
const fakePrices = [
  150, 152, 149, 153, 155, 154, 156, 158, 157, 160,
  162, 161, 163, 165, 164, 166, 168, 167, 169, 171,
  170, 172, 174, 173, 175,
];

// ---- Test: Normal Case ----
console.log('\n📊 TEST 1: Normal Market Prices');
const bb1 = calculateBollingerBands(fakePrices, 20, 2);
console.log('Bollinger Bands:', bb1);
const signal1 = getSignal(bb1);
console.log('Signal:', signal1);

// ---- Test: Oversold (Fake crash - price Lower Band से नीचे) ----
console.log('\n📊 TEST 2: Oversold (Price crashed below Lower Band)');
const crashPrices = [...fakePrices.slice(0, -1), bb1.lower - 5]; // last candle = crash
const bb2 = calculateBollingerBands(crashPrices, 20, 2);
console.log('Bollinger Bands:', bb2);
const signal2 = getSignal(bb2);
console.log('Signal:', signal2); // Expected: BUY STRONG

// ---- Test: Overbought (Price Upper Band से ऊपर) ----
console.log('\n📊 TEST 3: Overbought (Price above Upper Band)');
const spikePrices = [...fakePrices.slice(0, -1), bb1.upper + 5]; // last candle = spike
const bb3 = calculateBollingerBands(spikePrices, 20, 2);
console.log('Bollinger Bands:', bb3);
const signal3 = getSignal(bb3);
console.log('Signal:', signal3); // Expected: SELL STRONG

// ---- Test: Not enough data ----
console.log('\n📊 TEST 4: Insufficient Data (< 20 candles)');
const shortData = [100, 101, 102]; // सिर्फ 3 candles
const bb4 = calculateBollingerBands(shortData, 20, 2);
console.log('Result:', bb4); // Expected: null

console.log('\n✅ सभी tests complete!');
