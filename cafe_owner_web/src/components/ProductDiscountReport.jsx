import React, { useEffect, useState } from 'react';
import { getCafeDiscountAnalytics, getPlatformProductDiscountAnalytics } from '../utils/api.js';

const money = (value) => `${Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export function ProductDiscountReport({ cafeId, platform = false, range, from, to }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    setResult(null);
    const load = platform
      ? getPlatformProductDiscountAnalytics()
      : getCafeDiscountAnalytics(cafeId, { range, from, to });
    load.then((response) => { if (active) setResult(response.data); })
      .catch((cause) => { if (active) setError(cause.message || 'تعذر تحميل تقرير الخصومات'); });
    return () => { active = false; };
  }, [cafeId, platform, range, from, to]);

  return <section className="panel" style={{ padding: 18, margin: '14px 0' }}>
    <div className="panel-heading"><div><h2>تفصيل خصومات المنتجات وأثرها</h2><span>{platform ? 'ملخص جميع الكافيهات من الطلبات المكتملة' : 'مقارنة البيع بالخصم والبيع بالسعر الكامل والربح التقديري'}</span></div></div>
    {error && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
    {!result && !error && <p>جارٍ تحميل بيانات الخصومات…</p>}
    {result && <>
      <div className="stats-grid" style={{ marginTop: 14 }}>
        {[
          ['وحدات مباعة بخصم', result.totals.discountedUnits], ['وحدات بالسعر الكامل', result.totals.fullPriceUnits], ['وحدات بتكلفة مسجلة', result.totals.costTrackedUnits],
          ['قيمة الخصم', money(result.totals.discountAmount)], ['صافي المبيعات', money(result.totals.netSales)],
          ['تكلفة المنتجات', money(result.totals.productCost)], ['الربح الإجمالي التقديري', money(result.totals.grossProfit)],
        ].map(([label, value]) => <div className="stat-card" key={label}><div className="stat-top"><span>{label}</span></div><div className="stat-number" style={{ fontSize: 18 }}>{value}</div></div>)}
      </div>
      <div className="table-wrap"><table style={{ minWidth: 900 }}><thead><tr>
        {platform && <th>الكافيه</th>}<th>المنتج</th><th>وحدات بخصم</th><th>وحدات كاملة</th><th>قيمة السعر قبل الخصم</th><th>قيمة الخصومات</th><th>صافي البيع</th><th>التكلفة</th><th>الربح التقديري</th>
      </tr></thead><tbody>{result.products.map((row) => <tr key={`${row.cafeId || ''}:${row.productId}`}>
        {platform && <td>{row.cafeName || row.cafeId || '—'}</td>}<td>{row.name}</td><td>{row.discountedUnits}</td><td>{row.fullPriceUnits}</td><td>{money(row.grossListSales)}</td><td style={{ color: '#b91c1c' }}>{money(row.discountAmount)}</td><td>{money(row.netSales)}</td><td>{money(row.productCost)}</td><td>{money(row.grossProfit)}</td>
      </tr>)}{!result.products.length && <tr><td colSpan={platform ? 9 : 8}>لا توجد مبيعات مكتملة محفوظة للفترة الحالية.</td></tr>}</tbody></table></div>
      <small style={{ display: 'block', marginTop: 8, color: '#8b8178' }}>الربح = صافي سعر بيع المنتج بعد خصمه − تكلفته المحفوظة وقت الطلب. الطلبات الأقدم التي لا تحتوي لقطة تكلفة لا تدخل في الربح أو التكلفة. خصومات الطلب الإضافية تظهر منفصلة في الفاتورة، ولا ننسبها لمنتج بعينه.</small>
    </>}
  </section>;
}
