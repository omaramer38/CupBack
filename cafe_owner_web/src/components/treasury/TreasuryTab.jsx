import { useState, useMemo } from 'react';
import { reversePlatformPayment, generatePlatformMonthlyInvoices } from '../../utils/api.js';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  sortSelectStyle,
  backBtnStyle
} from '../cafe-details/styles.js';
import TreasuryKpiStrip from './TreasuryKpiStrip.jsx';
import TreasuryLedgerTable from './TreasuryLedgerTable.jsx';
import InvoicesLedgerTable from './InvoicesLedgerTable.jsx';
import ContractsLedgerTable from './ContractsLedgerTable.jsx';

export default function TreasuryTab({
  treasurySummary,
  invoices = [],
  payments = [],
  cafes = [],
  billingSubTab,
  setBillingSubTab,
  billingSearch,
  setBillingSearch,
  billingCafeFilter,
  setBillingCafeFilter,
  billingStatusFilter,
  setBillingStatusFilter,
  billingMonthFilter,
  setBillingMonthFilter,
  allocationFilter = 'ALL',
  setAllocationFilter,
  dateFrom = '',
  setDateFrom,
  dateTo = '',
  setDateTo,
  billingPage = 1,
  setBillingPage,
  totalCount = null,
  filteredInvoices = [],
  filteredPayments = [],
  filteredContracts = [],
  onSelectInvoice,
  onCollectInvoice,
  onCollectCafe,
  onViewReceipt,
  onEditContract,
  onRefreshData,
  onNotify
}) {
  const [reversingPayment, setReversingPayment] = useState(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [generatingInvoices, setGeneratingInvoices] = useState(false);

  async function handleGenerateMonthlyInvoices() {
    setGeneratingInvoices(true);
    try {
      const res = await generatePlatformMonthlyInvoices(billingMonthFilter || undefined);
      const count = res?.data?.generatedCount ?? 0;
      const monthLabel = res?.data?.month || '';
      if (count > 0) {
        onNotify?.(`تم إصدار ${count} فاتورة جديدة لشهر ${monthLabel} بنجاح.`);
        onRefreshData?.();
      } else {
        onNotify?.(`جميع الكافيهات النشطة لديها فواتير صادرة بالفعل لشهر ${monthLabel}.`);
      }
    } catch (err) {
      onNotify?.(err.message || 'تعذر إصدار الفواتير الشهرية', true);
    } finally {
      setGeneratingInvoices(false);
    }
  }

  const monthOptions = useMemo(() => {
    const opts = [];
    const now = new Date();
    const arMonths = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      opts.push({ value: val, label: `${arMonths[d.getMonth()]} ${d.getFullYear()}` });
    }
    return opts;
  }, []);

  const hasAnyFilter =
    Boolean(billingSearch) ||
    billingCafeFilter !== 'ALL' ||
    billingStatusFilter !== 'ALL' ||
    Boolean(billingMonthFilter) ||
    allocationFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  function resetAllFilters() {
    setBillingSearch('');
    setBillingCafeFilter('ALL');
    setBillingStatusFilter('ALL');
    setBillingMonthFilter('');
    setAllocationFilter?.('ALL');
    setDateFrom?.('');
    setDateTo?.('');
  }

  async function handleConfirmReverse(e) {
    e.preventDefault();
    if (!reversingPayment) return;
    setReversing(true);
    try {
      await reversePlatformPayment(reversingPayment.id, reversalReason);
      onNotify?.(`تم عكس سند القبض ${reversingPayment.receiptNumber} بنجاح وتحديث الخزينة.`);
      setReversingPayment(null);
      setReversalReason('');
      onRefreshData?.();
    } catch (err) {
      onNotify?.(err.message || 'فشل عكس السند', true);
    } finally {
      setReversing(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 18, minWidth: 0, maxWidth: '100%' }}>
      {/* 1. KPI Summary Strip */}
      <TreasuryKpiStrip treasurySummary={treasurySummary} invoices={invoices} payments={payments} />

      {/* 2. Sub-Navigation Tabs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #ede3da', paddingBottom: 10, flexWrap: 'wrap', gap: 10, minWidth: 0 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setBillingSubTab('invoices')}
            style={{
              padding: '8px 14px',
              borderRadius: 10,
              border: 'none',
              background: billingSubTab === 'invoices' ? '#251710' : '#f5eee6',
              color: billingSubTab === 'invoices' ? '#fff' : '#5d4838',
              fontWeight: 800,
              fontSize: 12.5,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span>📑</span> سجل الفواتير والمطالبات
            <span style={{ fontSize: 11, background: billingSubTab === 'invoices' ? '#b96d3c' : '#e6dacd', color: billingSubTab === 'invoices' ? '#fff' : '#3d2b20', padding: '1px 7px', borderRadius: 10 }}>
              {treasurySummary?.invoicesCount ?? filteredInvoices.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setBillingSubTab('treasury')}
            style={{
              padding: '8px 14px',
              borderRadius: 10,
              border: 'none',
              background: billingSubTab === 'treasury' ? '#251710' : '#f5eee6',
              color: billingSubTab === 'treasury' ? '#fff' : '#5d4838',
              fontWeight: 800,
              fontSize: 12.5,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span>💵</span> سجل الخزينة وسندات القبض
            <span style={{ fontSize: 11, background: billingSubTab === 'treasury' ? '#166534' : '#e6dacd', color: billingSubTab === 'treasury' ? '#fff' : '#3d2b20', padding: '1px 7px', borderRadius: 10 }}>
              {treasurySummary?.paymentsCount ?? filteredPayments.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setBillingSubTab('contracts')}
            style={{
              padding: '8px 14px',
              borderRadius: 10,
              border: 'none',
              background: billingSubTab === 'contracts' ? '#251710' : '#f5eee6',
              color: billingSubTab === 'contracts' ? '#fff' : '#5d4838',
              fontWeight: 800,
              fontSize: 12.5,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span>📜</span> عقود الكافيهات والشروط
            <span style={{ fontSize: 11, background: billingSubTab === 'contracts' ? '#b96d3c' : '#e6dacd', color: billingSubTab === 'contracts' ? '#fff' : '#3d2b20', padding: '1px 7px', borderRadius: 10 }}>
              {treasurySummary?.activeContractsCount ?? filteredContracts.length}
            </span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {billingSubTab === 'invoices' && (
            <button
              type="button"
              disabled={generatingInvoices}
              onClick={handleGenerateMonthlyInvoices}
              style={{
                ...backBtnStyle,
                background: '#251710',
                color: '#fff',
                borderColor: '#251710',
                opacity: generatingInvoices ? 0.65 : 1
              }}
              title="إصدار فواتير الشهر الحالي أو المختار للكافيهات التي لم تصدر لها فاتورة بعد"
            >
              {generatingInvoices ? '⏳ جاري الإصدار...' : '📄 إصدار فواتير الشهر'}
            </button>
          )}
          <div style={{ fontSize: 11.5, color: '#8c7662' }}>
            {billingSubTab === 'invoices' && 'مطالبات الاشتراك وعمولة الأوردرات الصادرة للكافيهات'}
            {billingSubTab === 'treasury' && 'حركة الإيداع النقدي الموثقة بسندات قبض رسمية'}
            {billingSubTab === 'contracts' && 'الشروط والنسب والمستحقات الحالية لكل كافيه'}
          </div>
        </div>
      </div>

      {/* 3. Search & Filters Control Bar */}
      <div style={{ ...sectionBoxStyle, padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder={
              billingSubTab === 'invoices'
                ? '🔍 بحث برقم الفاتورة (INV-) أو الكافيه...'
                : billingSubTab === 'treasury'
                  ? '🔍 بحث برقم الإيصال (REC-) أو الكافيه أو الملاحظات...'
                  : '🔍 بحث باسم الكافيه أو ملاحظات العقد...'
            }
            value={billingSearch}
            onChange={(e) => setBillingSearch(e.target.value)}
            style={{ ...tableSearchInputStyle, flex: '1 1 220px' }}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 700 }}>الكافيه:</span>
            <select value={billingCafeFilter} onChange={(e) => setBillingCafeFilter(e.target.value)} style={sortSelectStyle}>
              <option value="ALL">جميع الكافيهات ({cafes.length})</option>
              {cafes.map((c) => (
                <option key={c.id} value={c.id}>{c.nameAr || c.name}</option>
              ))}
            </select>
          </div>

          {billingSubTab === 'invoices' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 700 }}>الفترة:</span>
              <select value={billingMonthFilter} onChange={(e) => setBillingMonthFilter(e.target.value)} style={sortSelectStyle}>
                <option value="">كافة الفترات</option>
                {monthOptions.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          )}

          {billingSubTab === 'treasury' && (
            <>
              <select value={allocationFilter} onChange={(e) => setAllocationFilter?.(e.target.value)} style={sortSelectStyle}>
                <option value="ALL">كل البنود</option>
                <option value="ORDER_FEES">عمولة أوردرات</option>
                <option value="MONTHLY_RENT">اشتراك شهري</option>
                <option value="FULL_SETTLEMENT">تسوية شاملة</option>
                <option value="CUSTOM">دفعة مخصصة</option>
              </select>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom?.(e.target.value)} style={sortSelectStyle} title="من تاريخ" />
              <input type="date" value={dateTo} onChange={(e) => setDateTo?.(e.target.value)} style={sortSelectStyle} title="إلى تاريخ" />
            </>
          )}

          {hasAnyFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              style={{ ...backBtnStyle, color: '#b91c1c', background: '#fef2f2', borderColor: '#fecaca' }}
            >
              ✕ إعادة ضبط
            </button>
          )}
        </div>

        {billingSubTab === 'invoices' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid #f5ede6' }}>
            <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 700 }}>حالة السداد:</span>
            {[
              { key: 'ALL', label: 'الكل', count: treasurySummary?.invoicesCount ?? invoices.length },
              { key: 'ISSUED', label: 'قيد التحصيل ⏳', count: treasurySummary?.issuedInvoicesCount ?? invoices.filter((i) => i.status === 'ISSUED').length },
              { key: 'PARTIALLY_PAID', label: 'مدفوعة جزئياً ⚠️', count: treasurySummary?.partiallyPaidInvoicesCount ?? invoices.filter((i) => i.status === 'PARTIALLY_PAID').length },
              { key: 'OVERDUE', label: 'متأخرة 🚨', count: treasurySummary?.overdueInvoicesCount ?? invoices.filter((i) => i.status === 'OVERDUE').length },
              { key: 'PAID', label: 'مدفوعة بالكامل ✓', count: treasurySummary?.paidInvoicesCount ?? invoices.filter((i) => i.status === 'PAID').length }
            ].map((pill) => {
              const isActive = billingStatusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setBillingStatusFilter(pill.key)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 20,
                    border: isActive ? '1px solid #251710' : '1px solid #dccfc1',
                    background: isActive ? '#251710' : '#fff',
                    color: isActive ? '#fff' : '#6b5749',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5
                  }}
                >
                  <span>{pill.label}</span>
                  <span style={{ fontSize: 10.5, background: isActive ? '#b96d3c' : '#f0e6dc', color: isActive ? '#fff' : '#555', padding: '1px 6px', borderRadius: 10 }}>
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Active Sub-Tab Table */}
      {billingSubTab === 'invoices' && (
        <InvoicesLedgerTable
          invoices={filteredInvoices}
          totalInvoicesCount={treasurySummary?.invoicesCount ?? invoices.length}
          onSelectInvoice={onSelectInvoice}
          onCollectInvoice={onCollectInvoice}
        />
      )}

      {billingSubTab === 'treasury' && (
        <TreasuryLedgerTable
          payments={filteredPayments}
          onViewReceipt={onViewReceipt}
          onReversePayment={(p) => {
            setReversingPayment(p);
            setReversalReason('');
          }}
        />
      )}

      {billingSubTab === 'contracts' && (
        <ContractsLedgerTable contracts={filteredContracts} onEditContract={onEditContract} onCollectCafe={onCollectCafe} />
      )}

      {/* 20-per-page On-Demand Pagination Bar */}
      {setBillingPage && (() => {
        const totalPages = totalCount != null ? Math.max(1, Math.ceil(totalCount / 20)) : null;
        const hasNext = totalCount != null
          ? billingPage * 20 < totalCount
          : !(
              (billingSubTab === 'invoices' && invoices.length < 20) ||
              (billingSubTab === 'treasury' && payments.length < 20) ||
              (billingSubTab === 'contracts' && filteredContracts.length < 20)
            );
        return (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: '#faf6f2', borderRadius: 10, border: '1px solid #ebdcd0', fontSize: 12, color: '#5a4638' }}>
            <span>
              صفحة <strong>{billingPage}</strong>
              {totalPages ? ` من ${totalPages} (${totalCount} سجل)` : ' (عرض حتى 20 سجل)'}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                disabled={billingPage <= 1}
                onClick={() => setBillingPage(Math.max(1, billingPage - 1))}
                style={{ ...backBtnStyle, opacity: billingPage <= 1 ? 0.5 : 1, cursor: billingPage <= 1 ? 'not-allowed' : 'pointer' }}
              >
                السابق
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => setBillingPage(billingPage + 1)}
                style={{
                  ...backBtnStyle,
                  opacity: !hasNext ? 0.5 : 1,
                  cursor: !hasNext ? 'not-allowed' : 'pointer'
                }}
              >
                التالي (20 تالية)
              </button>
            </div>
          </div>
        );
      })()}

      {/* Reverse Payment Modal */}
      {reversingPayment && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(20,12,8,0.55)', display: 'grid', placeItems: 'center', zIndex: 1200, padding: 16 }}
          onClick={() => setReversingPayment(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmReverse}
            style={{ background: '#fff', borderRadius: 16, padding: 22, width: '100%', maxWidth: 420, border: '1px solid #ebdcd0' }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#dc2626' }}>↩️ عكس وإلغاء سند قبض</h3>
            <p style={{ margin: '0 0 12px', fontSize: 12.5, color: '#5a4638' }}>
              هل أنت متأكد من عكس السند <code dir="ltr">{reversingPayment.receiptNumber}</code> بقيمة{' '}
              <strong>{reversingPayment.amount} ج.م</strong> لكافيه <strong>{reversingPayment.cafeName}</strong>؟
              سيتم خصم المبلغ من إجمالي الخزينة وإرجاع حالة أي فاتورة مرتبطة به.
            </p>
            <label style={{ display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#5a4638' }}>
              سبب العكس (إلزامي للتدقيق):
              <input
                required
                placeholder="مثال: سند مكرر بالخطأ أو مبلغ غير صحيح"
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                style={sortSelectStyle}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" onClick={() => setReversingPayment(null)} style={backBtnStyle}>إلغاء</button>
              <button
                type="submit"
                disabled={reversing}
                style={{ ...backBtnStyle, background: '#dc2626', color: '#fff', borderColor: '#dc2626' }}
              >
                {reversing ? 'جاري العكس...' : 'تأكيد عكس السند'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
