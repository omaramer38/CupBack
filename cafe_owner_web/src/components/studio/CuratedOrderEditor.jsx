import { useMemo, useState } from 'react';

const PRESET_COUNTS = [3, 5, 10, 15, 20];

function resolveDefaultItemLabel(item) {
  if (!item) return '';
  return item.nameAr || item.name || item.title || item.nameEn || item.id || '';
}

export default function CuratedOrderEditor({
  title = 'ترتيب العرض في التطبيق',
  entityLabel = 'عنصر',
  entityPluralLabel = 'عناصر',
  form = {},
  setForm,
  pinnedFieldKey = 'pinnedCafeIds',
  items = [],
  formatItemLabel,
  inputStyle = {},
  sortSelectStyle = {},
  actionBtnStyle = {},
}) {
  const [filterText, setFilterText] = useState('');
  const [selectedCandidateId, setSelectedCandidateId] = useState('');

  const orderMode = form?.orderMode === 'pinned_then_random' ? 'pinned_then_random' : 'random';
  const pinnedCount = Math.max(0, Math.min(50, Number(form?.pinnedCount ?? 10) || 0));
  const pinnedIds = Array.isArray(form?.[pinnedFieldKey]) ? form[pinnedFieldKey] : [];

  const itemsById = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      if (item?.id) map.set(String(item.id), item);
    }
    return map;
  }, [items]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const availableCandidates = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return items.filter((item) => {
      if (!item?.id || pinnedSet.has(String(item.id))) return false;
      if (!q) return true;
      const label = (formatItemLabel ? formatItemLabel(item) : resolveDefaultItemLabel(item)).toLowerCase();
      return label.includes(q) || String(item.id).toLowerCase().includes(q);
    });
  }, [items, pinnedSet, filterText, formatItemLabel]);

  const effectiveCandidateId =
    selectedCandidateId && availableCandidates.some((c) => String(c.id) === selectedCandidateId)
      ? selectedCandidateId
      : (availableCandidates[0]?.id ? String(availableCandidates[0].id) : '');

  function updatePinnedList(nextList) {
    setForm?.((prev) => ({
      ...prev,
      [pinnedFieldKey]: nextList.slice(0, 50),
    }));
  }

  function handleAddCandidate(targetId = effectiveCandidateId) {
    const cleanId = String(targetId || '').trim();
    if (!cleanId || pinnedSet.has(cleanId) || pinnedIds.length >= 50) return;
    updatePinnedList([...pinnedIds, cleanId]);
    setSelectedCandidateId('');
  }

  function handleMove(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= pinnedIds.length) return;
    const next = [...pinnedIds];
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    updatePinnedList(next);
  }

  function handleRemove(index) {
    updatePinnedList(pinnedIds.filter((_, idx) => idx !== index));
  }

  const activePinnedCount = orderMode === 'pinned_then_random'
    ? Math.min(pinnedCount, pinnedIds.length)
    : 0;

  return (
    <div style={{ border: '1px solid #e6d8ca', borderRadius: 14, padding: 16, background: '#fcf8f3', display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#251710' }}>
            🔀 {title}
          </div>
          <div style={{ fontSize: 11.5, color: '#7c6858', marginTop: 2 }}>
            اختر بين الظهور العشوائي بالكامل أو تثبيت أول عدد محدد (N) بالترتيب الذي تريده ثم عرض الباقي عشوائياً.
          </div>
        </div>
        <span style={{
          fontSize: 11.5,
          fontWeight: 800,
          padding: '4px 10px',
          borderRadius: 999,
          background: orderMode === 'pinned_then_random' ? '#ecfdf5' : '#f3ece4',
          color: orderMode === 'pinned_then_random' ? '#166534' : '#5c4b3f',
          border: `1px solid ${orderMode === 'pinned_then_random' ? '#bbf7d0' : '#dfd2c3'}`,
        }}>
          {orderMode === 'pinned_then_random'
            ? `📌 أول ${activePinnedCount} مثبت + الباقي عشوائي`
            : '🎲 عشوائي بالكامل'}
        </span>
      </div>

      {/* Mode & Count Controls */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
          نظام الترتيب في هذه الصفحة:
          <select
            value={orderMode}
            onChange={(e) => setForm?.((p) => ({ ...p, orderMode: e.target.value }))}
            style={sortSelectStyle}
          >
            <option value="random">🎲 عشوائي عادل كل زيارة (بدون تثبيت)</option>
            <option value="pinned_then_random">📌 تثبيت أول N {entityPluralLabel} بالترتيب + الباقي عشوائي</option>
          </select>
        </label>

        {orderMode === 'pinned_then_random' && (
          <div style={{ display: 'grid', gap: 6 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
              عدد المراكز المثبتة في الأعلى (من 1 إلى 50):
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={pinnedCount}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(50, Number.parseInt(e.target.value || '0', 10) || 0));
                    setForm?.((p) => ({ ...p, pinnedCount: n }));
                  }}
                  style={{ ...inputStyle, width: 92 }}
                />
                {PRESET_COUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setForm?.((p) => ({ ...p, pinnedCount: preset }))}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: `1px solid ${pinnedCount === preset ? '#14532d' : '#dcd0c3'}`,
                      background: pinnedCount === preset ? '#14532d' : '#fff',
                      color: pinnedCount === preset ? '#fff' : '#4a3b32',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    أول {preset}
                  </button>
                ))}
              </div>
            </label>
          </div>
        )}
      </div>

      {/* Curated List Picker & Reorderable Queue */}
      {orderMode === 'pinned_then_random' && (
        <div style={{ display: 'grid', gap: 10, paddingTop: 4, borderTop: '1px dashed #e2d4c5' }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#251710' }}>
            تحديد وترتيب الـ {entityPluralLabel} المثبتين ({pinnedIds.length} مختار، الحد الفعّال في الأعلى: أول {pinnedCount})
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 1fr) minmax(220px, 2fr) auto', gap: 8, alignItems: 'center' }}>
            <input
              type="text"
              placeholder={`ابحث لإضافة ${entityLabel}...`}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              style={{ ...inputStyle, fontSize: 12 }}
            />
            <select
              value={effectiveCandidateId}
              onChange={(e) => setSelectedCandidateId(e.target.value)}
              style={{ ...sortSelectStyle, fontSize: 12 }}
              disabled={availableCandidates.length === 0 || pinnedIds.length >= 50}
            >
              {availableCandidates.length === 0 ? (
                <option value="">لا توجد عناصر متاحة للإضافة</option>
              ) : (
                availableCandidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatItemLabel ? formatItemLabel(item) : resolveDefaultItemLabel(item)}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => handleAddCandidate()}
              disabled={!effectiveCandidateId || pinnedIds.length >= 50}
              style={{
                ...actionBtnStyle,
                background: '#14532d',
                color: '#fff',
                borderColor: '#14532d',
                padding: '9px 14px',
                fontWeight: 800,
                opacity: !effectiveCandidateId || pinnedIds.length >= 50 ? 0.55 : 1,
              }}
            >
              + إضافة للترتيب
            </button>
          </div>

          {pinnedIds.length === 0 ? (
            <div style={{ fontSize: 12, color: '#8a7564', background: '#fff', border: '1px dashed #dcd0c3', borderRadius: 10, padding: 12 }}>
              لم تقم بتثبيت أي {entityLabel} بعد — سيظهر الكل بشكل عشوائي حتى تضيف عناصر هنا.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {pinnedIds.map((id, idx) => {
                const item = itemsById.get(String(id));
                const isActiveSlot = idx < pinnedCount;
                const displayLabel = item
                  ? (formatItemLabel ? formatItemLabel(item) : resolveDefaultItemLabel(item))
                  : `${entityLabel} (${id})`;
                return (
                  <div
                    key={id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: `1px solid ${isActiveSlot ? '#cde6d6' : '#e5ddd4'}`,
                      background: isActiveSlot ? '#ffffff' : '#f7f4f0',
                      opacity: isActiveSlot ? 1 : 0.72,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                      <span style={{
                        minWidth: 32,
                        textAlign: 'center',
                        fontSize: 11.5,
                        fontWeight: 900,
                        padding: '3px 8px',
                        borderRadius: 8,
                        background: isActiveSlot ? '#14532d' : '#9c8c7e',
                        color: '#fff',
                      }}>
                        #{idx + 1}
                      </span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: '#251710', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {displayLabel}
                      </span>
                      {!isActiveSlot && (
                        <span style={{ fontSize: 10.5, fontWeight: 800, color: '#9a3412', background: '#ffedd5', padding: '2px 7px', borderRadius: 999 }}>
                          احتياطي (خارج أول {pinnedCount})
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        title="تحريك لأعلى"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        style={{ ...actionBtnStyle, padding: '4px 8px', fontSize: 11.5, opacity: idx === 0 ? 0.4 : 1 }}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        title="تحريك لأسفل"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === pinnedIds.length - 1}
                        style={{ ...actionBtnStyle, padding: '4px 8px', fontSize: 11.5, opacity: idx === pinnedIds.length - 1 ? 0.4 : 1 }}
                      >
                        ▼
                      </button>
                      <button
                        type="button"
                        title="إزالة"
                        onClick={() => handleRemove(idx)}
                        style={{ ...actionBtnStyle, padding: '4px 8px', fontSize: 11.5, color: '#b91c1c', borderColor: '#fecaca', background: '#fef2f2' }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                <button
                  type="button"
                  onClick={() => updatePinnedList([])}
                  style={{ ...actionBtnStyle, fontSize: 11.5, color: '#991b1b', borderColor: '#fecaca', background: '#fff' }}
                >
                  تفريغ القائمة المثبتة
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
