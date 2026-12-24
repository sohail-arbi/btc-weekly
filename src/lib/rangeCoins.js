/** The coins Range Breaks scans. Edit these lists to change it; nothing else is added. */

/** Traded against USDT on Binance */
const ON_BINANCE = `
  BTC ETH BNB XRP SOL TRX HYPE ZEC DOGE LINK ADA XLM BCH LTC NEAR XAUT UNI AVAX DOT SUI GRAM HBAR TAO SHIB ENA PEPE
  PAXG QNT AAVE JST PUMP ASTER MORPHO SKY ALGO WLD ICP ETC ONDO ARB JUP NIGHT POL RENDER 币安人生 ATOM ZRO INJ CAKE
  WBTC LDO CRV COMP SNX SUSHI 1INCH DYDX GMX RUNE PENDLE RAY JTO ETHFI EIGEN RPL CVX YFI
  OP STRK ZK APT SEI S STX TIA EGLD FLOW MINA CFX KAVA XTZ NEO IOTA VET KAIA ROSE CELO ZIL QTUM
  FET AR FIL GRT THETA PYTH AXS SAND MANA IMX GALA WIF BONK FLOKI BOME DASH CHZ APE
  A FRAX BEAMX
`.trim().split(/\s+/);

/** Not on Binance: where to read them instead, busiest exchange first */
const ELSEWHERE = {
  LEO: ['okx', 'gate'], XMR: ['whitebit'], CC: ['okx', 'gate'], CRO: ['okx', 'gate'], OKB: ['okx', 'gate'],
  VVV: ['gate', 'okx'], PIEVERSE: ['kucoin', 'gate'], M: ['gate', 'bitget'], GT: ['gate'], MNT: ['gate', 'kucoin'],
  KAS: ['gate', 'kucoin'], PI: ['okx', 'gate'], XDC: ['gate', 'bitget'], LIT: ['okx', 'gate'], STETH: ['okx', 'gate'],
  CORE: ['okx', 'gate'], BGB: ['bitget'], AKT: ['gate', 'kucoin'], HNT: ['gate', 'bitget'], POPCAT: ['gate', 'kucoin'],
  BRETT: ['gate', 'kucoin'], WBT: ['whitebit'], KCS: ['kucoin'],
};

/** Coins that were renamed, so the old ticker still finds them */
const FORMER = { A: 'EOS', FRAX: 'FXS', BEAMX: 'BEAM', S: 'FTM', SKY: 'MKR' };

export const RANGE_COINS = [
  ...ON_BINANCE.map((base) => ({ base, sources: ['binance'] })),
  ...Object.entries(ELSEWHERE).map(([base, sources]) => ({ base, sources })),
].map((c) => ({ ...c, former: FORMER[c.base] ?? null }));
