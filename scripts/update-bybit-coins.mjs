// Saves the current Bybit list, used when the live one cannot be read: node scripts/update-bybit-coins.mjs
import { writeFileSync } from 'node:fs';
import { buildBybitCoins } from '../src/lib/bybitCoins.js';

const { coins, unmatched } = await buildBybitCoins();
const rows = coins.map((c) => `  ${JSON.stringify([c.base, c.volume, c.markets.map((m) => [m.source, m.symbol, m.scale])])},`);
writeFileSync(
  new URL('../src/lib/bybitSnapshot.js', import.meta.url),
  `// Written by scripts/update-bybit-coins.mjs. Do not edit by hand.\nexport const SNAPSHOT = [\n${rows.join('\n')}\n];\n`
);
console.log(`${coins.length} coins saved, not readable anywhere: ${unmatched.join(' ') || 'none'}`);
