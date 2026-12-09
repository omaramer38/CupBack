import { useState, useMemo } from 'react';
import { reviewOnboardingApplication } from '../../utils/api.js';
import {
  sectionBoxStyle,
  filterToggleBoxStyle,
  filterToggleBtnStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  vipBadgeStyle,
  badgeCafeStyle,
  primaryCollectBtnStyle,
  backBtnStyle,
  sortSelectStyle
} from '../cafe-details/styles.js';

export default function OnboardingPipelinePanel({ applications = [], onRefresh, onNotify }) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [approvingApp, setApprovingApp] = useState(null);
  const [monthlyFee, setMonthlyFee] = useState(1500);
  const [commissionPercent, setCommissionPercent] = useState(3);
  const [fixedFee, setFixedFee] = useState(2);
  const [durationMonths, setDurationMonths] = useState(12);
  const [reviewNotes, setReviewNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return applications;
    return applications.filter((a) => a.status === statusFilter);
  }, [applications, statusFilter]);

  async function handleQuickAction(app, action) {
    let notes = '';
    if (action === 'rejected') {
      notes = window.prompt('اكتب سبب رفض الطلب:', 'بيانات غير مكتملة') || '';
      if (!notes.trim()) return;
    }
    try {
      await reviewOnboardingApplication(app.id, { action, reviewNotes: notes });
      onNotify?.(action === 'under_review' ? 'تم نقل الطلب إلى قيد المراجعة.' : 'تم رفض الطلب.');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'فشل تحديث حالة الطلب', true);
    }
  }

  async function handleConfirmApprove(e) {
    e.preventDefault();
    if (!approvingApp) return;
    setSubmitting(true);
    try {
      await reviewOnboardingApplication(approvingApp.id, {
        action: 'approved',
        monthlyFee: Number(monthlyFee),
        commissionBps: Math.round(Number(commissionPercent) * 100),
        fixedFee: Number(fixedFee),
        durationMonths: Number(durationMonths),
        reviewNotes
      });
      onNotify?.(`تمت الموافقة على "${approvingApp.cafeNameAr}" وتفعيل العقد وحساب المالك بنجاح!`);
      setApprovingApp(null);
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'فشل تفعيل الكافيه', true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            📥 طلبات انضمام الكافيهات (Onboarding Pipeline — {applications.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            مراجعة أوراق الكافيهات المتقدمة من الخارج والموافقة عليها وتفعيل عقودها وحساباتها بضغطة زر.
          </p>
        </div>

        <div style={filterToggleBoxStyle}>
          {[
            ['ALL', 'الكل'],
            ['pending', 'جديد'],
            ['under_review', 'قيد المراجعة'],
            ['approved', 'مفعل'],
            ['rejected', 'مرفوض']
          ].map(([key, label]) => (
            <button key={key} type="button" onClick={() => setStatusFilter(key)} style={filterToggleBtnStyle(statusFilter === key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ overflowX: 'auto', width: '100%' }}>
        <table style={{ ...tableStyle, minWidth: 820 }}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>الكافيه</th>
              <th style={thStyle}>المنطقة</th>
              <th style={thStyle}>المالك والتواصل</th>
              <th style={thStyle}>الأوراق الرسمية</th>
              <th style={thStyle}>تاريخ التقديم</th>
              <th style={thStyle}>الحالة</th>
              <th style={{ ...thStyle, textAlign: 'center' }}>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  لا توجد طلبات انضمام في هذه الحالة حالياً.
                </td>
              </tr>
            ) : (
              filtered.map((app) => (
                <tr key={app.id} style={trStyle}>
                  <td style={tdStyle}>
                    <div><strong>{app.cafeNameAr}</strong></div>
                    <div style={{ fontSize: 11, color: '#8c7b6d' }}>{app.category}</div>
                  </td>
                  <td style={tdStyle}>
                    <span style={badgeCafeStyle}>{app.areaLabel}</span>
                    {app.addressDetails && <div style={{ fontSize: 11, color: '#7c6858', marginTop: 2 }}>{app.addressDetails}</div>}
                  </td>
                  <td style={tdStyle}>
                    <div><strong>{app.ownerName}</strong></div>
                    <div dir="ltr" style={{ fontSize: 11.5, color: '#7c6858', textAlign: 'right' }}>{app.ownerPhone}</div>
                  </td>
                  <td style={tdStyle}>
                    <div style={{ fontSize: 11.5 }}>سجل: <code dir="ltr">{app.commercialRegNo || '—'}</code></div>
                    <div style={{ fontSize: 11.5 }}>ضريبية: <code dir="ltr">{app.taxCardNo || '—'}</code></div>
                  </td>
                  <td style={tdStyle}><span dir="ltr" style={{ fontSize: 11.5, color: '#666' }}>{app.createdAt}</span></td>
                  <td style={tdStyle}>
                    {app.status === 'pending' && <span style={vipBadgeStyle}>جديد ⏳</span>}
                    {app.status === 'under_review' && <span style={badgeCafeStyle}>قيد المراجعة</span>}
                    {app.status === 'approved' && <span style={activeBadgeStyle}>تم التفعيل ✓</span>}
                    {app.status === 'rejected' && <span style={suspendedBadgeStyle}>مرفوض</span>}
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                    {app.status === 'pending' || app.status === 'under_review' ? (
                      <div style={{ display: 'inline-flex', gap: 5 }}>
                        {app.status === 'pending' && (
                          <button type="button" onClick={() => handleQuickAction(app, 'under_review')} style={backBtnStyle}>
                            مراجعة
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setApprovingApp(app);
                            setMonthlyFee(app.proposedMonthlyFee ?? 1500);
                            setCommissionPercent((app.proposedCommissionBps ?? 300) / 100);
                            setFixedFee(app.proposedFixedFee ?? 2);
                            setDurationMonths(12);
                            setReviewNotes('');
                          }}
                          style={{ ...primaryCollectBtnStyle, padding: '5px 10px', fontSize: 11.5 }}
                        >
                          ✓ موافقة وتفعيل
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAction(app, 'rejected')}
                          style={{ ...backBtnStyle, color: '#dc2626', borderColor: '#fecaca' }}
                        >
                          ✕ رفض
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: 11.5, color: '#7c6858' }}>{app.reviewNotes || '—'}</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {approvingApp && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(20,12,8,0.55)', display: 'grid', placeItems: 'center', zIndex: 1200, padding: 16 }}
          onClick={() => setApprovingApp(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmApprove}
            style={{ background: '#fff', borderRadius: 16, padding: 22, width: '100%', maxWidth: 440, border: '1px solid #ebdcd0' }}
          >
            <h3 style={{ margin: '0 0 10px', fontSize: 16, color: '#166534' }}>✓ الموافقة وتفعيل عقد "{approvingApp.cafeNameAr}"</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                الاشتراك الشهري (ج.م)
                <input type="number" min={0} value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                نسبة عمولة المنصة (%)
                <input type="number" min={0} max={100} step="0.1" value={commissionPercent} onChange={(e) => setCommissionPercent(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                الرسم الثابت لكل أوردر (ج.م)
                <input type="number" min={0} step="0.5" value={fixedFee} onChange={(e) => setFixedFee(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                مدة العقد (شهور)
                <input type="number" min={1} max={36} value={durationMonths} onChange={(e) => setDurationMonths(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                ملاحظات التفعيل
                <input value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} placeholder="تمت مراجعة السجل التجاري والبطاقة الضريبية" style={sortSelectStyle} />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" onClick={() => setApprovingApp(null)} style={backBtnStyle}>إلغاء</button>
              <button type="submit" disabled={submitting} style={primaryCollectBtnStyle}>
                {submitting ? 'جاري التفعيل...' : 'اعتماد وتفعيل الكافيه'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
