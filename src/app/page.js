import AnalogExplorer from '@/components/AnalogExplorer';
import './analog.css';

export const metadata = {
  title: 'Analog Day Explorer — Wolf Terminal',
  description: 'BTC intraday Analog Day Explorer (up to 5y lookback) and EMA 200 × VWAP Coin Finder.',
};

export default function HomePage() {
  return <AnalogExplorer />;
}
