import AnalogExplorer from '@/components/AnalogExplorer';
import '../analog.css';

export const metadata = {
  title: 'Analog Day Explorer — Wolf Terminal',
  description: 'Conditional-outcome analysis tool comparing today against historical BTC UTC intraday sessions.',
};

export default function AnalogPage() {
  return <AnalogExplorer />;
}
