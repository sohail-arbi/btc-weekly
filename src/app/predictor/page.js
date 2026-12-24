import OutcomePredictor from '@/components/OutcomePredictor';
import '../analog.css';
import './predictor.css';

export const metadata = {
  title: 'Daily & Weekly Predictor — Wolf Terminal',
  description: 'Compare today or this week with past ones whose low or high formed at a similar price and time.',
};

export default function PredictorPage() {
  return <OutcomePredictor />;
}
