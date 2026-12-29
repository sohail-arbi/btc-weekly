import TrendScanner from '@/components/TrendScanner';
import '../predictor.css';
import '../ema-vwap/scanner.css';
import '../ranges/ranges.css';
import './breakouts.css';

export const metadata = {
  title: 'Trend Breaks — Wolf Terminal',
  description: 'Coins that broke the trendline of a steep trend on 1h and 4h, with the entry zone, stop and target.',
};

export default function BreakoutsPage() {
  return <TrendScanner />;
}
