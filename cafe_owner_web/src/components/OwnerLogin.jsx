import { useState, useEffect } from 'react';
import {
  ownerLogin,
  platformLogin,
  getPublicAreas,
  submitPublicCafeApplication,
  acceptStaffInvitation,
} from '../utils/api.js';

export default function OwnerLogin({ onLogin }) {
  const [activeTab, setActiveTab] = useState('super_admin'); // 'super_admin' or 'cafe_owner'
  
  // Super Admin state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Cafe Owner / Staff state
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Staff Invite Activation Modal state
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite');
    if (token && token.trim()) {
      setActiveTab('cafe_owner');
      setInviteToken(token.trim());
      setShowInviteModal(true);
    }
  }, []);

  // Public Cafe Application state
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [publicAreas, setPublicAreas] = useState([]);
  const [applySuccess, setApplySuccess] = useState('');
  const [applyForm, setApplyForm] = useState({
    cafeNameAr: '',
    category: 'مقهى مختص',
    areaId: '',
    addressDetails: '',
    ownerName: '',
    ownerPhone: '',
    ownerPassword: '',
    commercialRegNo: '',
    taxCardNo: ''
  });

  useEffect(() => {
    if (showApplyModal && publicAreas.length === 0) {
      getPublicAreas()
        .then((res) => setPublicAreas(res?.data || []))
        .catch(() => {});
    }
  }, [showApplyModal, publicAreas.length]);

  async function handleApplySubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setApplySuccess('');
    try {
      await submitPublicCafeApplication(applyForm);
      setApplySuccess('تم إرسال طلب انضمام الكافيه بنجاح! سيتم مراجعته وتفعيله من إدارة المنصة قريباً.');
      setApplyForm({
        cafeNameAr: '',
        category: 'مقهى مختص',
        areaId: '',
        addressDetails: '',
        ownerName: '',
        ownerPhone: '',
        ownerPassword: '',
        commercialRegNo: '',
        taxCardNo: ''
      });
    } catch (err) {
      setError(err.message || 'تعذر إرسال طلب الانضمام');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await platformLogin(adminEmail, adminPassword);
      onLogin({ role: 'platform_admin', name: res.data?.name || 'مالك المنصة' });
    } catch (err) {
      setError(err.message || 'فشل تسجيل الدخول لمالك المنصة.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOwnerSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await ownerLogin(ownerPhone, ownerPassword);
      onLogin({
        role: res.data?.role || 'cafe_owner',
        roleKey: res.data?.roleKey || 'owner',
        roleLabel: res.data?.roleLabel || 'مالك الكافيه',
        permissions: Array.isArray(res.data?.permissions) ? res.data.permissions : [],
        cafeId: res.data?.cafeId,
        name: res.data?.name,
      });
    } catch (err) {
      setError(err.message || 'فشل تسجيل الدخول لإدارة الكافيه.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptInvite(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInviteSuccess('');
    try {
      await acceptStaffInvitation(inviteToken.trim(), invitePassword);
      setInviteSuccess('تم تفعيل حساب الموظف بنجاح! يمكنك الآن تسجيل الدخول برقم هاتفك وكلمة المرور الجديدة.');
      setInvitePassword('');
      if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch (err) {
      setError(err.message || 'تعذر تفعيل رابط الدعوة.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main dir="rtl" style={pageStyle}>
      <div style={cardStyle}>
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={logoBadgeStyle}>☕ CupBack</div>
          <h1 style={{ margin: '8px 0 4px', fontSize: 24, color: '#352216' }}>بوابة إدارة CupBack</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#7c6858' }}>منصة القهوة المختصة والتحكم المركزي الموحد</p>
        </div>

        {/* Tab Switcher */}
        <div style={tabContainerStyle}>
          <button
            type="button"
            onClick={() => { setActiveTab('super_admin'); setError(''); }}
            style={{
              ...tabButtonStyle,
              background: activeTab === 'super_admin' ? '#352216' : 'transparent',
              color: activeTab === 'super_admin' ? '#ffffff' : '#7c6858',
              fontWeight: activeTab === 'super_admin' ? 700 : 500,
            }}
          >
            👑 مالك المنصة (Super Admin)
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('cafe_owner'); setError(''); }}
            style={{
              ...tabButtonStyle,
              background: activeTab === 'cafe_owner' ? '#b96d3c' : 'transparent',
              color: activeTab === 'cafe_owner' ? '#ffffff' : '#7c6858',
              fontWeight: activeTab === 'cafe_owner' ? 700 : 500,
            }}
          >
            ☕ إدارة الكافيه (Cafe Owner)
          </button>
        </div>

        {error && (
          <div role="alert" style={alertBoxStyle}>
            ⚠️ {error}
          </div>
        )}

        {/* Super Admin Login Form */}
        {activeTab === 'super_admin' && (
          <form onSubmit={handleAdminSubmit} style={{ display: 'grid', gap: 14 }}>
            <div style={infoBannerStyle}>
              تحكم كامل في كافة الكافيهات، والتحليلات الحية، والمستخدمين، والإيجارات، والنسب، والتحصيل المالي، والثيمات.
            </div>

            <label style={labelStyle}>
              البريد الإلكتروني لمالك المنصة
              <input
                required
                type="email"
                autoComplete="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              كلمة المرور
              <input
                required
                type="password"
                autoComplete="current-password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                style={inputStyle}
              />
            </label>

            <button disabled={busy} type="submit" style={submitAdminBtnStyle}>
              {busy ? 'جارٍ التحقق…' : 'تسجيل دخول مالك المنصة (Super Admin) ←'}
            </button>

          </form>
        )}

        {/* Cafe Owner Login Form */}
        {activeTab === 'cafe_owner' && (
          <form onSubmit={handleOwnerSubmit} style={{ display: 'grid', gap: 14 }}>
            <div style={{ ...infoBannerStyle, background: '#fdf6f0', borderColor: '#ecdccf' }}>
              إدارة الكافيه: تتبع الطلبات الحية، تعديل المنتجات والأسعار، المخزون، ونسب الولاء.
            </div>

            <label style={labelStyle}>
              رقم هاتف الكافيه المسجل
              <input
                required
                type="tel"
                autoComplete="username"
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value)}
                style={inputStyle}
              />
            </label>

            <label style={labelStyle}>
              كلمة المرور
              <input
                required
                type="password"
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                style={inputStyle}
              />
            </label>

            <button disabled={busy} type="submit" style={submitOwnerBtnStyle}>
              {busy ? 'جارٍ التحقق…' : 'دخول إدارة الكافيه ←'}
            </button>

          </form>
        )}

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #ede4da', textAlign: 'center', display: 'grid', gap: 8 }}>
          <button
            type="button"
            onClick={() => { setError(''); setInviteSuccess(''); setShowInviteModal(true); }}
            style={{ background: 'transparent', border: '1px solid #dccfc1', color: '#5c483a', borderRadius: 10, padding: '8px 14px', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'Cairo, sans-serif' }}
          >
            ✉️ لديك دعوة موظف؟ فعّل حسابك وكلمة المرور
          </button>
          <button
            type="button"
            onClick={() => { setError(''); setApplySuccess(''); setShowApplyModal(true); }}
            style={{ background: 'transparent', border: '1px solid #b96d3c', color: '#b96d3c', borderRadius: 10, padding: '8px 14px', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'Cairo, sans-serif' }}
          >
            ☕ هل تملك كافيه؟ سجّل طلب انضمام لـ CupBack
          </button>
        </div>
      </div>

      {showInviteModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(20,12,8,0.6)', display: 'grid', placeItems: 'center', zIndex: 1200, padding: 16 }}
          onClick={() => setShowInviteModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAcceptInvite}
            style={{ background: '#fff', borderRadius: 18, padding: 24, width: '100%', maxWidth: 420, display: 'grid', gap: 12 }}
          >
            <h3 style={{ margin: 0, fontSize: 17, color: '#352216' }}>✉️ تفعيل دعوة موظف الكافيه</h3>
            {error && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 700 }}>{error}</div>}
            {inviteSuccess && <div style={{ color: '#166534', fontSize: 12.5, fontWeight: 700, background: '#f0fdf4', padding: 10, borderRadius: 8 }}>{inviteSuccess}</div>}

            <label style={labelStyle}>
              رمز الدعوة *
              <input required dir="ltr" value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} style={inputStyle} placeholder="الصق رمز الدعوة المرسل من مالك الكافيه" />
            </label>
            <label style={labelStyle}>
              كلمة المرور الجديدة (12 حرفاً على الأقل) *
              <input required type="password" minLength={12} value={invitePassword} onChange={(e) => setInvitePassword(e.target.value)} style={inputStyle} />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" onClick={() => setShowInviteModal(false)} style={{ ...tabButtonStyle, background: '#f3ebe2', padding: '10px 16px' }}>إغلاق</button>
              <button type="submit" disabled={busy} style={{ ...submitOwnerBtnStyle, marginTop: 0, padding: '10px 18px' }}>
                {busy ? 'جارٍ التفعيل...' : 'تفعيل الحساب ✓'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showApplyModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(20,12,8,0.6)', display: 'grid', placeItems: 'center', zIndex: 1200, padding: 16 }}
          onClick={() => setShowApplyModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleApplySubmit}
            style={{ background: '#fff', borderRadius: 18, padding: 24, width: '100%', maxWidth: 460, maxHeight: '90vh', overflowY: 'auto', display: 'grid', gap: 10 }}
          >
            <h3 style={{ margin: 0, fontSize: 17, color: '#352216' }}>📥 طلب انضمام كافيه جديد</h3>
            {error && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 700 }}>{error}</div>}
            {applySuccess && <div style={{ color: '#166534', fontSize: 12.5, fontWeight: 700, background: '#f0fdf4', padding: 10, borderRadius: 8 }}>{applySuccess}</div>}

            <label style={labelStyle}>اسم الكافيه *<input required value={applyForm.cafeNameAr} onChange={(e) => setApplyForm({ ...applyForm, cafeNameAr: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>
              المدينة والمنطقة *
              <select required value={applyForm.areaId} onChange={(e) => setApplyForm({ ...applyForm, areaId: e.target.value })} style={inputStyle}>
                <option value="">اختر المنطقة...</option>
                {publicAreas.map((a) => (
                  <option key={a.id} value={a.id}>{a.cityNameAr} - {a.nameAr}</option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>العنوان التفصيلي<input value={applyForm.addressDetails} onChange={(e) => setApplyForm({ ...applyForm, addressDetails: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>اسم المالك *<input required value={applyForm.ownerName} onChange={(e) => setApplyForm({ ...applyForm, ownerName: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>هاتف المالك (للدخول) *<input required dir="ltr" value={applyForm.ownerPhone} onChange={(e) => setApplyForm({ ...applyForm, ownerPhone: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>كلمة المرور *<input required type="password" minLength={6} value={applyForm.ownerPassword} onChange={(e) => setApplyForm({ ...applyForm, ownerPassword: e.target.value })} style={inputStyle} /></label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label style={labelStyle}>السجل التجاري<input dir="ltr" value={applyForm.commercialRegNo} onChange={(e) => setApplyForm({ ...applyForm, commercialRegNo: e.target.value })} style={inputStyle} /></label>
              <label style={labelStyle}>البطاقة الضريبية<input dir="ltr" value={applyForm.taxCardNo} onChange={(e) => setApplyForm({ ...applyForm, taxCardNo: e.target.value })} style={inputStyle} /></label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" onClick={() => setShowApplyModal(false)} style={{ ...tabButtonStyle, background: '#f3ebe2', padding: '10px 16px' }}>إغلاق</button>
              <button type="submit" disabled={busy} style={{ ...submitOwnerBtnStyle, marginTop: 0, padding: '10px 18px' }}>
                {busy ? 'جاري الإرسال...' : 'إرسال الطلب'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

const pageStyle = {
  minHeight: '100vh',
  display: 'grid',
  placeItems: 'center',
  background: 'linear-gradient(135deg, #f7f3ee 0%, #ecdccf 100%)',
  fontFamily: 'Cairo, sans-serif',
  padding: 24
};

const cardStyle = {
  width: 'min(480px, 100%)',
  padding: '32px 28px',
  borderRadius: 24,
  background: '#ffffff',
  boxShadow: '0 20px 60px rgba(53, 34, 22, 0.15)',
  boxSizing: 'border-box'
};

const logoBadgeStyle = {
  display: 'inline-block',
  background: '#352216',
  color: '#f3c78d',
  fontWeight: 800,
  fontSize: 14,
  padding: '6px 16px',
  borderRadius: 20
};

const tabContainerStyle = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  background: '#f3ebe2',
  borderRadius: 14,
  padding: 4,
  marginBottom: 18
};

const tabButtonStyle = {
  border: 0,
  padding: '10px 8px',
  borderRadius: 10,
  cursor: 'pointer',
  fontSize: 13,
  transition: 'all 0.2s ease'
};

const labelStyle = {
  display: 'block',
  fontSize: 13,
  fontWeight: 700,
  color: '#352216'
};

const inputStyle = {
  display: 'block',
  boxSizing: 'border-box',
  width: '100%',
  marginTop: 6,
  padding: '12px 14px',
  border: '1px solid #dccfc1',
  borderRadius: 12,
  font: 'inherit',
  fontSize: 14,
  outline: 'none',
  background: '#faf7f4'
};

const submitAdminBtnStyle = {
  border: 0,
  borderRadius: 12,
  padding: 14,
  color: '#fff',
  background: '#352216',
  fontWeight: 700,
  fontSize: 15,
  cursor: 'pointer',
  marginTop: 6
};

const submitOwnerBtnStyle = {
  border: 0,
  borderRadius: 12,
  padding: 14,
  color: '#fff',
  background: '#b96d3c',
  fontWeight: 700,
  fontSize: 15,
  cursor: 'pointer',
  marginTop: 6
};

const infoBannerStyle = {
  fontSize: 12,
  color: '#5c483a',
  background: '#fbf9f6',
  border: '1px solid #ede4da',
  borderRadius: 10,
  padding: '10px 12px',
  lineHeight: 1.5
};

const alertBoxStyle = {
  color: '#b42318',
  background: '#fef3f2',
  border: '1px solid #fee4e2',
  borderRadius: 10,
  padding: '10px 14px',
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 14
};
