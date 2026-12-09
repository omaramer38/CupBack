import { useEffect, useState, useCallback } from 'react';
import { getPlatformAlerts, acknowledgePlatformAlert } from '../../utils/api.js';
import { backBtnStyle, activeBadgeStyle, suspendedBadgeStyle, vipBadgeStyle } from '../cafe-details/styles.js';

export default function AlertsBellDrawer({ onNavigateToCafe, onNavigateToOnboarding }) {
  const [data, setData] = useState({ count: 0, criticalCount: 0, alerts: [] });
  const [open, setOpen] = useState(false);
  const [ackingKey, setAckingKey] = useState('');

  const loadAlerts = useCallback(async () => {
    try {
      const res = await getPlatformAlerts();
      if (res?.data) setData(res.data);
    } catch {
      // Keep previous alerts on transient error
    }
  }, []);

  useEffect(() => {
    loadAlerts();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadAlerts();
    }, 60000);
    return () => clearInterval(timer);
  }, [loadAlerts]);

  async function handleAck(alert) {
    setAckingKey(alert.alertKey);
    try {
      await acknowledgePlatformAlert(alert.alertKey, alert.type);
      setData((prev) => {
        const nextAlerts = prev.alerts.filter((a) => a.alertKey !== alert.alertKey);
        return {
          count: nextAlerts.length,
          criticalCount: nextAlerts.filter((a) => a.severity === 'critical').length,
          alerts: nextAlerts
        };
      });
    } catch {
      // ignore
    } finally {
      setAckingKey('');
    }
  }

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) loadAlerts();
        }}
        style={{
          ...backBtnStyle,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          background: data.criticalCount > 0 ? '#fef2f2' : '#faf7f4',
          borderColor: data.criticalCount > 0 ? '#fca5a5' : '#dccfc1',
          color: data.criticalCount > 0 ? '#dc2626' : '#251710',
          padding: '7px 12px',
          borderRadius: 10
        }}
        title="التنبيهات الفورية للمنصة"
      >
        <span>🔔</span>
        <span>التنبيهات</span>
        {data.count > 0 && (
          <span
            style={{
              background: data.criticalCount > 0 ? '#dc2626' : '#b96d3c',
              color: '#fff',
              borderRadius: 99,
              padding: '1px 7px',
              fontSize: 11,
              fontWeight: 900
            }}
          >
            {data.count}
          </span>
        )}
      </button>

      {open && (
        <div
          dir="rtl"
          style={{
            position: 'absolute',
            left: 0,
            top: 'calc(100% + 8px)',
            width: 370,
            maxWidth: '92vw',
            maxHeight: 460,
            overflowY: 'auto',
            background: '#fff',
            borderRadius: 14,
            border: '1px solid #e6dacd',
            boxShadow: '0 16px 40px rgba(25, 15, 8, 0.2)',
            zIndex: 1100,
            padding: 14
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: '1px solid #f0e6dc', marginBottom: 10 }}>
            <strong style={{ fontSize: 14, color: '#251710' }}>🔔 تنبيهات المنصة الفورية ({data.count})</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={loadAlerts} style={{ ...backBtnStyle, fontSize: 11 }}>🔄</button>
              <button type="button" onClick={() => setOpen(false)} style={{ ...backBtnStyle, fontSize: 11 }}>✕</button>
            </div>
          </div>

          {data.alerts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '28px 10px', color: '#166534', fontSize: 13, fontWeight: 700 }}>
              ✅ لا توجد تنبيهات حرجة — المنصة تعمل بكفاءة!
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {data.alerts.map((alert) => {
                const sevBadge =
                  alert.severity === 'critical'
                    ? suspendedBadgeStyle
                    : alert.severity === 'warning'
                      ? vipBadgeStyle
                      : activeBadgeStyle;

                return (
                  <div
                    key={alert.alertKey}
                    style={{
                      background: '#faf7f4',
                      border: '1px solid #ede4da',
                      borderRadius: 10,
                      padding: 10,
                      display: 'grid',
                      gap: 6
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 12.5, color: '#251710' }}>{alert.title}</strong>
                      <span style={{ ...sevBadge, fontSize: 10 }}>
                        {alert.severity === 'critical' ? 'حرج' : alert.severity === 'warning' ? 'تحذير' : 'معلومة'}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#5a4638', lineHeight: 1.45 }}>{alert.message}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {alert.cafeId && onNavigateToCafe && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onNavigateToCafe(alert.cafeId);
                            }}
                            style={{ ...backBtnStyle, fontSize: 10.5, padding: '3px 8px' }}
                          >
                            فتح الكافيه
                          </button>
                        )}
                        {alert.type === 'NEW_CAFE_APPLICATION' && onNavigateToOnboarding && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onNavigateToOnboarding();
                            }}
                            style={{ ...backBtnStyle, fontSize: 10.5, padding: '3px 8px' }}
                          >
                            مراجعة الطلبات
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={ackingKey === alert.alertKey}
                        onClick={() => handleAck(alert)}
                        style={{ ...backBtnStyle, fontSize: 10.5, padding: '3px 8px', color: '#166534' }}
                      >
                        {ackingKey === alert.alertKey ? '...' : 'تمت المراجعة ✓'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
