import { useMemo, useState } from 'react';
import { ROLE_PRESETS, STAFF_PERMISSIONS } from '../../data/ownerDashboardData.js';
import { exportStaffToCSV, exportStaffToExcel } from '../../utils/exporters.js';
import { PageHeading } from '../common/DashboardPrimitives.jsx';

function StaffPage({
  staff = [],
  cafeName = '',
  branchName = '',
  isOwner = true,
  loading = false,
  onToggleStatus,
  onRemove,
  openModal,
  notify,
  lang = 'ar',
  t,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [openMenuId, setOpenMenuId] = useState('');

  const fmtNum = (n) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(n);

  const permLabelsMap = useMemo(() => {
    const m = {};
    STAFF_PERMISSIONS.forEach((p) => {
      m[p.key] = lang === 'ar' ? p.label : p.labelEn;
    });
    return m;
  }, [lang]);

  const activeCount = staff.filter((s) => s.status === 'active').length;
  const invitedCount = staff.filter((s) => s.status === 'invited').length;
  const suspendedCount = staff.filter((s) => s.status === 'suspended').length;
  const payrollGrantedCount = staff.filter((s) => (s.permissions || []).includes('payroll')).length;
  const blockGrantedCount = staff.filter((s) => (s.permissions || []).includes('customer_block')).length;

  const statusTabs = [
    { id: 'all', icon: '👥', label: t('staffFilterAll'), count: staff.length },
    { id: 'active', icon: '🟢', label: t('staffFilterActive'), count: activeCount },
    { id: 'invited', icon: '✉️', label: t('staffFilterInvited'), count: invitedCount },
    { id: 'suspended', icon: '⏸️', label: t('staffFilterSuspended'), count: suspendedCount },
  ];

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((person) => {
      if (statusFilter !== 'all' && person.status !== statusFilter) return false;
      if (roleFilter !== 'all' && person.roleKey !== roleFilter) return false;
      if (!q) return true;
      const permText = (person.permissions || []).map((k) => permLabelsMap[k] || k).join(' ');
      const hay = `${person.name} ${person.nameEn || ''} ${person.roleLabel} ${person.roleLabelEn || ''} ${person.phone} ${person.email || ''} ${permText}`.toLowerCase();
      return hay.includes(q);
    });
  }, [staff, statusFilter, roleFilter, search, permLabelsMap]);

  return (
    <>
      <PageHeading
        eyebrow={t('staffEyebrow')}
        title={t('staffMainTitle')}
        description={t('staffMainDesc')}
      >
        <div className="header-export-actions">
          <button
            type="button"
            className="export-pill-btn excel-btn"
            onClick={() => {
              exportStaffToExcel(filteredStaff, {
                cafeName: cafeName || t('cafeName'),
                branchName: branchName || t('branchName'),
                lang,
                filterLabel: statusTabs.find((s) => s.id === statusFilter)?.label || t('staffFilterAll'),
                permLabels: permLabelsMap,
              });
              notify(lang === 'ar' ? 'تم تنزيل كشف الموظفين والصلاحيات Excel 📊' : 'Staff Excel report downloaded 📊');
            }}
          >
            📊 Excel
          </button>
          <button
            type="button"
            className="export-pill-btn"
            onClick={() => {
              exportStaffToCSV(filteredStaff, { lang, permLabels: permLabelsMap });
              notify(lang === 'ar' ? 'تم تنزيل ملف CSV الموظفين 📄' : 'Staff CSV downloaded 📄');
            }}
          >
            📄 CSV
          </button>
        </div>

        {isOwner && (
          <button
            className="button button-primary"
            onClick={() => openModal({ type: 'staff' })}
          >
            {t('staffAddBtn')}
          </button>
        )}
      </PageHeading>

      {/* 4 Live Staff & RBAC KPI Cards */}
      <div className="stats-grid customer-stats-grid">
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.14)', color: '#b96d3c' }}>👥</span>
            <span className="stat-tag fire-tag">{branchName || (lang === 'ar' ? 'الفرع الرئيسي' : 'Main Branch')}</span>
          </div>
          <div className="stat-card-title">{t('staffKpiTotal')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{loading ? '...' : fmtNum(staff.length)}</span>
            <span className="stat-unit">{lang === 'ar' ? 'موظفين' : 'members'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{cafeName || t('cafeName')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(67, 131, 106, 0.14)', color: '#2e7d32' }}>✓</span>
            <span className="stat-tag success-tag">
              {staff.length > 0 ? Math.round((activeCount / staff.length) * 100) : 0}% {lang === 'ar' ? 'نشط' : 'active'}
            </span>
          </div>
          <div className="stat-card-title">{t('staffKpiActive')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number text-success">{fmtNum(activeCount)}</span>
            <span className="stat-unit">/ {fmtNum(staff.length)}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('staffKpiActiveSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(217, 119, 6, 0.12)', color: '#d97706' }}>🔐</span>
            <span className="stat-tag" style={{ background: '#fef3c7', color: '#92400e' }}>
              {fmtNum(invitedCount)} {lang === 'ar' ? 'مدعو' : 'invited'}
            </span>
          </div>
          <div className="stat-card-title">{t('staffKpiSuspended')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{fmtNum(suspendedCount + invitedCount)}</span>
            <span className="stat-unit">{lang === 'ar' ? 'حسابات' : 'accounts'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('staffKpiSuspendedSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(124, 58, 237, 0.12)', color: '#7c3aed' }}>🛡️</span>
            <span className="stat-tag" style={{ background: '#f3e8ff', color: '#6b21a8' }}>
              {lang === 'ar' ? 'محمية للمالك' : 'Owner Shield'}
            </span>
          </div>
          <div className="stat-card-title">{t('staffKpiSensitive')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{fmtNum(payrollGrantedCount)}</span>
            <span className="stat-unit">{lang === 'ar' ? `رواتب · ${fmtNum(blockGrantedCount)} حظر` : `payroll · ${fmtNum(blockGrantedCount)} block`}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('staffKpiSensitiveSub')}</span>
          </div>
        </div>
      </div>

      {/* RBAC & V1 Scope Policy Banner */}
      <div className="proximity-policy-banner offers-policy-banner">
        <div className="policy-badge-icon">🛡️</div>
        <div className="policy-content">
          <strong>{t('staffPolicyHeader')}</strong>
          <div className="policy-grid">
            <div className="policy-pill">
              <span className="pill-dot" />
              <span>{t('staffPolicyIsolation')}</span>
            </div>
            <div className="policy-pill">
              <span className="pill-dot" />
              <span>{t('staffPolicyPayroll')}</span>
            </div>
            <div className="policy-pill">
              <span className="pill-dot" />
              <span>{t('staffPolicyBackend')}</span>
            </div>
            <div className="policy-pill">
              <span className="pill-dot" />
              <span>{t('staffPolicyV1Scope')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Status Filter Ribbon */}
      <div className="menu-categories-ribbon">
        {statusTabs.map((tab) => (
          <button
            key={tab.id}
            className={`cat-pill-btn ${statusFilter === tab.id ? 'active' : ''}`}
            onClick={() => setStatusFilter(tab.id)}
          >
            <span className="cat-icon">{tab.icon}</span>
            <span className="cat-label">{tab.label}</span>
            <span className="cat-count-badge">{fmtNum(tab.count)}</span>
          </button>
        ))}
      </div>

      {/* Search & Role Toolbar */}
      <div className="menu-toolbar-pro">
        <div className="menu-search-wrap">
          <span className="search-icon">⌕</span>
          <input
            type="text"
            className="menu-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('staffSearchPlaceholder')}
          />
          {search && (
            <button className="clear-search-btn" onClick={() => setSearch('')}>✕</button>
          )}
        </div>

        <div className="menu-toolbar-controls">
          <div className="sort-selector-wrap">
            <label className="sort-label">🏷️ {lang === 'ar' ? 'الدور:' : 'Role:'}</label>
            <select
              className="menu-select-box"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">{lang === 'ar' ? 'كل الأدوار' : 'All Roles'}</option>
              <option value="cafe_manager">{lang === 'ar' ? 'مدير فرع' : 'Branch Manager'}</option>
              <option value="barista">{lang === 'ar' ? 'باريستا' : 'Barista'}</option>
              <option value="cashier">{lang === 'ar' ? 'كاشير' : 'Cashier'}</option>
              <option value="custom">{lang === 'ar' ? 'مخصص' : 'Custom'}</option>
            </select>
          </div>

          <div className="items-counter-chip">
            <b>{fmtNum(filteredStaff.length)}</b> {lang === 'ar' ? 'موظف' : 'staff'}
          </div>
        </div>
      </div>

      {/* Staff & Permissions Table */}
      <section className="panel customers-table-panel staff-table-panel">
        {filteredStaff.length > 0 ? (
          <div className="table-wrap staff-table-wrap">
            <table className="customers-table-pro">
              <thead>
                <tr>
                  <th>{lang === 'ar' ? 'الموظف' : 'Employee'}</th>
                  <th>{lang === 'ar' ? 'الدور الوظيفي' : 'Role'}</th>
                  <th>{lang === 'ar' ? 'الصلاحيات المسندة (RBAC)' : 'Assigned Permissions'}</th>
                  <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th>{lang === 'ar' ? 'آخر نشاط' : 'Last Activity'}</th>
                  <th>{lang === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaff.map((person) => {
                  const isMenuOpen = openMenuId === person.id;
                  const perms = person.permissions || [];
                  const displayPerms = perms.slice(0, 4);
                  const extraCount = perms.length - displayPerms.length;
                  const empName = lang === 'ar' ? person.name : (person.nameEn || person.name);

                  return (
                    <tr key={person.id} className="customer-row-pro">
                      <td>
                        <div className="customer-cell-pro">
                          <div className={`customer-avatar-pro ${person.roleKey === 'cafe_manager' ? 'vip' : person.status === 'suspended' ? 'at_risk' : 'returning'}`}>
                            {empName[0]}
                          </div>
                          <div className="customer-identity">
                            <strong>{empName}</strong>
                            <span className="customer-phone">{person.maskedPhone || person.phone}</span>
                            {person.email && <small className="staff-email-sub">{person.email}</small>}
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className={`segment-tag-pro ${person.roleKey === 'cafe_manager' ? 'vip' : 'returning'}`}>
                          {lang === 'ar'
                            ? (person.roleLabel && person.roleLabel !== person.roleKey
                                ? person.roleLabel
                                : (ROLE_PRESETS[person.roleKey]?.label.split(' (')[0] || person.roleLabel))
                            : (person.roleLabelEn || ROLE_PRESETS[person.roleKey]?.labelEn || person.roleLabel)}
                        </span>
                      </td>

                      <td>
                        <div className="staff-perms-cell">
                          <div className="staff-perm-chips">
                            {displayPerms.map((pk) => {
                              const def = STAFF_PERMISSIONS.find((d) => d.key === pk);
                              return (
                                <span
                                  key={pk}
                                  className={`staff-perm-chip ${def?.sensitive ? 'sensitive' : ''}`}
                                >
                                  {def?.sensitive ? '🔒 ' : ''}{permLabelsMap[pk] || pk}
                                </span>
                              );
                            })}
                            {extraCount > 0 && (
                              <span className="staff-perm-more">+{fmtNum(extraCount)}</span>
                            )}
                          </div>
                          {isOwner && (
                            <button
                              type="button"
                              className="grant-discount-link"
                              onClick={() => openModal({ type: 'staff', employee: person, initialTab: 'perms' })}
                            >
                              🔐 {lang === 'ar' ? 'تعديل الصلاحيات' : 'Edit Permissions'}
                            </button>
                          )}
                        </div>
                      </td>

                      <td>
                        <span className={`status-pill ${person.status === 'active' ? 'completed' : person.status === 'invited' ? 'preparing' : 'rejected'}`}>
                          <i />
                          {person.status === 'active'
                            ? (lang === 'ar' ? 'نشط' : 'Active')
                            : person.status === 'invited'
                            ? (lang === 'ar' ? 'مدعو' : 'Invited')
                            : (lang === 'ar' ? 'موقوف' : 'Suspended')}
                        </span>
                      </td>

                      <td>
                        <span className="last-visit-tag">
                          {person.lastActivityAt
                            ? new Date(person.lastActivityAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })
                            : (lang === 'ar' ? (person.lastActivity || '—') : (person.lastActivityEn || person.lastActivity || '—'))}
                        </span>
                      </td>

                      <td>
                        <div className="staff-row-actions">
                          <button
                            type="button"
                            className="customer-view-profile-btn"
                            onClick={() => openModal({ type: 'staff_activity', employee: person })}
                          >
                            📋 {lang === 'ar' ? 'النشاط' : 'Activity'}
                          </button>

                          {isOwner && (
                            <div className="offer-menu-wrap">
                            <button
                              type="button"
                              className="dots"
                              aria-label="Employee options"
                              onClick={() => setOpenMenuId(isMenuOpen ? '' : person.id)}
                            >
                              ···
                            </button>
                            {isMenuOpen && (
                              <div className="offer-dropdown-menu" onMouseLeave={() => setOpenMenuId('')}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId('');
                                    openModal({ type: 'staff', employee: person });
                                  }}
                                >
                                  ✎ {lang === 'ar' ? 'تعديل البيانات' : 'Edit Profile'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId('');
                                    openModal({ type: 'staff', employee: person, initialTab: 'perms' });
                                  }}
                                >
                                  🔐 {lang === 'ar' ? 'تعديل الصلاحيات' : 'Edit Permissions'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId('');
                                    openModal({ type: 'staff_activity', employee: person });
                                  }}
                                >
                                  📋 {lang === 'ar' ? 'عرض سجل النشاط' : 'View Activity Log'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId('');
                                    onToggleStatus(person.id);
                                  }}
                                >
                                  {person.status === 'active'
                                    ? (lang === 'ar' ? '⏸ إيقاف الحساب' : '⏸ Suspend Account')
                                    : (lang === 'ar' ? '▶ إعادة تفعيل الحساب' : '▶ Reactivate Account')}
                                </button>
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => {
                                    setOpenMenuId('');
                                    onRemove(person.id);
                                  }}
                                >
                                  🗑 {lang === 'ar' ? 'إزالة من الكافيه' : 'Remove from Cafe'}
                                </button>
                              </div>
                            )}
                          </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state-pro">
            <div className="empty-state-icon">👥</div>
            <h3>{lang === 'ar' ? 'لا يوجد موظفون مطابقون للتصفية' : 'No matching team members'}</h3>
            <p>{lang === 'ar' ? 'جرّب تغيير حالة الحساب أو الدور أو البحث باسم آخر.' : 'Try changing filters or searching a different name.'}</p>
            <div className="empty-state-actions">
              <button
                className="button button-secondary"
                onClick={() => {
                  setStatusFilter('all');
                  setRoleFilter('all');
                  setSearch('');
                }}
              >
                ↻ {lang === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
              </button>
              <button className="button button-primary" onClick={() => openModal({ type: 'staff' })}>
                {t('staffAddBtn')}
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export default StaffPage;
