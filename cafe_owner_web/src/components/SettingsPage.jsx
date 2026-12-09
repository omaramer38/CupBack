import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { getCafeOwnerSettings, updateCafeOwnerSettings } from '../utils/api.js';

export const defaultSettingsData = {
  // 1. Cafe & Branch Profile
  cafeNameAr: 'كافيهك',
  cafeNameEn: 'Your cafe',
  branchNameAr: '',
  branchNameEn: '',
  phone: '',
  whatsapp: '',
  email: '',
  regionAr: '',
  regionEn: '',
  addressAr: '',
  addressEn: '',
  googleMapsUrl: '',
  wifiSsid: '',
  wifiPassword: '',

  // 2. Schedule
  schedule: [
    { dayAr: 'الأحد', dayEn: 'Sunday', open: '08:00', close: '00:00', isOpen: true },
    { dayAr: 'الإثنين', dayEn: 'Monday', open: '08:00', close: '00:00', isOpen: true },
    { dayAr: 'الثلاثاء', dayEn: 'Tuesday', open: '08:00', close: '00:00', isOpen: true },
    { dayAr: 'الأربعاء', dayEn: 'Wednesday', open: '08:00', close: '00:00', isOpen: true },
    { dayAr: 'الخميس', dayEn: 'Thursday', open: '08:00', close: '00:00', isOpen: true },
    { dayAr: 'الجمعة', dayEn: 'Friday', open: '10:00', close: '02:00', isOpen: true },
    { dayAr: 'السبت', dayEn: 'Saturday', open: '10:00', close: '02:00', isOpen: true },
  ],
  workingHoursSummaryAr: 'الأحد – الخميس: ٨:٠٠ ص — ١٢:٠٠ ص | الجمعة – السبت: ١٠:٠٠ ص — ٢:٠٠ ص',
  workingHoursSummaryEn: 'Sun – Thu: 8:00 AM — 12:00 AM | Fri – Sat: 10:00 AM — 2:00 AM',

  // 3. Operations & Orders
  avgPrepTimeMinutes: 12,
  minOrderValueEgp: 35,
  allowCashOnCounter: true,
  allowDigitalPayments: true,
  autoAcceptOrders: false,
  soundAlertsEnabled: true,
  maxQueueBeforeWarning: 15,

  // 4. Financial & Taxes
  vatRatePercent: 14,
  vatIncludedInPrice: true,
  serviceChargePercent: 0,
  taxIdNumber: '',
  commercialRegNumber: '',
  cashDrawerLimitEgp: 15000,
  currencyAr: 'ج.م',
  currencyEn: 'EGP',

  // 5. Geofencing & Proximity
  defaultRadiusMeters: 200,
  maxDailyNotifsPerUser: 1,
  quietHoursStart: '00:00',
  quietHoursEnd: '08:00',
};

export default function SettingsPage({
  cafeId = '',
  cafeNameAr = '',
  cafeNameEn = '',
  branchName = '',
  cafeStatus,
  onUpdateCafeStatus,
  notify,
  lang = 'ar',
  t,
  setActive,
  openModal,
}) {
  const isAr = lang === 'ar';
  const notifyRef = useRef(notify);
  const languageRef = useRef(isAr);
  notifyRef.current = notify;
  languageRef.current = isAr;

  // 1. Settings State
  const [settings, setSettings] = useState(() => ({
    ...defaultSettingsData,
    cafeNameAr: cafeNameAr || defaultSettingsData.cafeNameAr,
    cafeNameEn: cafeNameEn || defaultSettingsData.cafeNameEn,
    branchNameAr: branchName || defaultSettingsData.branchNameAr,
    branchNameEn: branchName || defaultSettingsData.branchNameEn,
  }));
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'hours' | 'contact' | 'operations' | 'financials' | 'proximity' | 'backup'

  // Modals state
  const [activeModal, setActiveModal] = useState(null); // 'status' | 'hours' | 'contact' | 'wifi' | 'backup'
  const [tempStatusNote, setTempStatusNote] = useState(cafeStatus?.note || '');
  const [tempStatusKey, setTempStatusKey] = useState(cafeStatus?.stateKey || 'open');

  // Audit trail state

  useEffect(() => {
    if (!cafeId) return;
    let active = true;
    getCafeOwnerSettings(cafeId).then((result) => {
      if (active && result?.success && result.data) {
        setSettings((current) => ({ ...current, ...result.data }));
      }
    }).catch(() => {
      if (active) notifyRef.current(languageRef.current ? 'تعذر تحميل إعدادات الكافيه المحفوظة.' : 'Could not load saved cafe settings.');
    });
    return () => { active = false; };
  }, [cafeId]);

  const persistSettings = useCallback(async (successMessage) => {
    try {
      const result = await updateCafeOwnerSettings(cafeId, settings);
      if (!result?.success) throw new Error('Settings save failed');
      if (result.data) setSettings((current) => ({ ...current, ...result.data }));
      notify(successMessage);
      return true;
    } catch {
      notify(isAr ? 'تعذر حفظ الإعدادات. حاول مرة أخرى.' : 'Settings could not be saved. Try again.');
      return false;
    }
  }, [cafeId, settings, isAr, notify]);

  // Status mapping
  const statusOptions = [
    {
      key: 'open',
      labelAr: 'مفتوح لاستقبال الطلبات',
      labelEn: 'Open & Accepting Orders',
      color: '#4b9a73',
      icon: '🟢',
      isOpen: true,
      descAr: 'الشيفت يسير بانتظام واستقبال الطلبات متاح لجميع العملاء.',
      descEn: 'Shift running normally, orders open for all customers.',
    },
    {
      key: 'busy',
      labelAr: 'مزدحم مؤقتاً (تأخير تحضير)',
      labelEn: 'Busy / Slight Delay',
      color: '#d97706',
      icon: '🟡',
      isOpen: true,
      descAr: 'ضغط صالة عالي، يتم تنبيه العميل باحتمال تأخر الطلب 10-15 دقيقة.',
      descEn: 'High volume, customers notified of a 10-15 min delay.',
    },
    {
      key: 'paused',
      labelAr: 'إغلاق مؤقت (نظافة / صيانة)',
      labelEn: 'Temporarily Paused',
      color: '#dc2626',
      icon: '🔴',
      isOpen: false,
      descAr: 'توقف مؤقت لاستقبال الطلبات لتنظيف الماكينات أو جرد البار.',
      descEn: 'Temporarily pausing orders for bar restock or cleaning.',
    },
    {
      key: 'closed',
      labelAr: 'مغلق لانتهاء الشيفت',
      labelEn: 'Closed for Shift End',
      color: '#6b7280',
      icon: '⚪',
      isOpen: false,
      descAr: 'الكافيه مغلق حالياً وسيعاود فتح أبوابه في موعد الشيفت القادم.',
      descEn: 'Cafe is closed until next scheduled shift.',
    },
  ];

  // Quick toggle status directly from card
  const handleQuickStatusToggle = () => {
    const isCurrentlyOpen = cafeStatus?.isOpen ?? true;
    const targetKey = isCurrentlyOpen ? 'paused' : 'open';
    const chosen = statusOptions.find((s) => s.key === targetKey) || statusOptions[0];

    if (onUpdateCafeStatus) {
      onUpdateCafeStatus({
        isOpen: chosen.isOpen,
        stateKey: chosen.key,
        label: isAr ? chosen.labelAr : chosen.labelEn,
        note: isAr ? chosen.descAr : chosen.descEn,
        badgeColor: chosen.color,
      });
    }

    notify(isAr ? `تم تبديل حالة الكافيه: ${chosen.labelAr}` : `Cafe status updated: ${chosen.labelEn}`);
  };

  // Save detailed status from modal
  const handleSaveStatusModal = () => {
    const chosen = statusOptions.find((s) => s.key === tempStatusKey) || statusOptions[0];
    if (onUpdateCafeStatus) {
      onUpdateCafeStatus({
        isOpen: chosen.isOpen,
        stateKey: chosen.key,
        label: isAr ? chosen.labelAr : chosen.labelEn,
        note: tempStatusNote.trim() || (isAr ? chosen.descAr : chosen.descEn),
        badgeColor: chosen.color,
      });
    }
    setActiveModal(null);
    notify(isAr ? 'تم حفظ وتحديث حالة استقبال الطلبات بنجاح ✓' : 'Order reception status updated successfully ✓');
  };

  // Quick Schedule Updater
  const handleUpdateDaySchedule = (dayIdx, field, val) => {
    setSettings((prev) => {
      const newSched = [...prev.schedule];
      newSched[dayIdx] = { ...newSched[dayIdx], [field]: val };
      return { ...prev, schedule: newSched };
    });
  };

  const handleSaveSchedule = () => {
    persistSettings(isAr ? 'تم حفظ مواعيد العمل بنجاح ✓' : 'Business hours saved ✓').then((saved) => {
      if (!saved) return;
      setActiveModal(null);
    });
  };

  // Save Contact Info
  const handleSaveContact = () => {
    persistSettings(isAr ? 'تم حفظ بيانات التواصل والفرع ✓' : 'Contact and branch info saved ✓').then((saved) => {
      if (!saved) return;
      setActiveModal(null);
    });
  };

  // JSON Settings Backup Export
  const handleExportBackup = () => {
    const backupData = {
      exportTimestamp: new Date().toISOString(),
      cafeName: settings.cafeNameAr,
      branch: settings.branchNameAr,
      settings,
      status: cafeStatus,
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `cupback_cafe_settings_backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    notify(isAr ? 'تم تصدير ملف النسخة الاحتياطية للإعدادات بنجاح 💾' : 'Settings backup exported successfully 💾');
  };

  return (
    <div className="settings-page-wrapper">
      {/* 1. Page Header */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">{isAr ? 'إدارة الكافيه والتشغيل' : 'Cafe Operations & Management'}</div>
          <h1>{isAr ? 'إعدادات الكافيه' : 'Cafe Settings'}</h1>
          <p>
            {isAr
              ? 'حدّث معلومات الكافيه، مواعيد استقبال الطلبات، وسائل التواصل، وإعدادات البار والضرائب.'
              : 'Manage cafe profile, operating hours, reception status, bar workflow, and taxation policies.'}
          </p>
        </div>

        <div className="heading-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={handleExportBackup}
            title={isAr ? 'تصدير نسخة احتياطية من الإعدادات كملف JSON' : 'Export JSON Backup'}
          >
            💾 <span>{isAr ? 'نسخة احتياطية (JSON)' : 'Backup (JSON)'}</span>
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => persistSettings(isAr ? 'تم حفظ الإعدادات بنجاح ✓' : 'Settings saved ✓')}
          >
            ✓ <span>{isAr ? 'حفظ كافة التغييرات' : 'Save All Changes'}</span>
          </button>
        </div>
      </div>

      {/* 2. Live Reception Status Hero Card */}
      <section className="panel settings-status-hero">
        <div className="status-hero-main">
          <div className="status-hero-indicator">
            <span
              className="live-dot pulse-strong"
              style={{
                background: cafeStatus?.badgeColor || '#4b9a73',
                boxShadow: `0 0 0 4px ${cafeStatus?.badgeColor || '#4b9a73'}2b`,
              }}
            />
            <div>
              <div className="status-hero-title">
                <strong>{cafeStatus?.label || (isAr ? 'الكافيه مفتوح للطلب' : 'Cafe is Open')}</strong>
                <span className="branch-sub-pill">{[isAr ? (cafeNameAr || settings.cafeNameAr) : (cafeNameEn || settings.cafeNameEn), branchName].filter(Boolean).join(' · ')}</span>
              </div>
              <p className="status-hero-desc">{cafeStatus?.note || (isAr ? 'الشيفت يسير بانتظام واستقبال الطلبات متاح للعملاء.' : 'Shift is active and accepting customer orders.')}</p>
            </div>
          </div>

          <div className="status-hero-actions">
            <button
              type="button"
              className={`button ${cafeStatus?.isOpen ? 'button-danger' : 'button-success'}`}
              onClick={handleQuickStatusToggle}
            >
              {cafeStatus?.isOpen ? (isAr ? '⏸ إغلاق مؤقت للطلب' : '⏸ Pause Orders') : (isAr ? '▶ فتح استقبال الطلبات' : '▶ Open Orders')}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setTempStatusKey(cafeStatus?.stateKey || 'open');
                setTempStatusNote(cafeStatus?.note || '');
                setActiveModal('status');
              }}
            >
              ⚙ {isAr ? 'تخصيص الحالة والملاحظة' : 'Custom Status'}
            </button>
          </div>
        </div>
      </section>

      {/* 3. Navigation Sub-Tabs */}
      <div className="settings-tabs-bar">
        {[
          { key: 'overview', icon: '▦', labelAr: 'البطاقات الرئيسية', labelEn: 'Overview' },
          { key: 'hours', icon: '⏰', labelAr: 'مواعيد العمل والشيفتات', labelEn: 'Business Hours' },
          { key: 'contact', icon: '📍', labelAr: 'بيانات الفرع والواي فاي', labelEn: 'Branch & Wi-Fi' },
          { key: 'operations', icon: '☕', labelAr: 'تشغيل الطلبات والبار', labelEn: 'Bar & Orders' },
          { key: 'financials', icon: '💳', labelAr: 'الضرائب والفواتير', labelEn: 'Taxes & Invoicing' },
          { key: 'backup', icon: '🛡️', labelAr: 'الأمان وسجل العمليات', labelEn: 'Security & Audit' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`settings-tab-btn ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            <span>{tab.icon}</span>
            <span>{isAr ? tab.labelAr : tab.labelEn}</span>
          </button>
        ))}
      </div>

      {/* 4. Tab Content */}

      {/* TAB 1: OVERVIEW (Upgraded 4 Cards from Screenshot) */}
      {activeTab === 'overview' && (
        <div className="settings-grid settings-upgraded-grid">
          {/* Card 1: Operating Hours */}
          <section className="panel settings-card-rich">
            <div className="card-rich-header">
              <div className="settings-symbol-rich">⏰</div>
              <div>
                <h3>{isAr ? 'مواعيد العمل والشيفتات' : 'Business Hours'}</h3>
                <span className="card-badge-open">{isAr ? 'مواعيد نشطة' : 'Active Schedule'}</span>
              </div>
            </div>
            <p className="card-rich-desc">
              {isAr
                ? 'حدد ساعات الفتح والإغلاق وأيام الإجازات الأسبوعية. تظهر مواعيدك المعتمدة للعميل في التطبيق وصفحة الكافيه.'
                : 'Set opening, closing, and off-days. Hours appear automatically on customer mobile apps.'}
            </p>
            <div className="hours-preview-box">
              <div className="hours-row">
                <span>{isAr ? 'الأحد – الخميس (أيام العمل)' : 'Sunday – Thursday'}</span>
                <b>{isAr ? '٨:٠٠ ص — ١٢:٠٠ ص' : '8:00 AM — 12:00 AM'}</b>
              </div>
              <div className="hours-row">
                <span>{isAr ? 'الجمعة – السبت (عطلة الأسبوع)' : 'Friday – Saturday'}</span>
                <b>{isAr ? '١٠:٠٠ ص — ٢:٠٠ ص' : '10:00 AM — 2:00 AM'}</b>
              </div>
            </div>
            <div className="card-rich-footer">
              <button
                type="button"
                className="button button-primary full-width"
                onClick={() => setActiveTab('hours')}
              >
                ✎ {isAr ? 'تعديل مواعيد وجدول العمل' : 'Edit Schedule & Hours'}
              </button>
            </div>
          </section>

          {/* Card 2: Contact Information */}
          <section className="panel settings-card-rich">
            <div className="card-rich-header">
              <div className="settings-symbol-rich">📍</div>
              <div>
                <h3>{isAr ? 'معلومات التواصل والعنوان' : 'Contact & Location'}</h3>
                <span className="card-badge-verified">{isAr ? 'موثق' : 'Verified'}</span>
              </div>
            </div>
            <p className="card-rich-desc">
              {isAr
                ? 'وسائل الاتصال المباشرة، رقم الواتساب، والعنوان الدقيق الذي يراه زوار الكافيه على الخريطة.'
                : 'Direct contact numbers, WhatsApp, and exact street location displayed to patrons.'}
            </p>
            <div className="hours-preview-box">
              <div className="hours-row">
                <span>{isAr ? 'رقم الهاتف والواتساب' : 'Phone / WhatsApp'}</span>
                <b dir="ltr">{settings.phone}</b>
              </div>
              <div className="hours-row">
                <span>{isAr ? 'المنطقة والفرع' : 'Region & Branch'}</span>
                <b>{isAr ? settings.regionAr : settings.regionEn}</b>
              </div>
              <div className="hours-row">
                <span>{isAr ? 'شبكة الواي فاي للعملاء' : 'Guest Wi-Fi'}</span>
                <b>{settings.wifiSsid}</b>
              </div>
            </div>
            <div className="card-rich-footer">
              <button
                type="button"
                className="button button-primary full-width"
                onClick={() => setActiveTab('contact')}
              >
                ✎ {isAr ? 'تعديل معلومات التواصل والواي فاي' : 'Edit Contact & Wi-Fi'}
              </button>
            </div>
          </section>

          {/* Card 3: Order Reception Status */}
          <section className="panel settings-card-rich">
            <div className="card-rich-header">
              <div className="settings-symbol-rich">🛎️</div>
              <div>
                <h3>{isAr ? 'حالة استقبال الطلبات' : 'Order Reception Status'}</h3>
                <span
                  className="card-badge-status"
                  style={{ background: `${cafeStatus?.badgeColor || '#4b9a73'}20`, color: cafeStatus?.badgeColor || '#4b9a73' }}
                >
                  ● {cafeStatus?.label || (isAr ? 'مفتوح للطلب' : 'Open')}
                </span>
              </div>
            </div>
            <p className="card-rich-desc">
              {isAr
                ? 'تقدر توقف استقبال طلبات جديدة مؤقتاً في أي وقت أثناء ضغط الشيفت، أو تبدل لحالة المزدحم لإشعار العملاء.'
                : 'Instantly pause orders during peak rushes or set a busy alert to manage customer expectations.'}
            </p>
            <div className="hours-preview-box">
              <div className="open-setting">
                <span className="live-dot" style={{ background: cafeStatus?.badgeColor }} />
                <strong>{cafeStatus?.label}</strong>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: '11px', color: '#8c786a' }}>{cafeStatus?.note}</p>
            </div>
            <div className="card-rich-footer">
              <button
                type="button"
                className={`button full-width ${cafeStatus?.isOpen ? 'button-secondary' : 'button-success'}`}
                onClick={handleQuickStatusToggle}
              >
                {cafeStatus?.isOpen ? (isAr ? '⏸ إغلاق مؤقت' : '⏸ Pause Orders') : (isAr ? '▶ إعادة الفتح فوراً' : '▶ Open Orders')}
              </button>
            </div>
          </section>

          {/* Card 4: Business Profile & Branding */}
          <section className="panel settings-card-rich">
            <div className="card-rich-header">
              <div className="settings-symbol-rich">🎨</div>
              <div>
                <h3>{isAr ? 'بيانات وهوية النشاط' : 'Cafe Brand & Profile'}</h3>
                <span className="card-badge-open">{isAr ? 'استوديو الهوية' : 'Branding'}</span>
              </div>
            </div>
            <p className="card-rich-desc">
              {isAr
                ? 'إدارة اسم ووصف وصور المشروبات، الخطوط العربية المخصصة، وألوان الهوية في تطبيق العميل.'
                : 'Customize cafe logo, brand colors, custom Arabic typography, and mobile customer theme.'}
            </p>
            <div className="hours-preview-box">
              <div className="hours-row">
                <span>{isAr ? 'الاسم التجاري' : 'Brand Name'}</span>
                <b>{isAr ? settings.cafeNameAr : settings.cafeNameEn}</b>
              </div>
              <div className="hours-row">
                <span>{isAr ? 'ألوان الواجهة' : 'Theme Color'}</span>
                <span className="color-indicator-row">
                  <span className="color-swatch-mini" style={{ background: '#b96d3c' }} />
                  <b>#b96d3c ({isAr ? 'بني قهوة دافئ' : 'Warm Coffee'})</b>
                </span>
              </div>
            </div>
            <div className="card-rich-footer">
              <button
                type="button"
                className="button button-primary full-width"
                onClick={() => {
                  if (setActive) setActive('branding');
                  notify(isAr ? 'الانتقال إلى استوديو صفحة الكافيه 🎨' : 'Navigating to Cafe Profile Studio 🎨');
                }}
              >
                🎨 {isAr ? 'الانتقال إلى صفحة الكافيه ←' : 'Open Branding Studio →'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: DETAILED OPERATING HOURS SCHEDULE */}
      {activeTab === 'hours' && (
        <section className="panel settings-detail-section">
          <div className="section-title-wrap">
            <div>
              <h2>⏰ {isAr ? 'جدول مواعيد العمل والشيفتات الأسبوعية' : 'Weekly Operating Hours & Shift Schedule'}</h2>
              <p>{isAr ? 'حدد مواعيد الفتح والإغلاق لكل يوم في الأسبوع بدقة لتظهر للعميل في تطبيق الهاتف.' : 'Configure daily open and close hours for customer mobile apps.'}</p>
            </div>
            <div className="section-actions-row">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setSettings((prev) => ({
                    ...prev,
                    schedule: prev.schedule.map((d, i) =>
                      i >= 5 ? { ...d, open: '10:00', close: '02:00', isOpen: true } : { ...d, open: '08:00', close: '00:00', isOpen: true }
                    ),
                  }));
                  notify(isAr ? 'تم تطبيق القالب الافتراضي للمواعيد' : 'Applied default hours preset');
                }}
              >
                ⚡ {isAr ? 'تطبيق القالب الافتراضي' : 'Default Preset'}
              </button>
            </div>
          </div>

          <div className="schedule-table-wrap">
            <table className="clean-data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'اليوم' : 'Day'}</th>
                  <th>{isAr ? 'حالة العمل' : 'Status'}</th>
                  <th>{isAr ? 'موعد الفتح' : 'Open Time'}</th>
                  <th>{isAr ? 'موعد الإغلاق' : 'Close Time'}</th>
                  <th>{isAr ? 'الملخص المباشر' : 'Display Summary'}</th>
                </tr>
              </thead>
              <tbody>
                {settings.schedule.map((item, idx) => (
                  <tr key={item.dayEn}>
                    <td style={{ fontWeight: 'bold' }}>{isAr ? item.dayAr : item.dayEn}</td>
                    <td>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          checked={item.isOpen}
                          onChange={(e) => handleUpdateDaySchedule(idx, 'isOpen', e.target.checked)}
                        />
                        <span className="slider round" />
                        <span className="toggle-text">
                          {item.isOpen ? (isAr ? 'مفتوح للطلب' : 'Open') : (isAr ? 'إجازة أسبوعية' : 'Closed')}
                        </span>
                      </label>
                    </td>
                    <td>
                      <input
                        type="time"
                        className="date-input"
                        value={item.open}
                        disabled={!item.isOpen}
                        onChange={(e) => handleUpdateDaySchedule(idx, 'open', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="time"
                        className="date-input"
                        value={item.close}
                        disabled={!item.isOpen}
                        onChange={(e) => handleUpdateDaySchedule(idx, 'close', e.target.value)}
                      />
                    </td>
                    <td style={{ color: item.isOpen ? '#166534' : '#b91c1c', fontWeight: 'bold' }}>
                      {item.isOpen
                        ? `${item.open} — ${item.close}`
                        : (isAr ? 'مغلق (عطلة)' : 'Closed')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-footer-save">
            <button type="button" className="button button-primary" onClick={handleSaveSchedule}>
              ✓ {isAr ? 'حفظ وتحديث جدول المواعيد' : 'Save Working Hours'}
            </button>
          </div>
        </section>
      )}

      {/* TAB 3: CONTACT & BRANCH DETAILS */}
      {activeTab === 'contact' && (
        <section className="panel settings-detail-section">
          <div className="section-title-wrap">
            <div>
              <h2>📍 {isAr ? 'بيانات الفرع، وسائل التواصل والواي فاي' : 'Branch Info, Contact & Guest Wi-Fi'}</h2>
              <p>{isAr ? 'تأكد من دقة أرقام الهواتف والعنوان لسهولة تواصل العملاء وتوصيل الطلبات.' : 'Ensure accurate phone and location details for seamless customer communication.'}</p>
            </div>
          </div>

          <div className="settings-fields-grid">
            <div className="field-group">
              <label className="field-label">{isAr ? 'اسم الكافيه (عربي)' : 'Cafe Name (Arabic)'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.cafeNameAr}
                onChange={(e) => setSettings({ ...settings, cafeNameAr: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'اسم الكافيه (إنجليزي)' : 'Cafe Name (English)'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.cafeNameEn}
                onChange={(e) => setSettings({ ...settings, cafeNameEn: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'رقم هاتف الكافيه' : 'Phone Number'}</label>
              <input
                type="text"
                className="text-input"
                dir="ltr"
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'رقم الواتساب الرسمي' : 'Official WhatsApp'}</label>
              <input
                type="text"
                className="text-input"
                dir="ltr"
                value={settings.whatsapp}
                onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })}
              />
            </div>

            <div className="field-group full-width-field">
              <label className="field-label">{isAr ? 'العنوان التفصيلي للفرع' : 'Branch Detailed Address'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.addressAr}
                onChange={(e) => setSettings({ ...settings, addressAr: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'اسم شبكة الواي فاي للضيوف (SSID)' : 'Guest Wi-Fi SSID'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.wifiSsid}
                onChange={(e) => setSettings({ ...settings, wifiSsid: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'كلمة مرور الواي فاي' : 'Guest Wi-Fi Password'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.wifiPassword}
                onChange={(e) => setSettings({ ...settings, wifiPassword: e.target.value })}
              />
            </div>
          </div>

          <div className="section-footer-save">
            <button type="button" className="button button-primary" onClick={handleSaveContact}>
              ✓ {isAr ? 'حفظ بيانات التواصل والفرع' : 'Save Contact Details'}
            </button>
          </div>
        </section>
      )}

      {/* TAB 4: BAR OPERATIONS & ORDERS WORKFLOW */}
      {activeTab === 'operations' && (
        <section className="panel settings-detail-section">
          <div className="section-title-wrap">
            <div>
              <h2>☕ {isAr ? 'إعدادات تشغيل الطلبات والبار' : 'Bar Workflow & Order Settings'}</h2>
              <p>{isAr ? 'التحكم في سرعة التحضير، وسائل الدفع المعتمدة في الفرع، وتنبيهات الباريستا.' : 'Configure preparation time, payment channels, and barista alert sound.'}</p>
            </div>
          </div>

          <div className="settings-fields-grid">
            <div className="field-group">
              <label className="field-label">{isAr ? 'متوسط وقت تحضير الطلب (بالدقائق)' : 'Avg Prep Time (Minutes)'}</label>
              <input
                type="number"
                min="3"
                max="60"
                className="text-input"
                value={settings.avgPrepTimeMinutes}
                onChange={(e) => setSettings({ ...settings, avgPrepTimeMinutes: Number(e.target.value) || 10 })}
              />
              <small className="field-hint">{isAr ? 'يظهر للعميل في التطبيق عند إرسال الطلب (مثلاً: 10 - 15 دقيقة)' : 'Shown to customer upon placing an order'}</small>
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'الحد الأدنى للطلب (ج.م)' : 'Minimum Order Amount (EGP)'}</label>
              <input
                type="number"
                min="0"
                className="text-input"
                value={settings.minOrderValueEgp}
                onChange={(e) => setSettings({ ...settings, minOrderValueEgp: Number(e.target.value) || 0 })}
              />
            </div>

            <div className="field-group full-width-field">
              <div className="settings-checkboxes-box">
                <label className="custom-check-row">
                  <input
                    type="checkbox"
                    checked={settings.allowCashOnCounter}
                    onChange={(e) => setSettings({ ...settings, allowCashOnCounter: e.target.checked })}
                  />
                  <div>
                    <strong>{isAr ? 'قبول الدفع النقدي (كاش الصالة والبار)' : 'Accept In-Store Cash Payments'}</strong>
                    <small>{isAr ? 'إتاحة خيار الدفع كاش عند الاستلام من الكاشير' : 'Allow customers to pay cash at pick-up'}</small>
                  </div>
                </label>

                <label className="custom-check-row">
                  <input
                    type="checkbox"
                    checked={settings.allowDigitalPayments}
                    onChange={(e) => setSettings({ ...settings, allowDigitalPayments: e.target.checked })}
                  />
                  <div>
                    <strong>{isAr ? 'قبول الدفع الإلكتروني ومحافظ CupBack والفيزا' : 'Accept Digital & Wallet Payments'}</strong>
                    <small>{isAr ? 'الخصم التلقائي المباشر من المحفظة أو البطاقة البنكية' : 'Instant in-app credit card & wallet deduction'}</small>
                  </div>
                </label>

                <label className="custom-check-row">
                  <input
                    type="checkbox"
                    checked={settings.soundAlertsEnabled}
                    onChange={(e) => setSettings({ ...settings, soundAlertsEnabled: e.target.checked })}
                  />
                  <div>
                    <strong>{isAr ? 'تنبيه صوتي فوري عند وصول طلب جديد للبار' : 'Instant Audio Alert for New Orders'}</strong>
                    <small>{isAr ? 'إصدار نغمة تنبيه للباريستا فور قيام العميل بالطلب' : 'Play sound alert for baristas on new orders'}</small>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="section-footer-save">
            <button
              type="button"
              className="button button-primary"
              onClick={() => persistSettings(isAr ? 'تم حفظ إعدادات التشغيل ✓' : 'Operations settings saved ✓')}
            >
              ✓ {isAr ? 'حفظ إعدادات البار والطلبات' : 'Save Bar Settings'}
            </button>
          </div>
        </section>
      )}

      {/* TAB 5: FINANCIALS & TAXES */}
      {activeTab === 'financials' && (
        <section className="panel settings-detail-section">
          <div className="section-title-wrap">
            <div>
              <h2>💳 {isAr ? 'الإعدادات المالية، الضرائب وبيانات الفواتير' : 'Financial, Tax & Invoicing Settings'}</h2>
              <p>{isAr ? 'ضبط السجل التجاري والبطاقة الضريبية ونسب الضرائب المطبقة على الفواتير الرسمية.' : 'Configure VAT, commercial registration, and receipt tax credentials.'}</p>
            </div>
          </div>

          <div className="settings-fields-grid">
            <div className="field-group">
              <label className="field-label">{isAr ? 'نسبة ضريبة القيمة المضافة (VAT %)' : 'VAT Rate (%)'}</label>
              <input
                type="number"
                min="0"
                max="100"
                className="text-input"
                value={settings.vatRatePercent}
                onChange={(e) => setSettings({ ...settings, vatRatePercent: Number(e.target.value) || 0 })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'رسوم خدمة الصالة (% إن وجدت)' : 'Service Charge (%)'}</label>
              <input
                type="number"
                min="0"
                max="50"
                className="text-input"
                value={settings.serviceChargePercent}
                onChange={(e) => setSettings({ ...settings, serviceChargePercent: Number(e.target.value) || 0 })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'رقم السجل التجاري' : 'Commercial Registration #'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.commercialRegNumber}
                onChange={(e) => setSettings({ ...settings, commercialRegNumber: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">{isAr ? 'رقم البطاقة الضريبية' : 'Tax Card ID #'}</label>
              <input
                type="text"
                className="text-input"
                value={settings.taxIdNumber}
                onChange={(e) => setSettings({ ...settings, taxIdNumber: e.target.value })}
              />
            </div>
          </div>

          <div className="section-footer-save">
            <button
              type="button"
              className="button button-primary"
              onClick={() => persistSettings(isAr ? 'تم حفظ الإعدادات المالية والضريبية ✓' : 'Financial and tax settings saved ✓')}
            >
              ✓ {isAr ? 'حفظ البيانات الضريبية والمالية' : 'Save Tax & Financial Settings'}
            </button>
          </div>
        </section>
      )}

      {/* TAB 6: SECURITY, AUDIT & BACKUP */}
      {activeTab === 'backup' && (
        <section className="panel settings-detail-section">
          <div className="section-title-wrap">
            <div>
              <h2>🛡️ {isAr ? 'سجل العمليات الإدارية والنسخ الاحتياطي' : 'Security, Audit Log & JSON Backup'}</h2>
              <p>{isAr ? 'تصدير نسخة من الإعدادات المحفوظة. سجل التدقيق الإداري غير متاح في هذه الصفحة.' : 'Export the saved cafe settings. Administrative audit history is not available on this page.'}</p>
            </div>
            <button type="button" className="button button-primary" onClick={handleExportBackup}>
              📥 {isAr ? 'تصدير نسخة JSON احتياطية' : 'Export Full JSON Backup'}
            </button>
          </div>

        </section>
      )}

      {/* MODAL: CUSTOM STATUS */}
      {activeModal === 'status' && (
        <div className="modal-backdrop" onClick={() => setActiveModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>⚙ {isAr ? 'تخصيص حالة الكافيه واستقبال الطلبات' : 'Customize Cafe Reception Status'}</h2>
              <button type="button" className="close-btn" onClick={() => setActiveModal(null)}>✕</button>
            </div>
            <div className="status-modal-body">
              <label className="field-label">{isAr ? 'اختر الحالة المطلوبة:' : 'Select Desired Status:'}</label>
              <div className="status-options-grid">
                {statusOptions.map((opt) => (
                  <div
                    key={opt.key}
                    className={`status-opt-card ${tempStatusKey === opt.key ? 'selected' : ''}`}
                    onClick={() => {
                      setTempStatusKey(opt.key);
                      setTempStatusNote(isAr ? opt.descAr : opt.descEn);
                    }}
                  >
                    <span className="status-opt-icon">{opt.icon}</span>
                    <div>
                      <strong>{isAr ? opt.labelAr : opt.labelEn}</strong>
                      <small>{isAr ? opt.descAr : opt.descEn}</small>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: '14px' }}>
                <label className="field-label">{isAr ? 'رسالة توضيحية تظهر للعملاء داخل التطبيق:' : 'Customer In-App Notice:'}</label>
                <textarea
                  className="text-input textarea"
                  rows="3"
                  value={tempStatusNote}
                  onChange={(e) => setTempStatusNote(e.target.value)}
                  placeholder={isAr ? 'اكتب ملاحظة توضح حالة الكافيه...' : 'Write custom notice for customers...'}
                />
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setActiveModal(null)}>
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="button" className="button button-primary" onClick={handleSaveStatusModal}>
                {isAr ? 'تطبيق وتحديث الحالة فورياً ✓' : 'Apply Status Update ✓'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
