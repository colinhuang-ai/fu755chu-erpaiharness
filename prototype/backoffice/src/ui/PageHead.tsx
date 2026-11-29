import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/** Tiêu đề trang: mã màn hình (SCR-xx), tiêu đề, mô tả, nút hành động, breadcrumb */
export function PageHead({ scr, title, sub, actions, crumbs }: { scr?: string; title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: { to: string; label: string }[] }) {
  return (
    <div className="page-head">
      <div className="titles">
        {crumbs && <div className="crumb">{crumbs.map((c, i) => <span key={i} className="row gap4"><Link to={c.to}>{c.label}</Link><ChevronRight size={12} /></span>)}</div>}
        {scr && <div className="eyebrow">{scr}</div>}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="btn-group">{actions}</div>}
    </div>
  );
}
