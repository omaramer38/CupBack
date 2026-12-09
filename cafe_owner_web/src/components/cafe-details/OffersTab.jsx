import {
  sectionBoxStyle,
  offerCardStyle,
  offerCodeBadgeStyle,
  offerStatsBoxStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  badgeCafeStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  formatEGP
} from './styles.js';

const SCOPE_LABELS = {
  entireMenu: 'كل المنيو',
  specificCategory: 'تصنيف محدد',
  specificProduct: 'صنف محدد',
  unspecified: 'عام'
};

const AUDIENCE_LABELS = {
  allCustomers: 'جميع الزبائن',
  newCustomers: 'العملاء الجدد',
  vipCustomers: 'عملاء VIP',
  unspecified: 'الكل'
};

export default function OffersTab({ offers = [], loyaltyPrograms = [], productDiscounts }) {
  const discountedProducts = (productDiscounts?.products || []).filter((p) => Number(p.discountAmount || 0) > 0);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Loyalty Programs from cafe_loyalty_programs */}
      <div style={sectionBoxStyle}>
        <div style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            🏆 برامج الولاء وبطاقات الأختام المعتمدة ({loyaltyPrograms.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            المصدر الموحّد لبطاقات الأختام ومكافآت العملاء لهذا الكافيه، مع التصفير الفوري للأختام عند الاستبدال.
          </p>
        </div>
        {loyaltyPrograms.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '18px 0', color: '#8c7b6d', fontSize: 12.5 }}>
            لم يُنشئ الكافيه برامج ولاء مخصصة بعد (يُستخدم البرنامج الافتراضي).
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            {loyaltyPrograms.map((prog) => (
              <div key={prog.id} style={offerCardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5, color: '#251710' }}>
                    {prog.isPrimary ? '⭐ ' : ''}{prog.title}
                  </div>
                  <span style={prog.status === 'active' ? activeBadgeStyle : suspendedBadgeStyle}>
                    {prog.status === 'active' ? 'نشط' : 'مجمّد'}
                  </span>
                </div>
                {prog.description && (
                  <p style={{ fontSize: 12, color: '#555', margin: '6px 0' }}>{prog.description}</p>
                )}
                <div style={offerStatsBoxStyle}>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>الدورة:</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#b96d3c' }}>
                      {Number(prog.requiredOrders || 6)} أكواب
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>نوع المكافأة:</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#251710' }}>
                      {prog.rewardType === 'percent_discount'
                        ? `خصم ${Number(prog.rewardValue || 0)}%`
                        : prog.rewardType === 'fixed_discount'
                          ? `خصم ${Number(prog.rewardValue || 0)} ج.م`
                          : 'مشروب مجاني'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>مؤهلون الآن / مستبدلة:</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#15803d' }}>
                      {Number(prog.unlockedAvailable || 0)} / {Number(prog.redeemedCount || 0)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={sectionBoxStyle}>
        <div style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            🏷️ عروض الكافيه وكوبونات الخصم ومعدلات الاستخدام الفعلية ({offers.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            عرض جميع العروض والكوبونات ونطاق تطبيقها وعدد مرات استخدامها الفعلي من الطلبات المكتملة.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
          {offers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d', gridColumn: '1 / -1' }}>
              لا توجد عروض مسجلة حالياً لهذا الكافيه.
            </div>
          ) : (
            offers.map((offer) => (
              <div key={offer.id || offer.code} style={offerCardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <span dir="ltr" style={offerCodeBadgeStyle}>{offer.code}</span>
                    <h4 style={{ margin: '8px 0 4px', fontSize: 15, color: '#251710', fontWeight: 800 }}>
                      {offer.title}
                    </h4>
                  </div>
                  {offer.isActive !== false ? (
                    <span style={activeBadgeStyle}>سارٍ في التطبيق</span>
                  ) : (
                    <span style={suspendedBadgeStyle}>متوقف</span>
                  )}
                </div>

                <p style={{ fontSize: 12, color: '#555', margin: '8px 0', lineHeight: 1.5 }}>
                  {offer.desc || 'عرض للزبائن عبر التطبيق.'}
                </p>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  <span style={badgeCafeStyle}>
                    النطاق: {SCOPE_LABELS[offer.scope] || offer.scope || 'عام'}
                    {offer.targetCategory ? ` (${offer.targetCategory})` : ''}
                    {offer.targetProductName ? ` (${offer.targetProductName})` : ''}
                  </span>
                  <span style={badgeCafeStyle}>
                    الفئة: {AUDIENCE_LABELS[offer.targetAudience] || 'الكل'}
                  </span>
                </div>

                <div style={offerStatsBoxStyle}>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>نوع الخصم:</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#b96d3c', marginTop: 1 }}>
                      {offer.discountType === 'percentage'
                        ? `خصم ${offer.discountValue}%`
                        : offer.discountType === 'fixed'
                          ? `خصم ${offer.discountValue} ج.م`
                          : 'كوب مجاني'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>الاستخدام الفعلي:</div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: '#15803d', marginTop: 1 }}>
                      {Number(offer.redemptionsCount || 0)} مرة
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: '#7c6858', fontWeight: 700 }}>إجمالي الخصم:</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#251710', marginTop: 1 }}>
                      {formatEGP(offer.totalSavings || 0)} ج.م
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Product-level Discounts Summary */}
      <div style={sectionBoxStyle}>
        <h3 style={{ margin: '0 0 6px', fontSize: 15, color: '#251710', fontWeight: 800 }}>
          📉 ملخص الخصومات المباشرة على المنتجات ({discountedProducts.length} صنف)
        </h3>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: '#7c6858' }}>
          إجمالي الخصومات المسجلة على مستوى الأصناف في الطلبات المكتملة:{' '}
          <strong style={{ color: '#dc2626' }}>{formatEGP(productDiscounts?.totals?.discountAmount || 0)} ج.م</strong>
        </p>
        {discountedProducts.length === 0 ? (
          <div style={{ color: '#8c7b6d', fontSize: 12.5, padding: '12px 0' }}>
            لا توجد خصومات مسجلة على أصناف محددة في الطلبات المكتملة.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr style={thRowStyle}>
                  <th style={thStyle}>الصنف</th>
                  <th style={thStyle}>وحدات بخصم</th>
                  <th style={thStyle}>وحدات بسعر كامل</th>
                  <th style={thStyle}>قيمة الخصم</th>
                  <th style={thStyle}>صافي المبيعات</th>
                </tr>
              </thead>
              <tbody>
                {discountedProducts.map((p) => (
                  <tr key={p.productId} style={trStyle}>
                    <td style={tdStyle}><strong>{p.name}</strong></td>
                    <td style={tdStyle}>{p.discountedUnits}</td>
                    <td style={tdStyle}>{p.fullPriceUnits}</td>
                    <td style={tdStyle}><strong style={{ color: '#dc2626' }}>{formatEGP(p.discountAmount)} ج.م</strong></td>
                    <td style={tdStyle}><strong style={{ color: '#15803d' }}>{formatEGP(p.netSales)} ج.م</strong></td>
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
