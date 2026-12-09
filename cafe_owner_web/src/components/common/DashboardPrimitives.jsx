export function PageHeading({ eyebrow, title, description, action, children }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div><div className="heading-actions">{children}{action}</div></div>;
}

export function StatCard({ title, amount, note, tone, currency = 'ج.م' }) { return <div className="stat-card"><div className="stat-top"><span>{title}</span><i className={`stat-icon ${tone}`}>▣</i></div><div className="stat-number">{amount}{currency ? <small>{currency}</small> : null}</div><div className="stat-foot">{note}</div></div>; }
