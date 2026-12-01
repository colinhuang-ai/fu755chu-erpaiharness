import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/** Tiêu đề trang: breadcrumb, mã màn hình (SCR-xx), tiêu đề, mô tả, nút hành động */
export function PageHead({ scr, title, sub, actions, crumbs }: { scr?: string; title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: { to: string; label: string }[] }) {
  return (
    <div className="page-head">
      <div className="titles">
        {crumbs && (
          <nav className="crumb" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="row gap4">
                <Link to={c.to}>{c.label}</Link>
                <ChevronRight size={13} aria-hidden="true" />
              </span>
            ))}
          </nav>
        )}
        {scr && <div className="eyebrow" translate="no">{scr}</div>}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="btn-group">{actions}</div>}
    </div>
  );
}
