import {
  sectionBoxStyle,
  sectionHeadingStyle,
  infoRowStyle,
  infoLabelStyle,
  infoValStyle,
  subBoxStyle,
  badgeCafeStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  secondaryCollectBtnStyle,
  refreshBtnStyle,
  progressBarContainerStyle,
  progressBarFillStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  formatCommissionRate,
  formatEGP
} from './styles.js';

export default function OverviewTab({
  cafe,
  owner,
  activeContract,
  totalRemainingDue,
  storageUsage,
  suspensions = [],
  onCollect,
  onEditContract,
  onEditOwner
}) {
  const storageMb = Number(storageUsage?.totalMb ?? 0);
  const quotaMb = Number(storageUsage?.quotaMb ?? 100);
  const storagePercent = Math.min(100, Math.round((storageMb / (quotaMb || 100)) * 100));
  const monthlyFee = activeContract ? Number(activeContract.monthlyFee ?? 0) : null;
  const fixedFee = activeContract ? Number(activeContract.fixedFeePerOrder ?? 0) : null;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
      {/* Card A: Cafe Profile & Owner Account */}
      <div style={sectionBoxStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h3 style={sectionHeadingStyle}>🏢 بيانات الكافيه وحساب المالك</h3>
          {owner && (
            <button onClick={onEditOwner} style={refreshBtnStyle}>
              🔑 إدارة حساب المالك
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>اسم الكافيه بالعربي:</span>
            <strong style={infoValStyle}>{cafe.nameAr}</strong>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>اسم الكافيه بالإنجليزية:</span>
            <strong dir="ltr" style={infoValStyle}>{cafe.nameEn || '—'}</strong>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>الفئة والتصنيف:</span>
            <span style={badgeCafeStyle}>{cafe.category || '—'}</span>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>العنوان والفرع:</span>
            <span style={infoValStyle}>{cafe.location || '—'}</span>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>هاتف الكافيه:</span>
            <span style={infoValStyle}><code dir="ltr">{cafe.phone || '—'}</code></span>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>حساب مالك الكافيه:</span>
            <span style={infoValStyle}>
              {owner ? (
                <span>
                  <strong>{owner.displayName || 'صاحب الكافيه'}</strong>{' '}
                  (<span dir="ltr">{owner.phone}</span>){' '}
                  {owner.isActive === false && <span style={suspendedBadgeStyle}>معطل</span>}
                </span>
              ) : (
                <span style={{ color: '#8c7b6d' }}>لا يوجد حساب مالك مسجل</span>
              )}
            </span>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>حالة الكافيه في المنصة:</span>
            <span>
              {cafe.isSuspended ? (
                <span style={suspendedBadgeStyle}>🛑 موقوف إدارياً (لا يظهر للطلب)</span>
              ) : (
                <span style={activeBadgeStyle}>🟢 نشط ومفعل في المنصة</span>
              )}
            </span>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>أختام مكافأة الولاء:</span>
            <strong style={infoValStyle}>{cafe.requiredOrdersForReward ?? 5} أكواب</strong>
          </div>
          <div style={infoRowStyle}>
            <span style={infoLabelStyle}>رصيد دائن مقدم للكافيه:</span>
            <strong style={{ color: '#15803d', fontSize: 13 }}>{formatEGP(cafe.creditBalance)} ج.م</strong>
          </div>
        </div>
      </div>

      {/* Card B: Contract & Financial Terms */}
      <div style={sectionBoxStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={sectionHeadingStyle}>📜 شروط العقد والأسعار الحالية</h3>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={onEditContract} style={refreshBtnStyle}>✏️ تعديل العقد</button>
            <button onClick={() => onCollect(cafe)} style={secondaryCollectBtnStyle}>💵 تحصيل مستحقات</button>
          </div>
        </div>
        {!activeContract ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: '#8c7b6d', fontSize: 13 }}>
            لا يوجد عقد مسجل لهذا الكافيه حالياً.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>الاشتراك والإيجار الشهري:</span>
              <strong style={{ color: '#15803d', fontSize: 14 }}>
                {monthlyFee > 0 ? `${formatEGP(monthlyFee)} ج.م / شهر` : '0 ج.م (بدون اشتراك شهري)'}
              </strong>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>نسبة عمولة المنصة من المبيعات:</span>
              <strong style={{ color: '#b96d3c', fontSize: 14 }}>
                {formatCommissionRate(activeContract)}
              </strong>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>الرسم الثابت لكل أوردر:</span>
              <strong style={infoValStyle}>
                {fixedFee} ج.م / طلب
              </strong>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>يوم دورة الفوترة:</span>
              <span style={infoValStyle}>يوم {activeContract.billingCycleDay ?? 1} من كل شهر</span>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>فترة سريان العقد:</span>
              <span style={infoValStyle}>
                {activeContract.effectiveFrom || '—'} إلى {activeContract.effectiveTo || 'مفتوح ومستمر'}
              </span>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>إجمالي المبالغ المستحقة بالفواتير:</span>
              <strong style={{ color: totalRemainingDue > 0 ? '#dc2626' : '#15803d', fontSize: 14 }}>
                {totalRemainingDue > 0 ? `${formatEGP(totalRemainingDue)} ج.م مستحقة` : '0 ج.م (مسدد بالكامل ✓)'}
              </strong>
            </div>
            <div style={infoRowStyle}>
              <span style={infoLabelStyle}>ملاحظات العقد:</span>
              <span style={{ fontSize: 11.5, color: '#7c6858' }}>{activeContract.notes || '—'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Card C: Visual Identity & Storage Breakdown */}
      <div style={{ ...sectionBoxStyle, gridColumn: '1 / -1' }}>
        <h3 style={sectionHeadingStyle}>🎨 الهوية البصرية واستهلاك الوسائط (تقديري)</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginTop: 14 }}>
          <div style={subBoxStyle}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#7c6858', marginBottom: 10 }}>لون وهوية الكافيه في التطبيق</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: cafe.brandColor || '#b96d3c', border: '2px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }} />
              <div>
                <div dir="ltr" style={{ fontWeight: 800, fontSize: 13, color: '#251710' }}>{cafe.brandColor || '#b96d3c'}</div>
                <div style={{ fontSize: 11, color: '#8c7b6d' }}>خط التطبيق: {cafe.brandFont || 'Cairo'}</div>
              </div>
            </div>
          </div>

          <div style={subBoxStyle}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#7c6858', marginBottom: 6 }}>تفصيل الوسائط المسجلة</div>
            <div style={{ fontSize: 11.5, color: '#251710', lineHeight: 1.8 }}>
              <div>📸 صور المنتجات: <strong>{storageUsage?.productImagesCount ?? 0} صورة</strong></div>
              <div>🖼️ صور المعرض والأستوديو: <strong>{storageUsage?.galleryCount ?? 0} صور</strong></div>
              <div>🏷️ الشعار والغلاف: <strong>{storageUsage?.brandingImagesCount ?? 0} ملف</strong></div>
            </div>
          </div>

          <div style={subBoxStyle}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#7c6858', marginBottom: 6 }}>باقة الاستضافة السحابية</div>
            <div style={{ fontSize: 16, fontWeight: 900, color: '#251710' }}>
              {storageMb} MB <span style={{ fontSize: 11, fontWeight: 600, color: '#7c6858' }}>من {quotaMb} MB</span>
            </div>
            <div style={{ ...progressBarContainerStyle, margin: '8px 0 4px' }}>
              <div style={{ ...progressBarFillStyle, width: `${storagePercent}%`, background: storagePercent > 80 ? '#dc2626' : '#b96d3c' }} />
            </div>
            <div style={{ fontSize: 10.5, color: '#15803d', fontWeight: 700 }}>
              متاح: {Math.max(0, quotaMb - storageMb).toFixed(2)} MB تخزين متبقي
            </div>
          </div>
        </div>
      </div>

      {/* Card D: Suspension Audit Log */}
      <div style={{ ...sectionBoxStyle, gridColumn: '1 / -1' }}>
        <h3 style={sectionHeadingStyle}>🛡️ سجل الإيقاف الإداري وإعادة التفعيل ({suspensions.length})</h3>
        {suspensions.length === 0 ? (
          <div style={{ padding: '18px 0 4px', color: '#8c7b6d', fontSize: 12.5 }}>
            سجل الكافيه نظيف — لم يتم إيقافه إدارياً من قبل.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            <table style={tableStyle}>
              <thead>
                <tr style={thRowStyle}>
                  <th style={thStyle}>الحالة</th>
                  <th style={thStyle}>السبب</th>
                  <th style={thStyle}>تاريخ الإيقاف</th>
                  <th style={thStyle}>تاريخ الرفع</th>
                </tr>
              </thead>
              <tbody>
                {suspensions.map((s) => (
                  <tr key={s.id} style={trStyle}>
                    <td style={tdStyle}>
                      {s.liftedAt ? (
                        <span style={activeBadgeStyle}>تم الرفع</span>
                      ) : (
                        <span style={suspendedBadgeStyle}>ساري حالياً</span>
                      )}
                    </td>
                    <td style={tdStyle}>{s.reason || '—'}</td>
                    <td style={tdStyle}><code dir="ltr">{s.suspendedAt || '—'}</code></td>
                    <td style={tdStyle}><code dir="ltr">{s.liftedAt || '—'}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
