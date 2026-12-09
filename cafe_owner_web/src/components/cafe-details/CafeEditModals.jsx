import { useState } from 'react';
import { updatePlatformCafeProfile, updatePlatformCafeOwner, savePlatformContract } from '../../utils/api.js';
import { primaryCollectBtnStyle, backBtnStyle, sortSelectStyle } from './styles.js';

const overlayStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(20, 12, 8, 0.55)',
  display: 'grid',
  placeItems: 'center',
  zIndex: 1200,
  padding: 16
};

const modalStyle = {
  background: '#fff',
  borderRadius: 16,
  padding: 22,
  width: '100%',
  maxWidth: 460,
  border: '1px solid #ebdcd0',
  boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
  dir: 'rtl'
};

const fieldStyle = {
  display: 'grid',
  gap: 5,
  fontSize: 12,
  fontWeight: 700,
  color: '#5a4638'
};

export function EditCafeProfileModal({ cafe, onClose, onSaved }) {
  const [nameAr, setNameAr] = useState(cafe.nameAr || '');
  const [nameEn, setNameEn] = useState(cafe.nameEn || '');
  const [category, setCategory] = useState(cafe.category || 'مقهى مختص');
  const [location, setLocation] = useState(cafe.location || '');
  const [phone, setPhone] = useState(cafe.phone || '');
  const [requiredOrdersForReward, setRequiredOrdersForReward] = useState(cafe.requiredOrdersForReward ?? 5);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await updatePlatformCafeProfile(cafe.id, {
        nameAr,
        nameEn,
        category,
        location,
        phone,
        requiredOrdersForReward: Number(requiredOrdersForReward)
      });
      onSaved();
      onClose();
    } catch (error) {
      setErr(error.message || 'فشل حفظ البيانات');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={overlayStyle} onClick={onClose}>
      <form style={modalStyle} onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3 style={{ margin: '0 0 14px', fontSize: 17, color: '#251710' }}>✏️ تعديل بيانات الكافيه</h3>
        {err && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={fieldStyle}>
            اسم الكافيه بالعربي
            <input required value={nameAr} onChange={(e) => setNameAr(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            اسم الكافيه بالإنجليزية
            <input dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            التصنيف
            <input value={category} onChange={(e) => setCategory(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            العنوان
            <input value={location} onChange={(e) => setLocation(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            الهاتف
            <input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            عدد الأختام المطلوب لمكافأة الولاء
            <input type="number" min={1} max={30} value={requiredOrdersForReward} onChange={(e) => setRequiredOrdersForReward(e.target.value)} style={sortSelectStyle} />
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={backBtnStyle}>إلغاء</button>
          <button type="submit" disabled={saving} style={primaryCollectBtnStyle}>
            {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function EditContractModal({ cafeId, contract, onClose, onSaved }) {
  const [monthlyFee, setMonthlyFee] = useState(contract?.monthlyFee ?? 0);
  const [commissionPercent, setCommissionPercent] = useState(
    contract?.commissionBps !== undefined ? Number(contract.commissionBps) / 100 : 0
  );
  const [fixedFee, setFixedFee] = useState(contract?.fixedFeePerOrder ?? 2);
  const [billingCycleDay, setBillingCycleDay] = useState(contract?.billingCycleDay ?? 1);
  const [notes, setNotes] = useState(contract?.notes || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await savePlatformContract({
        id: contract?.id,
        cafeId,
        monthlyFee: Number(monthlyFee),
        commissionBps: Math.round(Number(commissionPercent) * 100),
        fixedFee: Number(fixedFee),
        billingCycleDay: Number(billingCycleDay),
        notes
      });
      onSaved();
      onClose();
    } catch (error) {
      setErr(error.message || 'فشل تحديث العقد');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={overlayStyle} onClick={onClose}>
      <form style={modalStyle} onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3 style={{ margin: '0 0 14px', fontSize: 17, color: '#251710' }}>📜 تعديل شروط العقد</h3>
        {err && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={fieldStyle}>
            الاشتراك الشهري (ج.م)
            <input type="number" min={0} step="0.01" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            نسبة عمولة المنصة (%)
            <input type="number" min={0} max={100} step="0.1" value={commissionPercent} onChange={(e) => setCommissionPercent(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            الرسم الثابت لكل طلب (ج.م)
            <input type="number" min={0} step="0.5" value={fixedFee} onChange={(e) => setFixedFee(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            يوم دورة الفوترة
            <input type="number" min={1} max={28} value={billingCycleDay} onChange={(e) => setBillingCycleDay(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={fieldStyle}>
            ملاحظات العقد
            <input value={notes} onChange={(e) => setNotes(e.target.value)} style={sortSelectStyle} />
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={backBtnStyle}>إلغاء</button>
          <button type="submit" disabled={saving} style={primaryCollectBtnStyle}>
            {saving ? 'جاري الحفظ...' : 'حفظ العقد'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function EditOwnerModal({ cafeId, owner, onClose, onSaved }) {
  const [displayName, setDisplayName] = useState(owner?.displayName || '');
  const [isActive, setIsActive] = useState(owner?.isActive !== false);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      await updatePlatformCafeOwner(cafeId, {
        displayName,
        isActive,
        newPassword: newPassword.trim() ? newPassword : null
      });
      onSaved();
      onClose();
    } catch (error) {
      setErr(error.message || 'فشل تحديث حساب المالك');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={overlayStyle} onClick={onClose}>
      <form style={modalStyle} onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3 style={{ margin: '0 0 14px', fontSize: 17, color: '#251710' }}>🔑 إدارة حساب مالك الكافيه</h3>
        {err && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={fieldStyle}>
            اسم المالك
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} style={sortSelectStyle} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710' }}>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            الحساب مفعل ويسمح بتسجيل الدخول
          </label>
          <label style={fieldStyle}>
            تعيين كلمة مرور جديدة (اختياري)
            <input type="password" minLength={6} placeholder="اتركه فارغاً للإبقاء على الحالية" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={sortSelectStyle} />
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={backBtnStyle}>إلغاء</button>
          <button type="submit" disabled={saving} style={primaryCollectBtnStyle}>
            {saving ? 'جاري الحفظ...' : 'حفظ الحساب'}
          </button>
        </div>
      </form>
    </div>
  );
}
