import { useState } from 'react';
import { createPlatformArea, togglePlatformArea } from '../../utils/api.js';
import {
  sectionBoxStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  primaryCollectBtnStyle,
  backBtnStyle,
  sortSelectStyle,
  formatEGP
} from '../cafe-details/styles.js';

export default function AreasManagementPanel({ areas = [], onRefresh, onNotify }) {
  const [showAdd, setShowAdd] = useState(false);
  const [cityNameAr, setCityNameAr] = useState('');
  const [cityNameEn, setCityNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await createPlatformArea({ cityNameAr, cityNameEn, nameAr, nameEn });
      onNotify?.('تم إضافة المنطقة بنجاح.');
      setShowAdd(false);
      setCityNameAr('');
      setCityNameEn('');
      setNameAr('');
      setNameEn('');
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'فشل إضافة المنطقة', true);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(area) {
    try {
      await togglePlatformArea(area.id, !area.isActive);
      onNotify?.(`تم ${area.isActive ? 'تعطيل' : 'تفعيل'} منطقة "${area.nameAr}".`);
      onRefresh?.();
    } catch (err) {
      onNotify?.(err.message || 'فشل تحديث حالة المنطقة', true);
    }
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            🗺️ إدارة المدن والمناطق الجغرافية ({areas.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            تحكم في تفعيل المدن والمناطق للتوسع خارج كفر الشيخ وفلترة الكافيهات والأرباح حسب المنطقة.
          </p>
        </div>

        <button type="button" onClick={() => setShowAdd(true)} style={primaryCollectBtnStyle}>
          + إضافة مدينة / منطقة جديدة
        </button>
      </div>

      <div style={{ overflowX: 'auto', width: '100%' }}>
        <table style={{ ...tableStyle, minWidth: 680 }}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>المدينة</th>
              <th style={thStyle}>المنطقة</th>
              <th style={thStyle}>عدد الكافيهات</th>
              <th style={thStyle}>عدد الزبائن</th>
              <th style={thStyle}>مشتركو العروض</th>
              <th style={thStyle}>إجمالي المبيعات (GMV)</th>
              <th style={thStyle}>الحالة</th>
              <th style={{ ...thStyle, textAlign: 'center' }}>تحكم</th>
            </tr>
          </thead>
          <tbody>
            {areas.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '32px 0', color: '#8c7b6d' }}>
                  لا توجد مناطق مسجلة بعد.
                </td>
              </tr>
            ) : (
              areas.map((a) => (
                <tr key={a.id} style={trStyle}>
                  <td style={tdStyle}><strong>{a.cityNameAr}</strong></td>
                  <td style={tdStyle}>
                    <div><strong>{a.nameAr}</strong></div>
                    {a.nameEn && <div dir="ltr" style={{ fontSize: 11, color: '#8c7b6d', textAlign: 'right' }}>{a.nameEn}</div>}
                  </td>
                  <td style={tdStyle}><strong>{a.cafesCount || 0}</strong></td>
                  <td style={tdStyle}>{a.customersCount || 0}</td>
                  <td style={tdStyle}>
                    <strong style={{ color: '#b96d3c' }}>{a.subscribersCount || 0} عميل</strong>
                  </td>
                  <td style={tdStyle}><strong style={{ color: '#166534' }}>{formatEGP(a.totalSales || 0)} ج.م</strong></td>
                  <td style={tdStyle}>
                    {a.isActive ? <span style={activeBadgeStyle}>🟢 مفعلة</span> : <span style={suspendedBadgeStyle}>🔴 معطلة</span>}
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>
                    <button type="button" onClick={() => handleToggle(a)} style={backBtnStyle}>
                      {a.isActive ? 'إيقاف المنطقة' : 'تفعيل المنطقة'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(20,12,8,0.55)', display: 'grid', placeItems: 'center', zIndex: 1200, padding: 16 }}
          onClick={() => setShowAdd(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreate}
            style={{ background: '#fff', borderRadius: 16, padding: 22, width: '100%', maxWidth: 420, border: '1px solid #ebdcd0' }}
          >
            <h3 style={{ margin: '0 0 12px', fontSize: 16, color: '#251710' }}>🗺️ إضافة منطقة / مدينة جديدة</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                اسم المدينة (عربي)
                <input required placeholder="مثال: طنطا / المنصورة" value={cityNameAr} onChange={(e) => setCityNameAr(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                اسم المدينة (إنجليزي - اختياري)
                <input dir="ltr" placeholder="Tanta" value={cityNameEn} onChange={(e) => setCityNameEn(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                اسم المنطقة / الحي (عربي)
                <input required placeholder="مثال: شارع الاستاد" value={nameAr} onChange={(e) => setNameAr(e.target.value)} style={sortSelectStyle} />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                اسم المنطقة (إنجليزي - اختياري)
                <input dir="ltr" placeholder="El-Stad St" value={nameEn} onChange={(e) => setNameEn(e.target.value)} style={sortSelectStyle} />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" onClick={() => setShowAdd(false)} style={backBtnStyle}>إلغاء</button>
              <button type="submit" disabled={saving} style={primaryCollectBtnStyle}>
                {saving ? 'جاري الحفظ...' : 'حفظ المنطقة'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
