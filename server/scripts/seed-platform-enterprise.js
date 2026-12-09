import { randomUUID } from 'node:crypto';
import { prisma, closeRuntimeStore } from '../storage/runtime-store.js';

const money = (egp) => BigInt(Math.round(Number(egp) * 100));

async function main() {
  console.log('🚀 Seeding Platform Enterprise data (Contracts, Invoices, Rollups, Themes, CMS)...');

  // 1. Initial Contracts for the 4 Cafes
  const contractsData = [
    {
      cafeId: 'cafe_1',
      monthlyFee: 1500, // 1500 EGP
      commissionBps: 300, // 3%
      fixedFeePerOrder: 2, // 2 EGP
      notes: 'عقد مقهى الزيتون - الشروط الترويجية لسنة 2026'
    },
    {
      cafeId: 'cafe_2',
      monthlyFee: 2000, // 2000 EGP
      commissionBps: 400, // 4%
      fixedFeePerOrder: 3, // 3 EGP
      notes: 'عقد أروما كافيه - فرع الاستاد الرئيسي'
    },
    {
      cafeId: 'cafe_3',
      monthlyFee: 1200, // 1200 EGP
      commissionBps: 250, // 2.5%
      fixedFeePerOrder: 2, // 2 EGP
      notes: 'عقد مقهى البلدة'
    },
    {
      cafeId: 'cafe_4',
      monthlyFee: 1800, // 1800 EGP
      commissionBps: 500, // 5%
      fixedFeePerOrder: 3, // 3 EGP
      notes: 'عقد روسترز هب'
    }
  ];

  for (const c of contractsData) {
    const contractId = `contract_${c.cafeId}`;
    await prisma.$executeRawUnsafe(
      `INSERT INTO cafe_billing_contracts 
        (id, cafe_id, monthly_fee_piasters, commission_bps, fixed_fee_per_order_piasters, billing_cycle_day, effective_from, grace_days, notes, created_at)
       VALUES ($1, $2, $3, $4, $5, 1, '2026-01-01', 5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         monthly_fee_piasters = EXCLUDED.monthly_fee_piasters,
         commission_bps = EXCLUDED.commission_bps,
         fixed_fee_per_order_piasters = EXCLUDED.fixed_fee_per_order_piasters,
         notes = EXCLUDED.notes`,
      contractId, c.cafeId, money(c.monthlyFee), c.commissionBps, money(c.fixedFeePerOrder), c.notes
    );

    // Ensure Credit Balance Record exists
    await prisma.$executeRawUnsafe(
      `INSERT INTO cafe_credit_balances (cafe_id, balance_piasters, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (cafe_id) DO NOTHING`,
      c.cafeId, money(0)
    );
  }
  console.log('✅ Contracts and Credit balances initialized.');

  // 2. Invoices & Lines (Sample monthly invoices)
  const sampleInvoices = [
    {
      id: 'inv_cafe_1_2026_10',
      invoiceNumber: 'INV-202610-001001',
      cafeId: 'cafe_1',
      contractId: 'contract_cafe_1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      dueDate: '2026-11-05',
      ordersCount: 420,
      grossOrders: 46200,
      monthlyRent: 1500,
      commissionEarned: 1386, // 3% of 46200
      fixedFeesEarned: 840,  // 420 * 2
      totalDue: 3726,
      paid: 3726,
      status: 'PAID'
    },
    {
      id: 'inv_cafe_1_2026_11',
      invoiceNumber: 'INV-202611-001002',
      cafeId: 'cafe_1',
      contractId: 'contract_cafe_1',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      dueDate: '2026-12-05',
      ordersCount: 285,
      grossOrders: 31350,
      monthlyRent: 1500,
      commissionEarned: 940.5,
      fixedFeesEarned: 570,
      totalDue: 3010.5,
      paid: 1500, // partially paid (only monthly rent paid so far)
      status: 'PARTIALLY_PAID'
    },
    {
      id: 'inv_cafe_2_2026_10',
      invoiceNumber: 'INV-202610-001003',
      cafeId: 'cafe_2',
      contractId: 'contract_cafe_2',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      dueDate: '2026-11-05',
      ordersCount: 310,
      grossOrders: 38750,
      monthlyRent: 2000,
      commissionEarned: 1550,
      fixedFeesEarned: 930,
      totalDue: 4480,
      paid: 4480,
      status: 'PAID'
    },
    {
      id: 'inv_cafe_2_2026_11',
      invoiceNumber: 'INV-202611-001004',
      cafeId: 'cafe_2',
      contractId: 'contract_cafe_2',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      dueDate: '2026-12-05',
      ordersCount: 195,
      grossOrders: 25350,
      monthlyRent: 2000,
      commissionEarned: 1014,
      fixedFeesEarned: 585,
      totalDue: 3599,
      paid: 0,
      status: 'ISSUED'
    },
    {
      id: 'inv_cafe_3_2026_11',
      invoiceNumber: 'INV-202611-001005',
      cafeId: 'cafe_3',
      contractId: 'contract_cafe_3',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      dueDate: '2026-12-05',
      ordersCount: 140,
      grossOrders: 14700,
      monthlyRent: 1200,
      commissionEarned: 367.5,
      fixedFeesEarned: 280,
      totalDue: 1847.5,
      paid: 1847.5,
      status: 'PAID'
    },
    {
      id: 'inv_cafe_4_2026_11',
      invoiceNumber: 'INV-202611-001006',
      cafeId: 'cafe_4',
      contractId: 'contract_cafe_4',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      dueDate: '2026-12-05',
      ordersCount: 220,
      grossOrders: 30800,
      monthlyRent: 1800,
      commissionEarned: 1540,
      fixedFeesEarned: 660,
      totalDue: 4000,
      paid: 0,
      status: 'ISSUED'
    }
  ];

  for (const inv of sampleInvoices) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_invoices
        (id, invoice_number, cafe_id, period_start, period_end, due_date, gross_orders_piasters, orders_count, subtotal_piasters, total_due_piasters, paid_piasters, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7, $8, $9, $9, $10, $11, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET
         paid_piasters = EXCLUDED.paid_piasters,
         status = EXCLUDED.status`,
      inv.id, inv.invoiceNumber, inv.cafeId, inv.periodStart, inv.periodEnd, inv.dueDate,
      money(inv.grossOrders), inv.ordersCount, money(inv.totalDue), money(inv.paid), inv.status
    );

    // Insert line items
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_invoice_lines (id, invoice_id, contract_id, line_type, description, quantity, unit_amount_piasters, total_amount_piasters)
       VALUES ($1, $2, $3, 'RENT', 'الإيجار الشهري الثابت للكافيه', 1, $4, $4)
       ON CONFLICT (id) DO NOTHING`,
      `line_${inv.id}_rent`, inv.id, inv.contractId, money(inv.monthlyRent)
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_invoice_lines (id, invoice_id, contract_id, line_type, description, quantity, unit_amount_piasters, total_amount_piasters)
       VALUES ($1, $2, $3, 'COMMISSION', 'نسبة المنصة على إجمالي الطلبات', $4, $5, $5)
       ON CONFLICT (id) DO NOTHING`,
      `line_${inv.id}_comm`, inv.id, inv.contractId, inv.ordersCount, money(inv.commissionEarned)
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_invoice_lines (id, invoice_id, contract_id, line_type, description, quantity, unit_amount_piasters, total_amount_piasters)
       VALUES ($1, $2, $3, 'FIXED_FEE', 'رسوم الطلبات الثابتة', $4, $5, $5)
       ON CONFLICT (id) DO NOTHING`,
      `line_${inv.id}_fixed`, inv.id, inv.contractId, inv.ordersCount, money(inv.fixedFeesEarned)
    );
  }
  console.log('✅ Invoices and Invoice Lines seeded.');

  // 3. Sample Collections (Payments & Allocations)
  const samplePayments = [
    {
      id: 'pay_1',
      receiptNumber: 'REC-202611-005001',
      idempotencyKey: 'idem_rec_5001',
      cafeId: 'cafe_1',
      amount: 3726,
      allocationType: 'GENERAL_SETTLEMENT',
      monthsCovered: 1,
      paymentMethod: 'INSTAPAY',
      ref: 'IPN-98421033',
      invoiceId: 'inv_cafe_1_2026_10',
      notes: 'تسوية شهر أكتوبر بالكامل عبر إنستاباي'
    },
    {
      id: 'pay_2',
      receiptNumber: 'REC-202611-005002',
      idempotencyKey: 'idem_rec_5002',
      cafeId: 'cafe_1',
      amount: 1500,
      allocationType: 'MONTHLY_RENT',
      monthsCovered: 1,
      paymentMethod: 'CASH',
      ref: 'CASH-REC-104',
      invoiceId: 'inv_cafe_1_2026_11',
      notes: 'سداد إيجار شهر نوفمبر كاش كابتن طارق'
    },
    {
      id: 'pay_3',
      receiptNumber: 'REC-202611-005003',
      idempotencyKey: 'idem_rec_5003',
      cafeId: 'cafe_2',
      amount: 4480,
      allocationType: 'GENERAL_SETTLEMENT',
      monthsCovered: 1,
      paymentMethod: 'BANK_TRANSFER',
      ref: 'CIB-TX-448102',
      invoiceId: 'inv_cafe_2_2026_10',
      notes: 'تحويل بنكي حساب CIB - أروما كافيه'
    },
    {
      id: 'pay_4',
      receiptNumber: 'REC-202611-005004',
      idempotencyKey: 'idem_rec_5004',
      cafeId: 'cafe_3',
      amount: 1847.5,
      allocationType: 'GENERAL_SETTLEMENT',
      monthsCovered: 1,
      paymentMethod: 'VODAFONE_CASH',
      ref: 'VF-0102222-99',
      invoiceId: 'inv_cafe_3_2026_11',
      notes: 'فودافون كاش - مقهى البلدة'
    }
  ];

  for (const p of samplePayments) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_payments 
        (id, receipt_number, idempotency_key, cafe_id, amount_piasters, intended_allocation_type, months_covered, payment_method, transaction_reference, notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (id) DO NOTHING`,
      p.id, p.receiptNumber, p.idempotencyKey, p.cafeId, money(p.amount), p.allocationType, p.monthsCovered, p.paymentMethod, p.ref, p.notes
    );

    if (p.invoiceId) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO platform_payment_allocations (id, payment_id, invoice_id, amount_piasters, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (payment_id, invoice_id) DO NOTHING`,
        `alloc_${p.id}`, p.id, p.invoiceId, money(p.amount)
      );
    }
  }
  console.log('✅ Payments & Allocations seeded.');

  // 4. Rollup Tables (Product & Cafe daily stats for instant zero N+1 dashboard analytics)
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const twoDaysAgo = new Date(Date.now() - 172800000).toISOString().slice(0, 10);

  // Platform daily totals
  const dailyStats = [
    { date: today, orders: 184, gmv: 23920, comm: 956.8, fixed: 460, cafes: 4 },
    { date: yesterday, orders: 215, gmv: 28380, comm: 1135.2, fixed: 537.5, cafes: 4 },
    { date: twoDaysAgo, orders: 198, gmv: 25740, comm: 1029.6, fixed: 495, cafes: 4 }
  ];

  for (const stat of dailyStats) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_daily_stats (stat_date, total_orders, total_gmv_piasters, total_commission_piasters, total_fixed_fees_piasters, active_cafes_count)
       VALUES ($1::date, $2, $3, $4, $5, $6)
       ON CONFLICT (stat_date) DO UPDATE SET
         total_orders = EXCLUDED.total_orders,
         total_gmv_piasters = EXCLUDED.total_gmv_piasters`,
      stat.date, stat.orders, money(stat.gmv), money(stat.comm), money(stat.fixed), stat.cafes
    );

    // Cafe daily stats
    for (const cafeId of ['cafe_1', 'cafe_2', 'cafe_3', 'cafe_4']) {
      const cafeOrders = Math.round(stat.orders / 4);
      const cafeGmv = Math.round(stat.gmv / 4);
      await prisma.$executeRawUnsafe(
        `INSERT INTO cafe_daily_stats (id, cafe_id, stat_date, orders_count, gross_sales_piasters, commission_piasters, fixed_fees_piasters)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7)
         ON CONFLICT (cafe_id, stat_date) DO UPDATE SET
           orders_count = EXCLUDED.orders_count,
           gross_sales_piasters = EXCLUDED.gross_sales_piasters`,
        `stat_${cafeId}_${stat.date}`, cafeId, stat.date, cafeOrders, money(cafeGmv), money(cafeGmv * 0.04), money(cafeOrders * 2.5)
      );
    }
  }

  // Product daily stats
  const products = await prisma.$queryRawUnsafe(`SELECT id, cafe_id, name_ar, price_piasters FROM catalog_products LIMIT 10`);
  for (const prod of products) {
    for (const d of [today, yesterday, twoDaysAgo]) {
      const units = Math.floor(Math.random() * 25) + 10;
      await prisma.$executeRawUnsafe(
        `INSERT INTO product_daily_stats (id, product_id, cafe_id, stat_date, units_sold, total_sales_piasters)
         VALUES ($1, $2, $3, $4::date, $5, $6)
         ON CONFLICT (product_id, stat_date) DO UPDATE SET
           units_sold = EXCLUDED.units_sold,
           total_sales_piasters = EXCLUDED.total_sales_piasters`,
        `pstat_${prod.id}_${d}`, prod.id, prod.cafe_id, d, units, BigInt(units) * BigInt(prod.price_piasters)
      );
    }
  }
  console.log('✅ Daily Rollups seeded for zero N+1 queries.');

  // 5. Fonts, Themes, and App Screens CMS
  const fonts = [
    { id: 'font_cairo', name: 'خط القاهرة (Cairo)', family: 'Cairo', google: 'Cairo', isDef: true },
    { id: 'font_tajawal', name: 'خط تجوال (Tajawal)', family: 'Tajawal', google: 'Tajawal', isDef: false },
    { id: 'font_almarai', name: 'خط المراعي (Almarai)', family: 'Almarai', google: 'Almarai', isDef: false },
    { id: 'font_readex', name: 'ريديكس برو (Readex Pro)', family: 'Readex Pro', google: 'Readex Pro', isDef: false }
  ];

  for (const f of fonts) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_fonts (id, display_name, font_family, source, google_font_name, supports_arabic, is_system_default, created_at)
       VALUES ($1, $2, $3, 'GOOGLE', $4, TRUE, $5, NOW())
       ON CONFLICT (font_family) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         is_system_default = EXCLUDED.is_system_default`,
      f.id, f.name, f.family, f.google, f.isDef
    );
  }

  // Themes
  const themes = [
    {
      id: 'theme_classic',
      slug: 'cupback-classic',
      nameAr: 'ثيم كب باك الكلاسيكي (قهوة دافئة)',
      nameEn: 'CupBack Classic Coffee',
      fontId: 'font_cairo',
      isDef: true,
      tokens: {
        primary: '#b96d3c',
        secondary: '#352216',
        accent: '#f3c78d',
        surface: '#ffffff',
        background: '#fbf9f5',
        textMain: '#241710',
        textMuted: '#7c6858',
        border: '#ecdccf',
        borderRadius: '16px'
      }
    },
    {
      id: 'theme_dark_mocha',
      slug: 'dark-mocha',
      nameAr: 'ثيم الموكا الفاخر (ليلي مريح)',
      nameEn: 'Dark Mocha Luxe',
      fontId: 'font_tajawal',
      isDef: false,
      tokens: {
        primary: '#e09858',
        secondary: '#1a1411',
        accent: '#f7d19c',
        surface: '#241c18',
        background: '#15110e',
        textMain: '#fbf9f5',
        textMuted: '#a89484',
        border: '#382d26',
        borderRadius: '16px'
      }
    },
    {
      id: 'theme_emerald_roast',
      slug: 'emerald-roast',
      nameAr: 'ثيم الزمرد والمحمصة (Modern Roast)',
      nameEn: 'Emerald Modern Roast',
      fontId: 'font_almarai',
      isDef: false,
      tokens: {
        primary: '#1c6758',
        secondary: '#0e3a32',
        accent: '#d6cdb7',
        surface: '#ffffff',
        background: '#f5f7f6',
        textMain: '#112520',
        textMuted: '#677d76',
        border: '#dbe4e1',
        borderRadius: '20px'
      }
    }
  ];

  for (const t of themes) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_themes (id, slug, name_ar, name_en, font_id, is_default, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (slug) DO UPDATE SET
         name_ar = EXCLUDED.name_ar,
         font_id = EXCLUDED.font_id,
         is_default = EXCLUDED.is_default`,
      t.id, t.slug, t.nameAr, t.nameEn, t.fontId, t.isDef
    );

    const versionId = `ver_${t.id}_v1`;
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_theme_versions (id, theme_id, version_number, status, published_at, created_at)
       VALUES ($1, $2, 1, 'PUBLISHED', NOW(), NOW())
       ON CONFLICT (theme_id, version_number) DO UPDATE SET status = 'PUBLISHED'`,
      versionId, t.id
    );

    for (const [key, val] of Object.entries(t.tokens)) {
      const group = key.includes('border') ? 'RADIUS' : 'COLOR';
      await prisma.$executeRawUnsafe(
        `INSERT INTO platform_theme_tokens (id, theme_version_id, token_group, token_key, token_value, is_dark_variant)
         VALUES ($1, $2, $3, $4, $5, FALSE)
         ON CONFLICT (theme_version_id, token_key, is_dark_variant) DO UPDATE SET token_value = EXCLUDED.token_value`,
        `tok_${versionId}_${key}`, versionId, group, key, String(val)
      );
    }
  }
  console.log('✅ Fonts, Themes, and Theme Tokens seeded.');

  // 6. Platform Settings
  const settings = [
    { key: 'maintenance_mode', val: false, desc: 'وضع الصيانة العام للمنصة' },
    { key: 'min_app_version', val: '1.2.0', desc: 'أقل إصدار مدعوم لتطبيق الموبايل' },
    { key: 'platform_currency', val: 'EGP', desc: 'العملة الرسمية المعتمدة للمنصة' },
    { key: 'default_commission_bps', val: 300, desc: 'النسبة الافتراضية للكافيهات الجديدة (3%)' },
    { key: 'default_fixed_fee_piasters', val: 200, desc: 'الرسم الثابت الافتراضي على الأوردر (2 جنيه)' },
    { key: 'grace_period_days', val: 5, desc: 'أيام السماح بعد استحقاق الفاتورة قبل التنبيه' },
    { key: 'auto_suspend_on_overdue', val: false, desc: 'الإيقاف الآلي للكافيهات المتأخرة (معطل افتراضياً)' }
  ];

  for (const s of settings) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO platform_settings (key, value, description, updated_at)
       VALUES ($1, $2::jsonb, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         description = EXCLUDED.description,
         updated_at = NOW()`,
      s.key, JSON.stringify(s.val), s.desc
    );
  }
  console.log('✅ Platform Settings seeded.');

  console.log('\n🌟 Platform Enterprise Seed successfully finished!');
}

main()
  .catch((err) => {
    console.error('❌ Seed error:', err);
    process.exitCode = 1;
  })
  .finally(closeRuntimeStore);
