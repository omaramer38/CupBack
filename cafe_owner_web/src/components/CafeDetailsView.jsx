import { useState } from 'react';
import { subTabsNavStyle, subTabBtnStyle } from './cafe-details/styles.js';
import CafeHeader from './cafe-details/CafeHeader.jsx';
import CafeKpiStrip from './cafe-details/CafeKpiStrip.jsx';
import OverviewTab from './cafe-details/OverviewTab.jsx';
import ProductsTab from './cafe-details/ProductsTab.jsx';
import OffersTab from './cafe-details/OffersTab.jsx';
import OrdersTab from './cafe-details/OrdersTab.jsx';
import CustomersTab from './cafe-details/CustomersTab.jsx';
import InvoicesTab from './cafe-details/InvoicesTab.jsx';
import MonthlyTab from './cafe-details/MonthlyTab.jsx';
import ReviewsTab from './cafe-details/ReviewsTab.jsx';
import {
  EditCafeProfileModal,
  EditContractModal,
  EditOwnerModal
} from './cafe-details/CafeEditModals.jsx';

export default function CafeDetailsView({
  cafeDive,
  onClose,
  onCollect,
  onSuspend,
  onReactivate,
  onDelete,
  onRefresh
}) {
  const {
    cafe = {},
    products = [],
    contracts = [],
    invoices = [],
    payments = [],
    customers = [],
    customersTotalCount = null,
    offers = [],
    loyaltyPrograms = [],
    orders = [],
    productDiscounts = null,
    suspensions = [],
    storageUsage = {},
    monthlyEarnings = [],
    trend = {},
    reviews = [],
    owner = null,
    dateRange = {}
  } = cafeDive || {};

  const [activeSubTab, setActiveSubTab] = useState('overview');
  const [dateFrom, setDateFrom] = useState(dateRange?.from || '');
  const [dateTo, setDateTo] = useState(dateRange?.to || '');
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showEditContract, setShowEditContract] = useState(false);
  const [showEditOwner, setShowEditOwner] = useState(false);

  const reviewsCount = Number(cafe.reviewsCount ?? reviews.length);
  const averageRating = Number(cafe.rating || 0);
  const activeContract = contracts[0] || cafe.contract || null;
  const totalSales = Number(cafe.totalSales || 0);
  const platformRevenue = Number(cafe.platformRevenue || 0);
  const netCafeProfit = Math.max(0, totalSales - platformRevenue);
  const totalInvoicedDue = invoices.reduce((sum, inv) => sum + Number(inv.totalDue || 0), 0);
  const totalInvoicedPaid = invoices.reduce((sum, inv) => sum + Number(inv.paid || 0), 0);
  const totalRemainingDue = Math.max(0, totalInvoicedDue - totalInvoicedPaid);
  const vipCustomersCount = Number(
    cafe.vipCustomersCount ?? customers.filter((c) => (c.segment || '').includes('VIP')).length
  );
  const totalCustomersCount = Number(customersTotalCount ?? cafe.customersCount ?? customers.length);

  const refreshWithCurrentRange = () => onRefresh({ from: dateFrom, to: dateTo });

  return (
    <div dir="rtl" style={{ display: 'grid', gap: 20, minWidth: 0, maxWidth: '100%' }}>
      <CafeHeader
        cafe={cafe}
        reviewsCount={reviewsCount}
        averageRating={averageRating}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        onApplyDateRange={() => onRefresh({ from: dateFrom, to: dateTo })}
        onResetDateRange={() => {
          setDateFrom('');
          setDateTo('');
          onRefresh({});
        }}
        onClose={onClose}
        onCollect={onCollect}
        onEditProfile={() => setShowEditProfile(true)}
        onSuspend={onSuspend}
        onReactivate={onReactivate}
        onRefresh={refreshWithCurrentRange}
        onDelete={onDelete}
      />

      <CafeKpiStrip
        cafe={cafe}
        activeContract={activeContract}
        trend={trend}
        totalSales={totalSales}
        platformRevenue={platformRevenue}
        netCafeProfit={netCafeProfit}
        totalRemainingDue={totalRemainingDue}
        totalCustomersCount={totalCustomersCount}
        vipCustomersCount={vipCustomersCount}
        storageUsage={storageUsage}
      />

      <div style={subTabsNavStyle}>
        <button onClick={() => setActiveSubTab('overview')} style={subTabBtnStyle(activeSubTab === 'overview')}>
          📌 نظرة شاملة وبيانات الكافيه
        </button>
        <button onClick={() => setActiveSubTab('orders')} style={subTabBtnStyle(activeSubTab === 'orders')}>
          🧾 الطلبات ({orders.length})
        </button>
        <button onClick={() => setActiveSubTab('products')} style={subTabBtnStyle(activeSubTab === 'products')}>
          ☕ الأصناف المعروضة ({products.length})
        </button>
        <button onClick={() => setActiveSubTab('offers')} style={subTabBtnStyle(activeSubTab === 'offers')}>
          🏷️ العروض والخصومات ({offers.length})
        </button>
        <button onClick={() => setActiveSubTab('customers')} style={subTabBtnStyle(activeSubTab === 'customers')}>
          👥 زبائن الكافيه ({totalCustomersCount})
        </button>
        <button onClick={() => setActiveSubTab('invoices')} style={subTabBtnStyle(activeSubTab === 'invoices')}>
          📑 الفواتير والتحصيل ({invoices.length})
        </button>
        <button onClick={() => setActiveSubTab('monthly')} style={subTabBtnStyle(activeSubTab === 'monthly')}>
          📊 أرباح الشهور والنمو
        </button>
        <button onClick={() => setActiveSubTab('reviews')} style={subTabBtnStyle(activeSubTab === 'reviews')}>
          💬 تقييمات الزبائن ({reviewsCount})
        </button>
      </div>

      {activeSubTab === 'overview' && (
        <OverviewTab
          cafe={cafe}
          owner={owner}
          activeContract={activeContract}
          totalRemainingDue={totalRemainingDue}
          storageUsage={storageUsage}
          suspensions={suspensions}
          onCollect={onCollect}
          onEditContract={() => setShowEditContract(true)}
          onEditOwner={() => setShowEditOwner(true)}
        />
      )}

      {activeSubTab === 'orders' && <OrdersTab cafe={cafe} orders={orders} />}

      {activeSubTab === 'products' && (
        <ProductsTab
          cafe={cafe}
          products={products}
          activeContract={activeContract}
          productDiscounts={productDiscounts}
        />
      )}

      {activeSubTab === 'offers' && (
        <OffersTab offers={offers} loyaltyPrograms={loyaltyPrograms} productDiscounts={productDiscounts} />
      )}

      {activeSubTab === 'customers' && (
        <CustomersTab
          cafe={cafe}
          customers={customers}
          totalCount={totalCustomersCount}
          vipCustomersCount={vipCustomersCount}
        />
      )}

      {activeSubTab === 'invoices' && (
        <InvoicesTab
          cafe={cafe}
          invoices={invoices}
          payments={payments}
          onCollect={onCollect}
        />
      )}

      {activeSubTab === 'monthly' && <MonthlyTab monthlyEarnings={monthlyEarnings} />}

      {activeSubTab === 'reviews' && (
        <ReviewsTab
          cafeId={cafe.id}
          reviews={reviews}
          reviewsCount={reviewsCount}
          averageRating={averageRating}
          onRefresh={onRefresh}
        />
      )}

      {showEditProfile && (
        <EditCafeProfileModal
          cafe={cafe}
          onClose={() => setShowEditProfile(false)}
          onSaved={refreshWithCurrentRange}
        />
      )}

      {showEditContract && (
        <EditContractModal
          cafeId={cafe.id}
          contract={activeContract}
          onClose={() => setShowEditContract(false)}
          onSaved={refreshWithCurrentRange}
        />
      )}

      {showEditOwner && owner && (
        <EditOwnerModal
          cafeId={cafe.id}
          owner={owner}
          onClose={() => setShowEditOwner(false)}
          onSaved={refreshWithCurrentRange}
        />
      )}
    </div>
  );
}
