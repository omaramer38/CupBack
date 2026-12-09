/**
 * Professional Excel (.xls) and Universal CSV (.csv) Export Engine
 * Designed for CupBack Cafe Owner Platform
 * Compliant with Microsoft Excel (Windows & Mac), Google Sheets, and Apple Numbers.
 */

const escapeHtml = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const exportCustomersToExcel = (list = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    lang = 'ar',
    filterLabel = 'الكل'
  } = options;

  const isAr = lang === 'ar';
  // S2 Security: escape user-controlled values before injecting into HTML template
  const safeCafeName = escapeHtml(cafeName);
  const safeBranchName = escapeHtml(branchName);
  const safeFilterLabel = escapeHtml(filterLabel);
  const getSpent = (c) => Number(c.totalSpent ?? (typeof c.spent === 'number' ? c.spent : parseFloat(String(c.spent || '0').replace(/[^0-9.]/g, ''))) ?? 0) || 0;
  const totalSpent = list.reduce((sum, c) => sum + getSpent(c), 0);
  const totalOrders = list.reduce((sum, c) => sum + (Number(c.orders) || 0), 0);
  const vipCount = list.filter((c) => c.segmentKey === 'vip').length;
  const avgSpent = list.length ? Math.round(totalSpent / list.length) : 0;
  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const rowsHtml = list.map((c, idx) => {
    const isEven = idx % 2 === 0;
    const bg = isEven ? '#FFFFFF' : '#FAF6F0';

    let badgeBg = '#F3F4F6';
    let badgeColor = '#374151';
    let badgeBorder = '#D1D5DB';

    if (c.segmentKey === 'vip') {
      badgeBg = '#FEF3C7';
      badgeColor = '#92400E';
      badgeBorder = '#F59E0B';
    } else if (c.segmentKey === 'new') {
      badgeBg = '#ECFDF5';
      badgeColor = '#065F46';
      badgeBorder = '#10B981';
    } else if (c.segmentKey === 'returning') {
      badgeBg = '#EFF6FF';
      badgeColor = '#1E40AF';
      badgeBorder = '#3B82F6';
    } else if (c.segmentKey === 'at_risk') {
      badgeBg = '#FEF2F2';
      badgeColor = '#991B1B';
      badgeBorder = '#EF4444';
    }

    const hasDiscount = c.discount && c.discount !== 'لا يوجد' && c.discount !== 'None';

    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 11pt; color: #2D1C12;">${escapeHtml(c.name)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10.5pt; color: #4A3B32;">${escapeHtml(c.nameEn || '—')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: center; mso-number-format: '\\@'; font-family: monospace; font-size: 10.5pt; color: #2D1C12; direction: ltr;">${escapeHtml(c.phone)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center;">
          <span style="background-color: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder}; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 9.5pt;">${escapeHtml(c.segment)}</span>
        </td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-weight: bold; font-size: 10.5pt; color: #2D1C12; mso-number-format: '\\#\\,\\#\\#0';">${Number(c.orders) || 0}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #166534; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${getSpent(c).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10.5pt; color: #3E2B20;">${escapeHtml(c.fav || c.favoriteItem || '—')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10pt; font-weight: ${hasDiscount ? 'bold' : 'normal'}; color: ${hasDiscount ? '#15803d' : '#8C7B6F'};">${escapeHtml(c.discount || 'لا يوجد')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #5D493A;">${escapeHtml(c.memberSince || '—')}</td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'دليل عملاء مقهى الزيتون' : 'Customers Directory'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <!-- Header Banner -->
        <tr>
          <th colspan="10" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 50px; vertical-align: middle; border: 1px solid #1A0E08;">
            ☕ ${safeCafeName} · ${isAr ? 'تقرير وتحليلات العملاء المعتمد' : 'Official Customer CRM Analytics'} (CupBack Platform)
          </th>
        </tr>
        <tr>
          <td colspan="10" style="background-color: #3E2718; color: #F7F4EF; font-size: 10.5pt; text-align: center; height: 28px; vertical-align: middle; border: 1px solid #1A0E08;">
            ${isAr ? `تاريخ الاستخراج: ${exportDate} · الفرع: ${safeBranchName} · نطاق التقرير: ${safeFilterLabel}` : `Export Date: ${exportDate} · Branch: ${safeBranchName} · Scope: ${safeFilterLabel}`}
          </td>
        </tr>
        <tr><td colspan="10" style="height: 12px; background: #FFFFFF; border: none;"></td></tr>

        <!-- KPI Executive Summary Boxes -->
        <tr>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'إجمالي العملاء المشمولين' : 'Included Customers'}
          </td>
          <td colspan="3" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'إجمالي المبيعات التراكمية' : 'Total Cumulative Revenue'}
          </td>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'عملاء VIP الدائمون' : 'VIP Regulars'}
          </td>
          <td colspan="3" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'متوسط إنفاق العميل (LTV)' : 'Average Customer LTV'}
          </td>
        </tr>
        <tr>
          <td colspan="2" style="background-color: #FFF8F2; color: #2D1C12; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${list.length} ${isAr ? 'عميل' : 'patrons'}
          </td>
          <td colspan="3" style="background-color: #FFF8F2; color: #166534; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${totalSpent.toLocaleString('en-US')} ج.م
          </td>
          <td colspan="2" style="background-color: #FFF8F2; color: #B45309; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${vipCount} ${isAr ? 'عميل' : 'patrons'}
          </td>
          <td colspan="3" style="background-color: #FFF8F2; color: #2D1C12; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${avgSpent.toLocaleString('en-US')} ج.م
          </td>
        </tr>
        <tr><td colspan="10" style="height: 14px; background: #FFFFFF; border: none;"></td></tr>

        <!-- Table Columns -->
        <thead>
          <tr style="height: 38px;">
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 50px;">${isAr ? 'م' : '#'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 150px;">${isAr ? 'اسم العميل' : 'Customer Name'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'الاسم بالإنجليزية' : 'English Name'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'رقم الهاتف' : 'Phone Number'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'تصنيف الشريحة' : 'Segment Category'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 90px;">${isAr ? 'الطلبات' : 'Orders'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'إجمالي المشتريات' : 'Total Spent'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 170px;">${isAr ? 'المشروب المفضل' : 'Favorite Drink'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'الخصم / المكافأة النشطة' : 'Active Perk'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 100px;">${isAr ? 'تاريخ العضوية' : 'Member Since'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background-color: #2D1C12; color: #FFFFFF; font-weight: bold; font-size: 11pt; height: 38px;">
            <td colspan="5" style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: right;">${isAr ? 'المجموع الإجمالي للعملاء المشمولين:' : 'Grand Total for Included Customers:'}</td>
            <td style="border: 1px solid #1A0E08; padding: 8px 10px; text-align: center; color: #F7F4EF;">${totalOrders} ${isAr ? 'طلب' : 'orders'}</td>
            <td style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: right; color: #4ADE80;">${totalSpent.toLocaleString('en-US')} ج.م</td>
            <td colspan="3" style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: center; font-size: 9.5pt; color: #D1BBA7;">CupBack Platform CRM</td>
          </tr>
        </tfoot>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_customers_executive_${new Date().toISOString().slice(0, 10)}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportCustomersToCSV = (list = [], options = {}) => {
  const { lang = 'ar' } = options;
  const isAr = lang === 'ar';

  const headers = isAr
    ? ['م', 'كود العميل', 'اسم العميل', 'الاسم بالإنجليزية', 'رقم الهاتف', 'تصنيف الشريحة', 'عدد الطلبات', 'إجمالي الإنفاق (ج.م)', 'المشروب المفضل', 'الخصم النشط', 'تاريخ الانضمام']
    : ['No', 'Customer_ID', 'Customer_Name', 'Name_English', 'Phone', 'Segment', 'Total_Orders', 'Total_Spent_EGP', 'Favorite_Drink', 'Active_Discount', 'Member_Since'];

  const rows = list.map((c, idx) => {
    const spentVal = Number(c.totalSpent ?? (typeof c.spent === 'number' ? c.spent : parseFloat(String(c.spent || '0').replace(/[^0-9.]/g, ''))) ?? 0) || 0;
    return [
      idx + 1,
      sanitizeCsvCell(c.id),
      sanitizeCsvCell(c.name || ''),
      sanitizeCsvCell(c.nameEn || ''),
      sanitizeCsvCell(c.phone || ''),
      sanitizeCsvCell(c.segment || ''),
      Number(c.orders) || 0,
      spentVal,
      sanitizeCsvCell(c.fav || c.favoriteItem || ''),
      sanitizeCsvCell(c.discount || (isAr ? 'لا يوجد' : 'None')),
      sanitizeCsvCell(c.memberSince || '—'),
    ].join(',');
  });

  // CRITICAL FIX: \uFEFFsep=,\r\n instructs Excel to split on commas regardless of Windows locale, preventing Column A squashing!
  const csvContent = '\uFEFFsep=,\r\n' + headers.join(',') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_customers_directory_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Safe CSV Formula Injection sanitizer (CWE-1236 Prevention)
export const sanitizeCsvCell = (val) => {
  if (val === null || val === undefined) return '""';
  let str = String(val);
  // Neutralize CSV Formula Injection triggers (=, +, -, @, tab, newline)
  if (/^[=+@-|\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

export const exportSalesToExcel = (salesData = {}, options = {}) => {
  const {
    cafeName = '',
    branchName = '',
    range = '',
    lang = 'ar',
    generatedBy = '',
  } = options;

  const isAr = lang === 'ar';
  const safeCafeName = escapeHtml(cafeName || 'CupBack');
  const safeBranchName = escapeHtml(branchName);
  const safeRange = escapeHtml(range);
  const safeGeneratedBy = escapeHtml(generatedBy);
  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const {
    summary = {
      gross: 0,
      discounts: 0,
      net: 0,
      ordersCount: 0,
      avgOrder: 0,
      cashTotal: 0,
      digitalTotal: 0,
      cashCount: 0,
      digitalCount: 0,
    },
    topProducts = [],
    transactions = [],
  } = salesData;

  const numFormat = (n) => Number(n || 0).toLocaleString(isAr ? 'ar-EG' : 'en-US');
  const currencySuffix = isAr ? ' ج.م' : ' EGP';

  // Build Top Products rows
  const topProductsHtml = topProducts && topProducts.length > 0 ? `
    <tr><td colspan="6" style="height: 16px; background: #FFFFFF; border: none;"></td></tr>
    <tr>
      <th colspan="6" style="background-color: #4A3222; color: #FFFFFF; font-size: 11pt; font-weight: bold; padding: 8px 12px; text-align: ${isAr ? 'right' : 'left'};">
        🏆 ${isAr ? 'الأصناف الأكثر طلباً ومبيعاً خلال الفترة' : 'Top Performing Menu Items for Period'}
      </th>
    </tr>
    <tr style="background-color: #EBDCD0; color: #4A3222; font-weight: bold; font-size: 9.5pt; text-align: center;">
      <td style="border: 1px solid #D1BBA7; padding: 6px;">#</td>
      <td colspan="2" style="border: 1px solid #D1BBA7; padding: 6px; text-align: ${isAr ? 'right' : 'left'};">${isAr ? 'اسم الصنف' : 'Item Name'}</td>
      <td style="border: 1px solid #D1BBA7; padding: 6px;">${isAr ? 'التصنيف' : 'Category'}</td>
      <td style="border: 1px solid #D1BBA7; padding: 6px;">${isAr ? 'الكمية المباعة' : 'Units Sold'}</td>
      <td style="border: 1px solid #D1BBA7; padding: 6px; text-align: right;">${isAr ? 'إجمالي المبيعات' : 'Revenue'}</td>
    </tr>
    ${topProducts.map((p, idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? '#FFFFFF' : '#FAF6F0'}; font-size: 9pt;">
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center; font-weight: bold;">${idx + 1}</td>
        <td colspan="2" style="border: 1px solid #E5D5C5; padding: 6px; font-weight: 600; text-align: ${isAr ? 'right' : 'left'};">${escapeHtml(isAr ? p.name : (p.nameEn || p.name))}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center;">${escapeHtml(p.category || '-')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center; font-weight: bold;">${numFormat(p.quantity || p.count || 0)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: right; font-weight: bold; color: #2D1C12;">${numFormat(p.revenue || 0)}${currencySuffix}</td>
      </tr>
    `).join('')}
  ` : '';

  // Build Transactions rows
  const transactionsHtml = transactions && transactions.length > 0 ? `
    <tr><td colspan="6" style="height: 16px; background: #FFFFFF; border: none;"></td></tr>
    <tr>
      <th colspan="6" style="background-color: #2D1C12; color: #FFFFFF; font-size: 11pt; font-weight: bold; padding: 8px 12px; text-align: ${isAr ? 'right' : 'left'};">
        📋 ${isAr ? `سجل فواتير وعمليات المبيعات (${transactions.length} عملية)` : `Sales Transactions Log (${transactions.length} orders)`}
      </th>
    </tr>
    <tr style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 9.5pt; text-align: center;">
      <td style="border: 1px solid #8C4D24; padding: 6px;">${isAr ? 'رقم الطلب' : 'Order ID'}</td>
      <td style="border: 1px solid #8C4D24; padding: 6px;">${isAr ? 'التوقيت' : 'Time'}</td>
      <td style="border: 1px solid #8C4D24; padding: 6px; text-align: ${isAr ? 'right' : 'left'};">${isAr ? 'العميل' : 'Customer'}</td>
      <td style="border: 1px solid #8C4D24; padding: 6px;">${isAr ? 'طريقة التحصيل' : 'Payment'}</td>
      <td style="border: 1px solid #8C4D24; padding: 6px; text-align: right;">${isAr ? 'المبلغ' : 'Amount'}</td>
      <td style="border: 1px solid #8C4D24; padding: 6px;">${isAr ? 'الحالة' : 'Status'}</td>
    </tr>
    ${transactions.map((tx, idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? '#FFFFFF' : '#FAF6F0'}; font-size: 9pt;">
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center; font-weight: bold; color: #B96D3C;">${escapeHtml(tx.id)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center;">${escapeHtml(isAr ? (tx.time || tx.date) : (tx.timeEn || tx.date))}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; font-weight: 600; text-align: ${isAr ? 'right' : 'left'};">${escapeHtml(isAr ? tx.customer : (tx.customerEn || tx.customer))}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center;">${tx.paymentMethod === 'cash' ? (isAr ? '💵 نقدي' : 'Cash') : (isAr ? '💳 إلكتروني' : 'Digital')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: right; font-weight: bold; color: #166534;">${numFormat(tx.net ?? tx.amount ?? 0)}${currencySuffix}</td>
        <td style="border: 1px solid #E5D5C5; padding: 6px; text-align: center; color: ${tx.state === 'rejected' ? '#B91C1C' : '#166534'}; font-weight: 600;">${escapeHtml(isAr ? (['done', 'completed'].includes(String(tx.status || tx.state || '').toLowerCase()) ? 'مكتمل' : tx.status) : (tx.state || tx.status))}</td>
      </tr>
    `).join('')}
  ` : '';

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'تقرير المبيعات والتشغيل' : 'Sales Report'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <th colspan="6" style="background-color: #2D1C12; color: #FFFFFF; font-size: 15pt; font-weight: bold; text-align: center; height: 50px; vertical-align: middle;">
            ☕ ${safeCafeName} · ${isAr ? 'تقرير المبيعات والأداء المالي والتشغيلي' : 'Sales & Operational Performance Report'}
          </th>
        </tr>
        <tr>
          <td colspan="6" style="background-color: #3E2718; color: #F7F4EF; font-size: 10pt; text-align: center; height: 28px;">
            ${safeBranchName ? `${safeBranchName} · ` : ''}${isAr ? `الفترة: ${safeRange}` : `Period: ${safeRange}`} · ${isAr ? `تاريخ التصدير: ${exportDate}` : `Exported: ${exportDate}`}${safeGeneratedBy ? ` · ${isAr ? `المسؤول: ${safeGeneratedBy}` : `By: ${safeGeneratedBy}`}` : ''}
          </td>
        </tr>
        <tr><td colspan="6" style="height: 12px; background: #FFFFFF; border: none;"></td></tr>
        
        <!-- KPI Row 1: Titles -->
        <tr>
          <td style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 9.5pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'إجمالي المبيعات' : 'Gross Sales'}
          </td>
          <td style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 9.5pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'صافي المبيعات' : 'Net Sales'}
          </td>
          <td style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 9.5pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'عدد الطلبات المكتملة' : 'Completed Orders'}
          </td>
          <td style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 9.5pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'متوسط قيمة الطلب' : 'Avg Order Value'}
          </td>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 9.5pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'الخصومات والعروض المطبقة' : 'Discounts & Offers'}
          </td>
        </tr>
        
        <!-- KPI Row 2: Values -->
        <tr>
          <td style="background-color: #FFF8F2; color: #B96D3C; font-weight: bold; font-size: 13pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${numFormat(summary.gross)}${currencySuffix}
          </td>
          <td style="background-color: #FFF8F2; color: #166534; font-weight: bold; font-size: 13pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${numFormat(summary.net)}${currencySuffix}
          </td>
          <td style="background-color: #FFF8F2; color: #1E40AF; font-weight: bold; font-size: 13pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${numFormat(summary.ordersCount)} ${isAr ? 'طلب' : 'orders'}
          </td>
          <td style="background-color: #FFF8F2; color: #6D28D9; font-weight: bold; font-size: 13pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${numFormat(summary.avgOrder)}${currencySuffix}
          </td>
          <td colspan="2" style="background-color: #FFF8F2; color: #B91C1C; font-weight: bold; font-size: 13pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            −${numFormat(summary.discounts)}${currencySuffix}
          </td>
        </tr>
        
        <tr><td colspan="6" style="height: 14px; background: #FFFFFF; border: none;"></td></tr>
        
        <!-- Payment Breakdown Header -->
        <thead>
          <tr style="height: 34px;">
            <th colspan="2" style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; text-align: ${isAr ? 'right' : 'left'}; border: 1px solid #8C4D24; padding: 0 10px;">${isAr ? 'طريقة التحصيل وتفاصيل البند المالي' : 'Payment Method & Description'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'النوع' : 'Channel'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'عدد العمليات' : 'Count'}</th>
            <th colspan="2" style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; text-align: right; border: 1px solid #8C4D24; padding: 0 10px;">${isAr ? 'القيمة الإجمالية (ج.م)' : 'Total (EGP)'}</th>
          </tr>
        </thead>
        <tbody>
          <tr style="background-color: #FFFFFF;">
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold;">${isAr ? 'طلبات نقدية (كاش الصالة والبار)' : 'Cash Orders (Floor & Counter)'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center;">${isAr ? 'نقدي في الفرع' : 'In-store Cash'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center; font-weight: bold;">${numFormat(summary.cashCount || 0)}</td>
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #2D1C12;">${numFormat(summary.cashTotal)}${currencySuffix}</td>
          </tr>
          <tr style="background-color: #FAF6F0;">
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold;">${isAr ? 'طلبات مدفوعة إلكترونياً (تطبيق CupBack ومحافظ)' : 'Digital App Orders (CupBack App & Wallets)'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center;">${isAr ? 'محفظة / فيزا' : 'Digital / Card'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center; font-weight: bold;">${numFormat(summary.digitalCount || 0)}</td>
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #166534;">${numFormat(summary.digitalTotal)}${currencySuffix}</td>
          </tr>
          <tr style="background-color: #FFFFFF;">
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold; color: #B91C1C;">${isAr ? 'إجمالي الخصومات والعروض الترويجية' : 'Promotional Discounts & Geofencing Perks'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center;">${isAr ? 'أكواد وعروض قرب' : 'Vouchers & Geofence'}</td>
            <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: center; font-weight: bold;">—</td>
            <td colspan="2" style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #B91C1C;">−${numFormat(summary.discounts)}${currencySuffix}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr style="background-color: #2D1C12; color: #FFFFFF; font-weight: bold; height: 38px;">
            <td colspan="4" style="border: 1px solid #1A0E08; padding: 9px 12px; text-align: ${isAr ? 'right' : 'left'}; font-size: 11pt;">${isAr ? 'صافي المبيعات والإيراد الفعلي المحقق للفترة:' : 'Net Realized Sales for Period:'}</td>
            <td colspan="2" style="border: 1px solid #1A0E08; padding: 9px 12px; text-align: right; color: #4ADE80; font-size: 13pt;">${numFormat(summary.net)}${currencySuffix}</td>
          </tr>
        </tfoot>

        ${topProductsHtml}
        ${transactionsHtml}
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeRangeFile = String(range || 'report').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '_');
  link.setAttribute('download', `cupback_sales_executive_${safeRangeFile}_${new Date().toISOString().slice(0, 10)}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportSalesToCSV = (salesData = {}, options = {}) => {
  const {
    cafeName = '',
    branchName = '',
    range = '',
    lang = 'ar',
  } = options;

  const isAr = lang === 'ar';
  const {
    summary = {
      gross: 0,
      discounts: 0,
      net: 0,
      ordersCount: 0,
      avgOrder: 0,
      cashTotal: 0,
      digitalTotal: 0,
      cashCount: 0,
      digitalCount: 0,
    },
    topProducts = [],
    transactions = [],
  } = salesData;

  const lines = [
    sanitizeCsvCell(isAr ? `تقرير المبيعات والتشغيل المالي — ${cafeName}` : `Sales & Revenue Performance Report — ${cafeName}`),
    sanitizeCsvCell(isAr ? `الفرع: ${branchName} | الفترة: ${range} | تاريخ التقرير: ${new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}` : `Branch: ${branchName} | Period: ${range} | Date: ${new Date().toLocaleDateString('en-US')}`),
    '',
    isAr ? '"المؤشر التنفيذي","القيمة (ج.م)","ملاحظات"' : '"Executive KPI","Value (EGP)","Notes"',
    [sanitizeCsvCell(isAr ? 'إجمالي المبيعات' : 'Gross Sales'), summary.gross, sanitizeCsvCell(isAr ? 'قبل الخصومات' : 'Gross Total')].join(','),
    [sanitizeCsvCell(isAr ? 'الخصومات والعروض' : 'Discounts & Offers'), -summary.discounts, sanitizeCsvCell(isAr ? 'خصومات مطبقة للعملاء' : 'Applied Discounts')].join(','),
    [sanitizeCsvCell(isAr ? 'صافي المبيعات' : 'Net Sales'), summary.net, sanitizeCsvCell(isAr ? 'الصافي الفعلي المحقق' : 'Net Realized')].join(','),
    [sanitizeCsvCell(isAr ? 'عدد الطلبات المكتملة' : 'Total Orders'), summary.ordersCount, sanitizeCsvCell(isAr ? 'طلب مكتمل' : 'Completed')].join(','),
    [sanitizeCsvCell(isAr ? 'متوسط قيمة الطلب' : 'Average Order Value'), summary.avgOrder, sanitizeCsvCell(isAr ? 'ج.م لكل طلب' : 'EGP / order')].join(','),
    '',
    isAr ? '"طريقة التحصيل","عدد العمليات","المبلغ الإجمالي (ج.م)","النسبة من الإيراد"' : '"Payment Method","Count","Total (EGP)","Share %"',
    [sanitizeCsvCell(isAr ? 'طلبات نقدية (كاش الصالة والبار)' : 'Cash Orders'), summary.cashCount || 0, summary.cashTotal, `${summary.gross > 0 ? Math.round((summary.cashTotal / summary.gross) * 100) : 0}%`].join(','),
    [sanitizeCsvCell(isAr ? 'طلبات إلكترونية (تطبيق CupBack ومحافظ)' : 'Digital / Wallet'), summary.digitalCount || 0, summary.digitalTotal, `${summary.gross > 0 ? Math.round((summary.digitalTotal / summary.gross) * 100) : 0}%`].join(','),
    '',
  ];

  if (topProducts && topProducts.length > 0) {
    lines.push(isAr ? '"الصنف","الفئة","الكمية المباعة","إجمالي المبيعات (ج.م)","النسبة"' : '"Item","Category","Units Sold","Total Sales (EGP)","Share %"');
    topProducts.forEach((p) => {
      lines.push([
        sanitizeCsvCell(isAr ? p.name : (p.nameEn || p.name)),
        sanitizeCsvCell(p.category || ''),
        p.quantity || p.count || 0,
        p.revenue || 0,
        `${p.share || 0}%`,
      ].join(','));
    });
    lines.push('');
  }

  if (transactions && transactions.length > 0) {
    lines.push(isAr ? '"رقم الطلب","التاريخ والتوقيت","اسم العميل","الأصناف","طريقة الدفع","القيمة (ج.م)","الخصم","الصافي","الحالة"' : '"Order ID","Date & Time","Customer","Items","Payment Method","Gross (EGP)","Discount","Net","Status"');
    transactions.forEach((tx) => {
      lines.push([
        sanitizeCsvCell(tx.id),
        sanitizeCsvCell(isAr ? (tx.time || tx.date) : (tx.timeEn || tx.date)),
        sanitizeCsvCell(isAr ? tx.customer : (tx.customerEn || tx.customer)),
        sanitizeCsvCell(isAr ? tx.items : (tx.itemsEn || tx.items)),
        sanitizeCsvCell(tx.paymentMethod === 'cash' ? (isAr ? 'نقدي' : 'Cash') : (isAr ? 'إلكتروني' : 'Digital')),
        tx.amount || 0,
        tx.discount || 0,
        tx.net ?? ((tx.amount || 0) - (tx.discount || 0)),
        sanitizeCsvCell(isAr ? (['done', 'completed'].includes(String(tx.status || tx.state || '').toLowerCase()) ? 'مكتمل' : tx.status) : (tx.state || tx.status)),
      ].join(','));
    });
  }

  const csvContent = '\uFEFFsep=,\r\n' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeRange = range.replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '_');
  link.setAttribute('download', `cupback_sales_report_${safeRange}_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportOrdersToExcel = (ordersList = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    periodLabel = 'طلبات اليوم',
    lang = 'ar'
  } = options;

  const isAr = lang === 'ar';
  const totalAmount = ordersList.reduce((sum, o) => {
    const num = typeof o.amount === 'number' ? o.amount : (parseInt(String(o.total || '0').replace(/[^0-9]/g, ''), 10) || 0);
    return sum + num;
  }, 0);

  const completedCount = ordersList.filter((o) => o.state === 'done' || o.status === 'مكتمل').length;
  const preparingCount = ordersList.filter((o) => o.state === 'preparing' || o.status === 'قيد التحضير').length;
  const newCount = ordersList.filter((o) => o.state === 'new' || o.status === 'طلب جديد').length;
  const avgOrder = ordersList.length ? Math.round(totalAmount / ordersList.length) : 0;

  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const stateMap = {
    new: { label: isAr ? 'طلب جديد' : 'New Order', bg: '#FEF3C7', color: '#92400E', border: '#F59E0B' },
    preparing: { label: isAr ? 'قيد التحضير بالبار' : 'Preparing', bg: '#EFF6FF', color: '#1E40AF', border: '#3B82F6' },
    ready: { label: isAr ? 'جاهز للاستلام' : 'Ready', bg: '#F5F3FF', color: '#5B21B6', border: '#8B5CF6' },
    done: { label: isAr ? 'مكتمل ومستلم' : 'Completed', bg: '#ECFDF5', color: '#065F46', border: '#10B981' },
    rejected: { label: isAr ? 'مرفوض' : 'Rejected', bg: '#FEF2F2', color: '#991B1B', border: '#EF4444' }
  };

  const rowsHtml = ordersList.map((o, idx) => {
    const isEven = idx % 2 === 0;
    const bg = isEven ? '#FFFFFF' : '#FAF6F0';
    const st = stateMap[o.state] || { label: o.status || (isAr ? 'مكتمل' : 'Completed'), bg: '#F3F4F6', color: '#374151', border: '#D1D5DB' };
    const amountVal = typeof o.amount === 'number' ? o.amount : (parseInt(String(o.total || '0').replace(/[^0-9]/g, ''), 10) || 0);
    const customerDisplay = isAr ? o.customer : (o.customerEn || o.customer);
    const itemsDisplay = isAr ? o.items : (o.itemsEn || o.items);
    const timeDisplay = isAr ? o.time : (o.timeEn || o.time);

    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-family: monospace; font-size: 11pt; color: #B96D3C; text-align: center;">${o.id}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 11pt; color: #2D1C12;">${customerDisplay}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10.5pt; color: #4A3B32;">${o.customerEn || '—'}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 14px; font-size: 10.5pt; color: #2D1C12; font-weight: 500;">${itemsDisplay}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #166534; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${amountVal.toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10pt; color: #68574C; text-align: center;">${timeDisplay}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center;">
          <span style="background-color: ${st.bg}; color: ${st.color}; border: 1px solid ${st.border}; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 9.5pt;">${st.label}</span>
        </td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #5D493A;">${o.paymentMethod || (isAr ? 'كاش في الكافيه' : 'Cash')}</td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'سجل طلبات مقهى الزيتون' : 'Orders Registry'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <!-- Header Banner -->
        <tr>
          <th colspan="9" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 50px; vertical-align: middle; border: 1px solid #1A0E08;">
            ☕ ${cafeName} · ${isAr ? 'سجل وكشف الطلبات المباشرة المعتمد' : 'Live Orders & Kitchen Registry'} (CupBack Platform)
          </th>
        </tr>
        <tr>
          <td colspan="9" style="background-color: #3E2718; color: #F7F4EF; font-size: 10.5pt; text-align: center; height: 28px; vertical-align: middle; border: 1px solid #1A0E08;">
            ${isAr ? `تاريخ التقرير: ${exportDate} · الفرع: ${branchName} · نطاق الفلترة: ${periodLabel}` : `Report Date: ${exportDate} · Branch: ${branchName} · Period Filter: ${periodLabel}`}
          </td>
        </tr>
        <tr><td colspan="9" style="height: 12px; background: #FFFFFF; border: none;"></td></tr>

        <!-- KPI Executive Summary Boxes -->
        <tr>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'عدد الطلبات المشمولة' : 'Included Orders'}
          </td>
          <td colspan="3" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'إجمالي المبيعات' : 'Total Revenue'}
          </td>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'الطلبات المكتملة' : 'Completed Orders'}
          </td>
          <td colspan="2" style="background-color: #EBDCD0; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">
            ${isAr ? 'متوسط قيمة الطلب' : 'Average Order'}
          </td>
        </tr>
        <tr>
          <td colspan="2" style="background-color: #FFF8F2; color: #2D1C12; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${ordersList.length} ${isAr ? 'طلب' : 'orders'}
          </td>
          <td colspan="3" style="background-color: #FFF8F2; color: #166534; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${totalAmount.toLocaleString('en-US')} ج.م
          </td>
          <td colspan="2" style="background-color: #FFF8F2; color: #1E40AF; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${completedCount} ${isAr ? 'طلب مكتمل' : 'completed'}
          </td>
          <td colspan="2" style="background-color: #FFF8F2; color: #B45309; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 38px;">
            ${avgOrder.toLocaleString('en-US')} ج.م
          </td>
        </tr>
        <tr><td colspan="9" style="height: 14px; background: #FFFFFF; border: none;"></td></tr>

        <!-- Table Columns -->
        <thead>
          <tr style="height: 38px;">
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 45px;">${isAr ? 'م' : '#'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 100px;">${isAr ? 'رقم الطلب' : 'Order ID'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 140px;">${isAr ? 'اسم العميل' : 'Customer Name'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 130px;">${isAr ? 'الاسم بالإنجليزية' : 'English Name'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 240px;">${isAr ? 'الأصناف والكميات' : 'Ordered Items'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 130px;">${isAr ? 'قيمة الطلب' : 'Amount'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 120px;">${isAr ? 'توقيت الطلب' : 'Order Time'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 130px;">${isAr ? 'حالة الطلب' : 'Status'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24; width: 110px;">${isAr ? 'طريقة الدفع' : 'Payment'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background-color: #2D1C12; color: #FFFFFF; font-weight: bold; font-size: 11pt; height: 38px;">
            <td colspan="5" style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: right;">${isAr ? 'المجموع الإجمالي للطلبات المعروضة:' : 'Grand Total for Orders:'}</td>
            <td style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: right; color: #4ADE80; font-size: 12pt;">${totalAmount.toLocaleString('en-US')} ج.م</td>
            <td colspan="3" style="border: 1px solid #1A0E08; padding: 8px 12px; text-align: center; font-size: 9.5pt; color: #D1BBA7;">CupBack Kitchen & Orders System</td>
          </tr>
        </tfoot>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_orders_report_${new Date().toISOString().slice(0, 10)}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportOrdersToCSV = (ordersList = [], options = {}) => {
  const { lang = 'ar' } = options;
  const isAr = lang === 'ar';

  const headers = isAr
    ? ['م', 'رقم الطلب', 'اسم العميل', 'الاسم بالإنجليزية', 'الأصناف والكميات', 'قيمة الطلب (ج.م)', 'توقيت الطلب', 'حالة الطلب', 'طريقة الدفع']
    : ['No', 'Order_ID', 'Customer_Name', 'Name_English', 'Items', 'Amount_EGP', 'Time', 'Status', 'Payment'];

  const rows = ordersList.map((o, idx) => {
    const amountVal = typeof o.amount === 'number' ? o.amount : (parseInt(String(o.total || '0').replace(/[^0-9]/g, ''), 10) || 0);
    return [
      idx + 1,
      `"${o.id}"`,
      `"${(o.customer || '').replace(/"/g, '""')}"`,
      `"${(o.customerEn || '').replace(/"/g, '""')}"`,
      `"${(o.items || '').replace(/"/g, '""')}"`,
      amountVal,
      `"${(o.time || '').replace(/"/g, '""')}"`,
      `"${(o.status || o.state || '').replace(/"/g, '""')}"`,
      `"${(o.paymentMethod || (isAr ? 'كاش في الكافيه' : 'Cash')).replace(/"/g, '""')}"`,
    ].join(',');
  });

  // sep=, header tells Excel to cleanly separate columns on comma
  const csvContent = '\uFEFFsep=,\r\n' + headers.join(',') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_orders_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportOffersToExcel = (offersList = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    lang = 'ar',
    filterLabel = 'الكل'
  } = options;

  const isAr = lang === 'ar';
  const totalUses = offersList.reduce((sum, o) => sum + (Number(o.uses) || 0), 0);
  const totalRevenue = offersList.reduce((sum, o) => sum + (Number(o.revenue) || 0), 0);
  const totalSavings = offersList.reduce((sum, o) => sum + (Number(o.savings) || 0), 0);
  const activeCount = offersList.filter((o) => o.status === 'active').length;
  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const statusLabels = {
    active: { ar: 'نشط', en: 'Active', bg: '#ECFDF5', color: '#065F46', border: '#10B981' },
    paused: { ar: 'موقوف', en: 'Paused', bg: '#FEF3C7', color: '#92400E', border: '#F59E0B' },
    draft: { ar: 'مسودة', en: 'Draft', bg: '#F3F4F6', color: '#374151', border: '#D1D5DB' },
  };

  const rowsHtml = offersList.map((o, idx) => {
    const isEven = idx % 2 === 0;
    const bg = isEven ? '#FFFFFF' : '#FAF6F0';
    const st = statusLabels[o.status] || statusLabels.draft;
    const usesText = o.maxUses ? `${o.uses} / ${o.maxUses}` : `${o.uses} / ${isAr ? 'غير محدود' : 'Unlimited'}`;

    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 11pt; color: #2D1C12;">${isAr ? o.title : (o.titleEn || o.title)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-family: monospace; font-weight: bold; font-size: 10.5pt; color: #7C3AED;">${o.code || '—'}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-weight: bold; font-size: 10.5pt; color: #B96D3C;">${isAr ? o.valueLabel : (o.valueLabelEn || o.valueLabel)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #4A3B32;">${isAr ? o.tag : (o.tagEn || o.tag)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #2D1C12;">${usesText}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #166534; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${(o.revenue || 0).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #92400E; font-size: 10.5pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${(o.savings || 0).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center;">
          <span style="background-color: ${st.bg}; color: ${st.color}; border: 1px solid ${st.border}; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 9.5pt;">${isAr ? st.ar : st.en}</span>
        </td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'تقرير العروض والخصومات' : 'Offers & Discounts'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <td colspan="9" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 46px; border: 1px solid #2D1C12;">
            ☕ CupBack — ${cafeName} (${branchName})
          </td>
        </tr>
        <tr>
          <td colspan="9" style="background-color: #4A3222; color: #F7F4EF; font-size: 11.5pt; text-align: center; height: 30px; border: 1px solid #4A3222;">
            ${isAr ? `تقرير أداء العروض والخصومات — التصفية: ${filterLabel} — تاريخ التصدير: ${exportDate}` : `Offers & Discounts Performance Report — Filter: ${filterLabel} — Exported: ${exportDate}`}
          </td>
        </tr>
        <tr><td colspan="9" style="height: 12px; background: #FFFFFF; border: none;"></td></tr>
        <tr>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">${isAr ? 'العروض النشطة' : 'Active Offers'}</td>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">${isAr ? 'إجمالي الاستخدامات' : 'Total Redemptions'}</td>
          <td colspan="3" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">${isAr ? 'مبيعات من العروض' : 'Offer-Driven Revenue'}</td>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; font-size: 10pt; text-align: center; border: 1px solid #D1BBA7; height: 26px;">${isAr ? 'توفير للعملاء' : 'Customer Savings'}</td>
        </tr>
        <tr>
          <td colspan="2" style="background-color: #FFF8F2; color: #2D1C12; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 36px;">${activeCount} / ${offersList.length}</td>
          <td colspan="2" style="background-color: #FFF8F2; color: #1E40AF; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 36px;">${totalUses.toLocaleString('en-US')}</td>
          <td colspan="3" style="background-color: #FFF8F2; color: #166534; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 36px;">${totalRevenue.toLocaleString('en-US')} ج.م</td>
          <td colspan="2" style="background-color: #FFF8F2; color: #B45309; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 36px;">${totalSavings.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr><td colspan="9" style="height: 14px; background: #FFFFFF; border: none;"></td></tr>
        <thead>
          <tr style="height: 36px;">
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'م' : '#'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'عنوان العرض' : 'Offer Title'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'كود الخصم' : 'Promo Code'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'قيمة العرض' : 'Discount Value'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'الشريحة المستهدفة' : 'Target Segment'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'الاستخدامات' : 'Redemptions'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'المبيعات المحققة' : 'Revenue'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'التوفير' : 'Savings'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; font-size: 11pt; text-align: center; border: 1px solid #8C4D24;">${isAr ? 'الحالة' : 'Status'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_offers_report_${new Date().toISOString().slice(0, 10)}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportOffersToCSV = (offersList = [], options = {}) => {
  const { lang = 'ar' } = options;
  const isAr = lang === 'ar';

  const headers = isAr
    ? ['م', 'عنوان العرض', 'كود الخصم', 'قيمة العرض', 'الشريحة', 'الاستخدامات', 'الحد الأقصى', 'المبيعات (ج.م)', 'التوفير (ج.م)', 'الحالة']
    : ['No', 'Offer_Title', 'Promo_Code', 'Discount_Value', 'Segment', 'Uses', 'Max_Uses', 'Revenue_EGP', 'Savings_EGP', 'Status'];

  const rows = offersList.map((o, idx) => [
    idx + 1,
    `"${((isAr ? o.title : o.titleEn || o.title) || '').replace(/"/g, '""')}"`,
    `"${o.code || ''}"`,
    `"${((isAr ? o.valueLabel : o.valueLabelEn || o.valueLabel) || '').replace(/"/g, '""')}"`,
    `"${((isAr ? o.tag : o.tagEn || o.tag) || '').replace(/"/g, '""')}"`,
    Number(o.uses) || 0,
    o.maxUses ? Number(o.maxUses) : (isAr ? 'غير محدود' : 'Unlimited'),
    Number(o.revenue) || 0,
    Number(o.savings) || 0,
    `"${o.status || 'draft'}"`,
  ].join(','));

  const csvContent = '\uFEFFsep=,\r\n' + headers.join(',') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_offers_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportStaffToExcel = (staffList = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    lang = 'ar',
    filterLabel = 'الكل',
    permLabels = {},
  } = options;

  const isAr = lang === 'ar';
  const activeCount = staffList.filter((s) => s.status === 'active').length;
  const suspendedCount = staffList.filter((s) => s.status === 'suspended').length;
  const invitedCount = staffList.filter((s) => s.status === 'invited').length;
  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const statusStyles = {
    active: { ar: 'نشط', en: 'Active', bg: '#ECFDF5', color: '#065F46', border: '#10B981' },
    invited: { ar: 'دعوة معلقة', en: 'Invited', bg: '#EFF6FF', color: '#1E40AF', border: '#3B82F6' },
    suspended: { ar: 'موقوف', en: 'Suspended', bg: '#FEF2F2', color: '#991B1B', border: '#EF4444' },
  };

  const rowsHtml = staffList.map((m, idx) => {
    const bg = idx % 2 === 0 ? '#FFFFFF' : '#FAF6F0';
    const st = statusStyles[m.status] || statusStyles.active;
    const permsText = (m.permissions || []).map((k) => permLabels[k] || k).join(' · ') || '—';
    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 11pt; color: #2D1C12;">${isAr ? m.name : (m.nameEn || m.name)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-weight: bold; color: #754426;">${isAr ? m.roleLabel : (m.roleLabelEn || m.roleLabel)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; mso-number-format: '\\@'; font-family: monospace; direction: ltr;">${m.phone || '—'}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 9.5pt; color: #4A3B32;">${permsText}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center;">
          <span style="background-color: ${st.bg}; color: ${st.color}; border: 1px solid ${st.border}; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 9.5pt;">${isAr ? st.ar : st.en}</span>
        </td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #5D493A;">${isAr ? m.lastActivity : (m.lastActivityEn || m.lastActivity)}</td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'فريق العمل والصلاحيات' : 'Staff & Permissions'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <td colspan="7" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 46px; border: 1px solid #2D1C12;">
            ☕ CupBack — ${cafeName} (${branchName})
          </td>
        </tr>
        <tr>
          <td colspan="7" style="background-color: #4A3222; color: #F7F4EF; font-size: 11.5pt; text-align: center; height: 30px; border: 1px solid #4A3222;">
            ${isAr ? `كشف الموظفين والصلاحيات (RBAC) — التصفية: ${filterLabel} — ${exportDate}` : `Staff & Permissions Registry — Filter: ${filterLabel} — ${exportDate}`}
          </td>
        </tr>
        <tr><td colspan="7" style="height: 12px; background: #FFFFFF; border: none;"></td></tr>
        <tr>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; text-align: center; border: 1px solid #D1BBA7;">${isAr ? 'إجمالي الفريق' : 'Total Staff'}</td>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; text-align: center; border: 1px solid #D1BBA7;">${isAr ? 'نشطون' : 'Active'}</td>
          <td colspan="2" style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; text-align: center; border: 1px solid #D1BBA7;">${isAr ? 'دعوات معلقة' : 'Invited'}</td>
          <td style="background-color: #F3ECE3; color: #5D493A; font-weight: bold; text-align: center; border: 1px solid #D1BBA7;">${isAr ? 'موقوفون' : 'Suspended'}</td>
        </tr>
        <tr>
          <td colspan="2" style="background-color: #FFF8F2; color: #2D1C12; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 34px;">${staffList.length}</td>
          <td colspan="2" style="background-color: #FFF8F2; color: #166534; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 34px;">${activeCount}</td>
          <td colspan="2" style="background-color: #FFF8F2; color: #1E40AF; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 34px;">${invitedCount}</td>
          <td style="background-color: #FFF8F2; color: #991B1B; font-weight: bold; font-size: 14pt; text-align: center; border: 1px solid #D1BBA7; height: 34px;">${suspendedCount}</td>
        </tr>
        <tr><td colspan="7" style="height: 14px; background: #FFFFFF; border: none;"></td></tr>
        <thead>
          <tr style="height: 36px;">
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'م' : '#'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'الموظف' : 'Employee'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'الدور' : 'Role'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'الهاتف' : 'Phone'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'الصلاحيات المسندة' : 'Assigned Permissions'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'الحالة' : 'Status'}</th>
            <th style="background-color: #B96D3C; color: #FFFFFF; font-weight: bold; border: 1px solid #8C4D24;">${isAr ? 'آخر نشاط' : 'Last Activity'}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_staff_permissions_${new Date().toISOString().slice(0, 10)}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportStaffToCSV = (staffList = [], options = {}) => {
  const { lang = 'ar', permLabels = {} } = options;
  const isAr = lang === 'ar';

  const headers = isAr
    ? ['م', 'الموظف', 'الدور', 'الهاتف', 'البريد', 'الصلاحيات', 'الحالة', 'آخر نشاط']
    : ['No', 'Employee', 'Role', 'Phone', 'Email', 'Permissions', 'Status', 'Last_Activity'];

  const rows = staffList.map((m, idx) => [
    idx + 1,
    `"${((isAr ? m.name : m.nameEn || m.name) || '').replace(/"/g, '""')}"`,
    `"${((isAr ? m.roleLabel : m.roleLabelEn || m.roleLabel) || '').replace(/"/g, '""')}"`,
    `"${m.phone || ''}"`,
    `"${m.email || ''}"`,
    `"${(m.permissions || []).map((k) => permLabels[k] || k).join(' | ').replace(/"/g, '""')}"`,
    `"${m.status || 'active'}"`,
    `"${((isAr ? m.lastActivity : m.lastActivityEn || m.lastActivity) || '').replace(/"/g, '""')}"`,
  ].join(','));

  const csvContent = '\uFEFFsep=,\r\n' + headers.join(',') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_staff_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportPayrollToExcel = (payrollData = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    month = 'نوفمبر ٢٠٢٦',
    lang = 'ar',
  } = options;

  const isAr = lang === 'ar';
  const totalSalary = payrollData.reduce((sum, p) => sum + (Number(p.salary) || 0), 0);
  const totalPaid = payrollData.reduce((sum, p) => sum + (Number(p.paid) || 0), 0);
  const totalRemaining = totalSalary - totalPaid;
  const fullyPaidCount = payrollData.filter((p) => (p.paid || 0) >= (p.salary || 0)).length;

  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const rowsHtml = payrollData.map((p, idx) => {
    const isEven = idx % 2 === 0;
    const bg = isEven ? '#FFFFFF' : '#FAF6F0';
    const isFull = (p.paid || 0) >= (p.salary || 0);
    const isPartial = (p.paid || 0) > 0 && !isFull;
    const remaining = Math.max(0, (p.salary || 0) - (p.paid || 0));

    let statusBg = '#FEF2F2';
    let statusColor = '#991B1B';
    let statusBorder = '#EF4444';
    let statusText = isAr ? 'غير مدفوع' : 'Unpaid';

    if (isFull) {
      statusBg = '#ECFDF5';
      statusColor = '#065F46';
      statusBorder = '#10B981';
      statusText = isAr ? 'مدفوع بالكامل' : 'Fully Paid';
    } else if (isPartial) {
      statusBg = '#FFFBEB';
      statusColor = '#92400E';
      statusBorder = '#F59E0B';
      statusText = isAr ? 'مدفوع جزئياً' : 'Partially Paid';
    }

    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10.5pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 11pt; color: #2D1C12;">${isAr ? p.name : (p.nameEn || p.name)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-weight: bold; color: #754426;">${isAr ? p.roleLabel : (p.roleLabelEn || p.roleLabel)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #2D1C12; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${(p.salary || 0).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #166534; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${(p.paid || 0).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: ${remaining > 0 ? '#B91C1C' : '#4B5563'}; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${remaining.toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center;">
          <span style="background-color: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusBorder}; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 9.5pt;">${statusText}</span>
        </td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #5D493A;">${isAr ? 'نقدي (كاش)' : 'Cash'}</td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'كشف الرواتب' : 'Payroll Report'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <td colspan="8" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; padding: 16px; text-align: center;">
            ${cafeName} — ${isAr ? 'كشف رواتب ومستحقات العاملين' : 'Staff Payroll Sheet'}
          </td>
        </tr>
        <tr>
          <td colspan="8" style="background-color: #4A3B32; color: #E5D5C5; font-size: 10.5pt; padding: 8px 16px; text-align: center;">
            ${branchName} · ${isAr ? 'شهر:' : 'Month:'} ${month} · ${isAr ? 'تاريخ التصدير:' : 'Exported:'} ${exportDate}
          </td>
        </tr>
        <tr><td colspan="8" style="height: 12px;"></td></tr>
        <tr>
          <td colspan="2" style="background-color: #FAF4EE; border: 1px solid #D8C2B0; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #754426;">${isAr ? 'إجمالي الرواتب المستحقة' : 'Total Salaries'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #2D1C12;">${totalSalary.toLocaleString('en-US')} ج.م</div>
          </td>
          <td colspan="2" style="background-color: #ECFDF5; border: 1px solid #A7F3D0; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #065F46;">${isAr ? 'إجمالي المدفوع نقداً' : 'Total Paid (Cash)'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #047857;">${totalPaid.toLocaleString('en-US')} ج.م</div>
          </td>
          <td colspan="2" style="background-color: #FEF2F2; border: 1px solid #FECACA; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #991B1B;">${isAr ? 'المتبقي للصرف' : 'Remaining Due'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #B91C1C;">${totalRemaining.toLocaleString('en-US')} ج.م</div>
          </td>
          <td colspan="2" style="background-color: #EFF6FF; border: 1px solid #BFDBFE; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #1E40AF;">${isAr ? 'حالة الفريق' : 'Staff Status'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #1D4ED8;">${payrollData.length} ${isAr ? 'موظفين' : 'Staff'} (${fullyPaidCount} ${isAr ? 'اكتمل سداده' : 'Fully Paid'})</div>
          </td>
        </tr>
        <tr><td colspan="8" style="height: 12px;"></td></tr>
        <tr style="background-color: #B96D3C; color: #FFFFFF;">
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'م' : '#'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'الموظف' : 'Employee'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'المسمى الوظيفي' : 'Role'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'الراتب الشهري' : 'Base Salary'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'المدفوع كاش' : 'Paid Cash'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'المتبقي' : 'Remaining'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'حالة السداد' : 'Status'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'طريقة الصرف' : 'Method'}</th>
        </tr>
        ${rowsHtml}
        <tr>
          <td colspan="3" style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: center;">${isAr ? 'المجموع الإجمالي' : 'Total Sum'}</td>
          <td style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: right; color: #2D1C12;">${totalSalary.toLocaleString('en-US')} ج.م</td>
          <td style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: right; color: #047857;">${totalPaid.toLocaleString('en-US')} ج.م</td>
          <td style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: right; color: #B91C1C;">${totalRemaining.toLocaleString('en-US')} ج.م</td>
          <td colspan="2" style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-size: 10pt; text-align: center; color: #5D493A;">${isAr ? 'كشف معتمد من الإدارة المالية' : 'Verified by Finance'}</td>
        </tr>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_payroll_${month.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportPayrollToCSV = (payrollData = [], options = {}) => {
  const { lang = 'ar', month = 'نوفمبر ٢٠٢٦' } = options;
  const isAr = lang === 'ar';

  const headers = isAr
    ? ['م', 'الموظف', 'المسمى الوظيفي', 'الراتب الشهري (ج.م)', 'المدفوع كاش (ج.م)', 'المتبقي (ج.م)', 'حالة السداد', 'الشهر']
    : ['No', 'Employee', 'Role', 'Salary_EGP', 'Paid_EGP', 'Remaining_EGP', 'Payment_Status', 'Month'];

  const rows = payrollData.map((p, idx) => {
    const isFull = (p.paid || 0) >= (p.salary || 0);
    const isPartial = (p.paid || 0) > 0 && !isFull;
    const remaining = Math.max(0, (p.salary || 0) - (p.paid || 0));
    const statusText = isFull ? (isAr ? 'مدفوع بالكامل' : 'Fully Paid') : isPartial ? (isAr ? 'مدفوع جزئياً' : 'Partially Paid') : (isAr ? 'غير مدفوع' : 'Unpaid');

    return [
      idx + 1,
      `"${((isAr ? p.name : p.nameEn || p.name) || '').replace(/"/g, '""')}"`,
      `"${((isAr ? p.roleLabel : p.roleLabelEn || p.roleLabel) || '').replace(/"/g, '""')}"`,
      p.salary || 0,
      p.paid || 0,
      remaining,
      `"${statusText}"`,
      `"${month}"`,
    ].join(',');
  });

  const csvContent = '\uFEFFsep=,\r\n' + headers.join(',') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_payroll_${month.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportFinancialReportToExcel = (financialData = {}, options = {}) => {
  const {
    cafeName = '',
    branchName = '',
    month = '',
    lang = 'ar',
  } = options;

  const isAr = lang === 'ar';
  const safeCafe = escapeHtml(cafeName || 'CupBack');
  const safeBranch = escapeHtml(branchName);
  const safeMonth = escapeHtml(month);
  const {
    grossRevenue = 0,
    discounts = 0,
    netRevenue = 0,
    payrollTotal = 0,
    expensesTotal = 0,
    totalCosts = 0,
    netProfit = 0,
    profitMargin = 0,
  } = financialData;
  const pct = (part, whole) => (whole > 0 ? ((part / whole) * 100).toFixed(1) : '0.0');

  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'قائمة الأرباح والخسائر' : 'P&L Statement'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <td colspan="4" style="background-color: #190E08; color: #FFFFFF; font-size: 16pt; font-weight: bold; padding: 16px; text-align: center;">
            ${safeCafe} — ${isAr ? 'القائمة المالية وقائمة الأرباح والخسائر (P&L)' : 'Financial & Profit Statement'}
          </td>
        </tr>
        <tr>
          <td colspan="4" style="background-color: #382417; color: #E5D5C5; font-size: 10.5pt; padding: 8px 16px; text-align: center;">
            ${safeBranch ? `${safeBranch} · ` : ''}${safeMonth ? `${safeMonth} · ` : ''}${isAr ? 'تاريخ الاستخراج:' : 'Generated:'} ${exportDate}
          </td>
        </tr>
        <tr><td colspan="4" style="height: 12px;"></td></tr>
        <tr style="background-color: #047857; color: #FFFFFF;">
          <td colspan="3" style="padding: 10px 14px; font-size: 12pt; font-weight: bold;">${isAr ? 'صافي الربح التشغيلي المحقق (Net Profit)' : 'Net Operating Profit'}</td>
          <td style="padding: 10px 14px; font-size: 14pt; font-weight: bold; text-align: right;">${netProfit.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr style="background-color: #ECFDF5; color: #065F46;">
          <td colspan="3" style="padding: 8px 14px; font-size: 10.5pt; font-weight: bold;">${isAr ? 'هامش صافي الربح (% Net Margin)' : 'Net Profit Margin'}</td>
          <td style="padding: 8px 14px; font-size: 11pt; font-weight: bold; text-align: right;">${profitMargin.toFixed(1)}%</td>
        </tr>
        <tr><td colspan="4" style="height: 12px;"></td></tr>
        <tr style="background-color: #B96D3C; color: #FFFFFF;">
          <th style="padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'البند المالي' : 'Financial Item'}</th>
          <th style="padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'التصنيف المحاسبي' : 'Category'}</th>
          <th style="padding: 10px; text-align: center; font-size: 11pt;">${isAr ? 'النسبة من الإيرادات' : '% of Revenue'}</th>
          <th style="padding: 10px; text-align: right; font-size: 11pt;">${isAr ? 'القيمة (ج.م)' : 'Amount (EGP)'}</th>
        </tr>
        <tr>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold;">${isAr ? 'إجمالي مبيعات المقهى (طلبات البار والتطبيق)' : 'Gross Sales Revenue'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${isAr ? 'إيرادات مبيعات' : 'Revenues'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">—</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #047857;">${grossRevenue.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px;">${isAr ? '(-) الخصومات والعروض وأكواد التخفيض' : '(-) Discounts & Offers'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${isAr ? 'خصومات' : 'Discounts'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${pct(discounts, grossRevenue)}%</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #B91C1C;">- ${discounts.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr style="background-color: #FAF4EE;">
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold;">${isAr ? '(=) صافي الإيرادات المحققة' : '(=) Net Sales Revenue'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center; font-weight: bold;">${isAr ? 'صافي المبيعات' : 'Net Sales'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center; font-weight: bold;">100.0%</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #190E08; font-size: 11pt;">${netRevenue.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px;">${isAr ? '(-) إجمالي رواتب فريق العمل والأجور' : '(-) Staff Wages & Salaries'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${isAr ? 'تكلفة عمالة' : 'Labor Cost'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${pct(payrollTotal, netRevenue)}%</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #B91C1C;">- ${payrollTotal.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px;">${isAr ? '(-) إجمالي المصروفات التشغيلية والنثريات' : '(-) Operating Expenses (OPEX)'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${isAr ? 'مصروفات تشغيل' : 'OPEX'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center;">${pct(expensesTotal, netRevenue)}%</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #B91C1C;">- ${expensesTotal.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr style="background-color: #FEF2F2;">
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; font-weight: bold;">${isAr ? '(=) إجمالي التكاليف والمصروفات الكلية' : '(=) Total Outflows & Costs'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center; font-weight: bold;">${isAr ? 'تكلفة كلية' : 'Total Costs'}</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px; text-align: center; font-weight: bold;">${pct(totalCosts, netRevenue)}%</td>
          <td style="border: 1px solid #E5D5C5; padding: 9px 12px; text-align: right; font-weight: bold; color: #991B1B; font-size: 11pt;">- ${totalCosts.toLocaleString('en-US')} ج.م</td>
        </tr>
        <tr style="background-color: #ECFDF5; border-top: 2px solid #047857;">
          <td style="border: 1px solid #A7F3D0; padding: 12px; font-weight: bold; font-size: 12pt; color: #065F46;">${isAr ? `(=) صافي الربح النهائي — ${safeCafe}` : '(=) Net Profit'}</td>
          <td style="border: 1px solid #A7F3D0; padding: 12px; text-align: center; font-weight: bold; color: #065F46;">${isAr ? 'صافي الربح' : 'Net Income'}</td>
          <td style="border: 1px solid #A7F3D0; padding: 12px; text-align: center; font-weight: bold; color: #065F46;">${profitMargin.toFixed(1)}%</td>
          <td style="border: 1px solid #A7F3D0; padding: 12px; text-align: right; font-weight: bold; color: #047857; font-size: 13pt;">${netProfit.toLocaleString('en-US')} ج.م</td>
        </tr>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_financial_pnl_${month.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportExpensesToExcel = (expensesList = [], options = {}) => {
  const {
    cafeName = 'مقهى الزيتون',
    branchName = 'كفر الشيخ — شارع الجيش',
    month = 'نوفمبر ٢٠٢٦',
    lang = 'ar',
  } = options;

  const isAr = lang === 'ar';
  const totalAmount = expensesList.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const cashAmount = expensesList.filter((e) => e.method === 'cash').reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const bankAmount = totalAmount - cashAmount;

  const exportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const rowsHtml = expensesList.map((e, idx) => {
    const bg = idx % 2 === 0 ? '#FFFFFF' : '#FAF6F0';
    return `
      <tr style="background-color: ${bg};">
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #5D493A;">${idx + 1}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 10pt; color: #4A3B32;">${e.date}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-weight: bold; font-size: 10.5pt; color: #2D1C12;">${e.title}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 9.5pt; color: #754426;">${isAr ? e.categoryLabel : (e.categoryLabelEn || e.categoryLabel)}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; font-size: 10pt; color: #4A3B32;">${e.vendor || '—'}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-size: 9.5pt; font-weight: bold;">${e.method === 'cash' ? (isAr ? 'كاش من الدرج' : 'Cash') : (isAr ? 'تحويل بنكي' : 'Bank')}</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 12px; text-align: right; font-weight: bold; color: #B91C1C; font-size: 11pt; mso-number-format: '\\#\\,\\#\\#0\\.00';">${(e.amount || 0).toLocaleString('en-US')} ج.م</td>
        <td style="border: 1px solid #E5D5C5; padding: 8px 10px; text-align: center; font-family: monospace; font-size: 9.5pt;">${e.invoiceNo || '—'}</td>
      </tr>
    `;
  }).join('');

  const template = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${isAr ? 'سجل المصروفات' : 'Expenses Ledger'}</x:Name>
              <x:WorksheetOptions>
                ${isAr ? '<x:DisplayRightToLeft/>' : ''}
                <x:Selected/>
                <x:DoNotDisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${isAr ? 'rtl' : 'ltr'}; }
        table { border-collapse: collapse; width: 100%; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; }
      </style>
    </head>
    <body dir="${isAr ? 'rtl' : 'ltr'}">
      <table>
        <tr>
          <td colspan="8" style="background-color: #2D1C12; color: #FFFFFF; font-size: 16pt; font-weight: bold; padding: 16px; text-align: center;">
            ${cafeName} — ${isAr ? 'سجل المصروفات وفواتير المشتريات' : 'Expenses & Purchases Ledger'}
          </td>
        </tr>
        <tr>
          <td colspan="8" style="background-color: #4A3B32; color: #E5D5C5; font-size: 10.5pt; padding: 8px 16px; text-align: center;">
            ${branchName} · ${month} · ${isAr ? 'تاريخ التصدير:' : 'Exported:'} ${exportDate}
          </td>
        </tr>
        <tr><td colspan="8" style="height: 12px;"></td></tr>
        <tr>
          <td colspan="3" style="background-color: #FEF2F2; border: 1px solid #FECACA; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #991B1B;">${isAr ? 'إجمالي المصروفات' : 'Total Expenses'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #B91C1C;">${totalAmount.toLocaleString('en-US')} ج.م</div>
          </td>
          <td colspan="3" style="background-color: #FFFBEB; border: 1px solid #FDE68A; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #92400E;">${isAr ? 'مصروفات نقدية (من الدرج)' : 'Cash from Drawer'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #B45309;">${cashAmount.toLocaleString('en-US')} ج.م</div>
          </td>
          <td colspan="2" style="background-color: #EFF6FF; border: 1px solid #BFDBFE; padding: 10px; text-align: center;">
            <div style="font-size: 9.5pt; color: #1E40AF;">${isAr ? 'تحويلات بنكية' : 'Bank Transfers'}</div>
            <div style="font-size: 13pt; font-weight: bold; color: #1D4ED8;">${bankAmount.toLocaleString('en-US')} ج.م</div>
          </td>
        </tr>
        <tr><td colspan="8" style="height: 12px;"></td></tr>
        <tr style="background-color: #B96D3C; color: #FFFFFF;">
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center;">#</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center;">${isAr ? 'التاريخ' : 'Date'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right;">${isAr ? 'البند / الوصف' : 'Title / Item'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center;">${isAr ? 'التصنيف' : 'Category'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right;">${isAr ? 'المورد / المستفيد' : 'Vendor'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center;">${isAr ? 'طريقة الصرف' : 'Method'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: right;">${isAr ? 'القيمة (ج.م)' : 'Amount'}</th>
          <th style="border: 1px solid #9C582E; padding: 10px; text-align: center;">${isAr ? 'رقم الفاتورة' : 'Invoice'}</th>
        </tr>
        ${rowsHtml}
        <tr>
          <td colspan="6" style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: center;">${isAr ? 'المجموع الكلي للمصروفات' : 'Total'}</td>
          <td style="border: 1px solid #E5D5C5; background-color: #F5EFEB; font-weight: bold; font-size: 11pt; padding: 10px; text-align: right; color: #B91C1C;">${totalAmount.toLocaleString('en-US')} ج.م</td>
          <td style="border: 1px solid #E5D5C5; background-color: #F5EFEB;"></td>
        </tr>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cupback_expenses_${month.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '_')}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
