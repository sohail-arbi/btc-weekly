import Link from 'next/link';
import { IconBarChart, IconCalendar, IconLayers, IconLevels, IconMark, IconTrendUp } from '@/components/Icons';

const TOOLS = [
  { href: '/', label: 'Daily & Weekly Predictor', short: 'Predictor', Icon: IconCalendar },
  { href: '/flow', label: 'Order Flow', short: 'Flow', Icon: IconBarChart },
  { href: '/breakouts', label: 'Trend Breaks', short: 'Trends', Icon: IconTrendUp },
  { href: '/ranges', label: 'Range Breaks', short: 'Ranges', Icon: IconLevels },
  { href: '/ema-vwap', label: 'EMA × VWAP Coin Finder', short: 'EMA × VWAP', Icon: IconLayers },
];

export default function SiteHeader({ active, children }) {
  const links = (cls, key) =>
    TOOLS.map(({ href, Icon, ...t }) => (
      <Link
        key={href}
        href={href}
        className={`${cls}${href === active ? ' active' : ''}`}
        aria-current={href === active ? 'page' : undefined}
        style={{ textDecoration: 'none' }}
      >
        <Icon size={13} color={href === active ? 'var(--accent)' : 'var(--text-muted)'} />
        <span>{t[key]}</span>
      </Link>
    ));

  return (
    <header className="header">
      <div className="container">
        <div className="header-inner">
          <Link href="/" className="logo" style={{ textDecoration: 'none' }}>
            <div className="logo-icon"><IconMark /></div>
            <div className="logo-text"><h1>Wolf Terminal</h1></div>
          </Link>
          <nav className="header-nav">{links('header-nav-link', 'label')}</nav>
          <div className="header-right">{children}</div>
        </div>
        <nav className="mobile-tool-nav" aria-label="Tools">{links('mobile-tool-link', 'short')}</nav>
      </div>
    </header>
  );
}
