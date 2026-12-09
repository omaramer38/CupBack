import { useEffect, useState, useRef } from 'react';
import { globalPlatformSearch } from '../utils/api.js';

export default function GlobalSearchModal({
  open,
  onClose,
  onSelectCafe,
  onSelectInvoice,
  onSelectPayment,
  onSelectCampaign,
}) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({ cafes: [], invoices: [], payments: [], campaigns: [] });
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults({ cafes: [], invoices: [], payments: [], campaigns: [] });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setResults({ cafes: [], invoices: [], payments: [], campaigns: [] });
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await globalPlatformSearch(trimmed, { signal: controller.signal });
        if (!cancelled) {
          setResults(res?.data || { cafes: [], invoices: [], payments: [], campaigns: [] });
        }
      } catch {
        if (!cancelled) setResults({ cafes: [], invoices: [], payments: [], campaigns: [] });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  const hasResults =
    results.cafes.length > 0 ||
    results.invoices.length > 0 ||
    results.payments.length > 0 ||
    results.campaigns.length > 0;

  return (
    <div
      dir="rtl"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(20, 12, 8, 0.58)',
        zIndex: 9999,
        display: 'grid',
        placeItems: 'start center',
        paddingTop: '10vh',
        paddingInline: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 620,
          background: '#fff',
          borderRadius: 16,
          border: '1px solid #ebdcd0',
          boxShadow: '0 24px 50px rgba(0,0,0,0.22)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid #f0e6de' }}>
          <span style={{ fontSize: 18 }}>🔍</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن كافيه، رقم فاتورة (INV-)، سند قبض (REC-)، أو حملة..."
            style={{
              flex: 1,
              border: 0,
              outline: 'none',
              fontSize: 14,
              font: 'inherit',
              color: '#251710',
            }}
          />
          <kbd style={{ fontSize: 11, background: '#f5eee6', padding: '2px 7px', borderRadius: 6, color: '#7c6858' }}>ESC</kbd>
        </div>

        <div style={{ maxHeight: '60vh', overflowY: 'auto', padding: 12, display: 'grid', gap: 12 }}>
          {loading && (
            <div style={{ padding: 20, textAlign: 'center', color: '#7c6858', fontSize: 13 }}>
              جارٍ البحث...
            </div>
          )}

          {!loading && query.trim().length < 3 && (
            <div style={{ padding: 20, textAlign: 'center', color: '#9a8778', fontSize: 12.5 }}>
              اكتب 3 أحرف على الأقل للبحث السريع في الكافيهات، الفواتير، السندات، والحملات.
            </div>
          )}

          {!loading && query.trim().length >= 3 && !hasResults && (
            <div style={{ padding: 20, textAlign: 'center', color: '#7c6858', fontSize: 13 }}>
              لا توجد نتائج مطابقة لـ &ldquo;{query}&rdquo;.
            </div>
          )}

          {results.cafes.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#7c6858', marginBottom: 6 }}>☕ الكافيهات</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {results.cafes.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { onSelectCafe?.(c); onClose(); }}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '8px 12px', borderRadius: 8, border: '1px solid #f0e6de',
                      background: '#faf7f4', cursor: 'pointer', textAlign: 'right', font: 'inherit', fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: '#251710' }}>{c.nameAr}</span>
                    <span style={{ fontSize: 11.5, color: '#7c6858' }}>{c.phone || c.id}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.invoices.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#7c6858', marginBottom: 6 }}>📑 الفواتير والمطالبات</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {results.invoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => { onSelectInvoice?.(inv); onClose(); }}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '8px 12px', borderRadius: 8, border: '1px solid #f0e6de',
                      background: '#faf7f4', cursor: 'pointer', textAlign: 'right', font: 'inherit', fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: '#251710' }}>{inv.invoiceNumber} — {inv.cafeName}</span>
                    <span style={{ fontSize: 11.5, color: '#b96d3c', fontWeight: 700 }}>{inv.totalDue} ج.م</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.payments.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#7c6858', marginBottom: 6 }}>💵 سندات القبض</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {results.payments.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { onSelectPayment?.(p); onClose(); }}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '8px 12px', borderRadius: 8, border: '1px solid #f0e6de',
                      background: '#faf7f4', cursor: 'pointer', textAlign: 'right', font: 'inherit', fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: '#251710' }}>{p.receiptNumber} — {p.cafeName}</span>
                    <span style={{ fontSize: 11.5, color: p.isReversed ? '#dc2626' : '#166534', fontWeight: 700 }}>
                      {p.amount} ج.م {p.isReversed ? '(معكوس)' : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.campaigns.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#7c6858', marginBottom: 6 }}>📣 حملات الإشعارات</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {results.campaigns.map((mc) => (
                  <button
                    key={mc.id}
                    type="button"
                    onClick={() => { onSelectCampaign?.(mc); onClose(); }}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '8px 12px', borderRadius: 8, border: '1px solid #f0e6de',
                      background: '#faf7f4', cursor: 'pointer', textAlign: 'right', font: 'inherit', fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: '#251710' }}>{mc.title}</span>
                    <span style={{ fontSize: 11.5, color: '#7c6858' }}>{mc.cafeName}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
