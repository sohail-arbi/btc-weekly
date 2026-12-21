import Link from 'next/link';
import EmaVwapConfluence from '@/components/EmaVwapConfluence';
import { IconBlackFlag, IconClock, IconLayers, IconShield } from '@/components/Icons';

export const metadata = {
  title: 'EMA × VWAP Coin Finder — Wolf Terminal',
  description: '4H & 1D Crypto + Forex EMA 200 × anchored VWAP confluence scanner.',
};

export default function EmaVwapPage() {
  return (
    <div className="app-shell">
      <header className="header">
        <div className="container">
          <div className="header-inner">
            <Link href="/" className="logo" style={{ textDecoration: 'none' }}>
              <div className="logo-icon"><IconBlackFlag size={20} /></div>
              <div className="logo-text"><h1>Wolf Terminal</h1></div>
            </Link>

            <nav className="header-nav">
              <Link href="/" className="header-nav-link" style={{ textDecoration: 'none' }}>
                <IconClock size={13} color="var(--text-muted)" />
                <span>Analog Day Explorer</span>
              </Link>
              <Link href="/ema-vwap" className="header-nav-link active" style={{ textDecoration: 'none' }}>
                <IconLayers size={13} color="var(--accent)" />
                <span>EMA × VWAP Coin Finder</span>
              </Link>
            </nav>

            <div className="header-right" />
          </div>

          <nav className="mobile-tool-nav" aria-label="Tools">
            <Link href="/" className="mobile-tool-link">
              <IconClock size={13} color="var(--text-muted)" />
              <span>Analog Explorer</span>
            </Link>
            <Link href="/ema-vwap" className="mobile-tool-link active">
              <IconLayers size={13} color="var(--accent)" />
              <span>EMA × VWAP</span>
            </Link>
          </nav>
        </div>
      </header>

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
