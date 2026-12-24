import OrderFlow from '@/components/OrderFlow';
import '../predictor.css';
import './flow.css';

export const metadata = {
  title: 'Order Flow — Wolf Terminal',
  description: 'Price, perp CVD, separate Binance and Coinbase spot CVD, and open interest from Binance, Bybit and Coinbase.',
};

export default function FlowPage() {
  return <OrderFlow />;
}
