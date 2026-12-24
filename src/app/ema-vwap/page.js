import '../predictor.css';
import './scanner.css';
import SiteHeader from '@/components/SiteHeader';
import EmaVwapConfluence from '@/components/EmaVwapConfluence';
import { IconBlackFlag, IconShield } from '@/components/Icons';

export const metadata = {
  title: 'EMA × VWAP Coin Finder — Wolf Terminal',
  description: 'Coins and forex pairs trading close to a band of EMA 200 and anchored VWAP.',
};

export default function EmaVwapPage() {
  return (
    <div className="app-shell">
      <SiteHeader active="/ema-vwap" />

      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          <EmaVwapConfluence />
        </div>
      </main>

      <footer className="footer">
        <div className="container">
          <div className="footer-content">
            <div className="footer-left">
              <IconBlackFlag size={16} />
              <span>Wolf Terminal · EMA × VWAP Coin Finder</span>
            </div>
            <p className="disclaimer">
              <IconShield size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: -2 }} />
              Historical &amp; technical scan only. Not financial advice.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
