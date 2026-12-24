import RangeScanner from '@/components/RangeScanner';
import '../predictor.css';
import '../ema-vwap/scanner.css';
import './ranges.css';

export const metadata = {
  title: 'Range Breaks — Wolf Terminal',
  description: 'Coins that moved sideways and then broke below or above their range, on 15m and 1h.',
};

export default function RangesPage() {
  return <RangeScanner />;
}
