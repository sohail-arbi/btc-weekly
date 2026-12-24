import WeeklyPredictor from '@/components/WeeklyPredictor';
import '../analog.css';
import './weekly.css';

export const metadata = {
  title: 'Weekly Predictor — Wolf Terminal',
  description: 'Compare this week with past weeks whose low or high formed at a similar price and time.',
};

export default function WeeklyPage() {
  return <WeeklyPredictor />;
}
