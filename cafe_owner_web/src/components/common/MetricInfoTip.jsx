import { useState } from 'react';

/**
 * Interactive (?) info button that toggles a clear Arabic explanation of a financial metric.
 */
export default function MetricInfoTip({ title, description }) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title="اضغط لمعرفة تفاصيل هذا الرقم"
        aria-label={`شرح ${title || 'المؤشر'}`}
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '1px solid #d5c5b6',
          background: open ? '#251710' : '#faf6f2',
          color: open ? '#fff' : '#7c6858',
          fontSize: 11,
          fontWeight: 900,
          display: 'inline-grid',
          placeItems: 'center',
          cursor: 'pointer',
          padding: 0,
          lineHeight: 1,
        }}
      >
        ؟
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 24,
            left: 0,
            zIndex: 50,
            width: 250,
            background: '#251710',
            color: '#fdf8f3',
            padding: '10px 12px',
            borderRadius: 10,
            fontSize: 11.5,
            lineHeight: 1.55,
            boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
            textAlign: 'right',
          }}
        >
          {title && (
            <div style={{ fontWeight: 800, color: '#f3c89b', marginBottom: 4, fontSize: 12 }}>
              {title}
            </div>
          )}
          <div>{description}</div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            style={{
              marginTop: 6,
              background: 'rgba(255,255,255,0.12)',
              border: 'none',
              color: '#fff',
              fontSize: 10.5,
              padding: '2px 8px',
              borderRadius: 6,
              cursor: 'pointer',
              fontFamily: 'Cairo, sans-serif',
            }}
          >
            إغلاق
          </button>
        </div>
      )}
    </div>
  );
}
