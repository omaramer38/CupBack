export function formatCleanDate(str) {
  if (!str) return '—';
  return String(str).split('T')[0].trim();
}

export function formatCommissionRate(contract) {
  if (!contract) return '0%';
  if (contract.commissionBps !== undefined && contract.commissionBps !== null) {
    const pct = Number(contract.commissionBps) / 100;
    return `${Number.isInteger(pct) ? pct : Number(pct.toFixed(2))}%`;
  }
  const raw = String(contract.commissionPercent || contract.commissionRate || '0').replace('%', '').trim();
  const num = Number(raw);
  if (!Number.isFinite(num)) return '0%';
  return `${Number.isInteger(num) ? num : Number(num.toFixed(2))}%`;
}

export function formatEGP(val) {
  const num = Number(val || 0);
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportRowsToCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(','))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const headerCardStyle = {
  background: '#ffffff',
  padding: '20px 22px',
  borderRadius: 16,
  boxShadow: '0 2px 10px rgba(35,23,15,0.04)',
  border: '1px solid #ebdcd0'
};

export const backBtnStyle = {
  border: '1px solid #dccfc1',
  borderRadius: 8,
  padding: '5px 11px',
  background: '#faf7f4',
  color: '#7c6858',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const kpiGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 14
};

export const kpiCardStyle = {
  background: '#ffffff',
  padding: '16px 18px',
  borderRadius: 14,
  boxShadow: '0 2px 8px rgba(35,23,15,0.03)',
  border: '1px solid #ebdcd0',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  boxSizing: 'border-box'
};

export const kpiLabelStyle = { fontSize: 12, fontWeight: 700, color: '#7c6858' };

export const trendUpBadgeStyle = {
  background: '#ecfdf5',
  color: '#15803d',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const trendDownBadgeStyle = {
  background: '#fef2f2',
  color: '#dc2626',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const neutralBadgeStyle = {
  background: '#f5efe8',
  color: '#7c6858',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 700
};

export const feeRateBadgeStyle = {
  background: '#fdf6f0',
  color: '#b96d3c',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const vipBadgeStyle = {
  background: '#fef3c7',
  color: '#b45309',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const progressBarContainerStyle = {
  width: '100%',
  height: 7,
  background: '#f3ebe3',
  borderRadius: 4,
  overflow: 'hidden',
  marginTop: 6
};

export const progressBarFillStyle = {
  height: '100%',
  borderRadius: 4,
  transition: 'width 0.4s ease'
};

export const subTabsNavStyle = {
  display: 'flex',
  gap: 6,
  flexWrap: 'wrap',
  background: '#faf7f4',
  padding: 6,
  borderRadius: 12,
  border: '1px solid #ede4da'
};

export const subTabBtnStyle = (active) => ({
  border: 0,
  borderRadius: 8,
  padding: '8px 14px',
  background: active ? '#251710' : 'transparent',
  color: active ? '#ffffff' : '#7c6858',
  fontWeight: active ? 800 : 600,
  fontSize: 12.5,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  fontFamily: 'Cairo, sans-serif',
  transition: 'all 0.15s ease'
});

export const sectionBoxStyle = {
  background: '#ffffff',
  padding: '18px 20px',
  borderRadius: 16,
  boxShadow: '0 2px 10px rgba(35,23,15,0.03)',
  border: '1px solid #ebdcd0',
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
  overflow: 'hidden'
};

export const sectionHeadingStyle = { margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 };

export const infoRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '8px 0',
  borderBottom: '1px solid #f7f2ed'
};

export const infoLabelStyle = { fontSize: 12.5, color: '#7c6858', fontWeight: 600 };
export const infoValStyle = { fontSize: 13, color: '#251710', fontWeight: 700 };

export const subBoxStyle = {
  background: '#faf7f4',
  padding: 14,
  borderRadius: 10,
  border: '1px solid #ede4da'
};

export const badgeCafeStyle = {
  background: '#fdf6f0',
  color: '#b96d3c',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 700
};

export const activeBadgeStyle = {
  background: '#e8f5e9',
  color: '#15803d',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const suspendedBadgeStyle = {
  background: '#fef2f2',
  color: '#dc2626',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800
};

export const primaryCollectBtnStyle = {
  border: 0,
  borderRadius: 9,
  padding: '8px 14px',
  background: '#15803d',
  color: '#fff',
  fontWeight: 800,
  fontSize: 12.5,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  boxShadow: '0 2px 6px rgba(21,128,61,0.25)'
};

export const secondaryCollectBtnStyle = {
  border: '1px solid #15803d',
  borderRadius: 8,
  padding: '5px 11px',
  background: '#f0fdf4',
  color: '#15803d',
  fontWeight: 800,
  fontSize: 11.5,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const collectRowBtnStyle = {
  border: 0,
  borderRadius: 6,
  padding: '4px 9px',
  background: '#15803d',
  color: '#fff',
  fontWeight: 800,
  fontSize: 11,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const activateActionBtnStyle = {
  border: 0,
  borderRadius: 9,
  padding: '8px 14px',
  background: '#15803d',
  color: '#fff',
  fontWeight: 800,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const suspendActionBtnStyle = {
  border: '1px solid #fca5a5',
  borderRadius: 9,
  padding: '8px 14px',
  background: '#fef2f2',
  color: '#dc2626',
  fontWeight: 800,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const refreshBtnStyle = {
  border: '1px solid #e2d7cb',
  borderRadius: 9,
  padding: '8px 12px',
  background: '#faf7f4',
  color: '#7c6858',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const deleteActionBtnStyle = {
  border: '1px solid #fecaca',
  borderRadius: 9,
  padding: '8px 12px',
  background: '#fff',
  color: '#dc2626',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

export const tableStyle = { width: '100%', borderCollapse: 'collapse', textAlign: 'right' };
export const thRowStyle = { borderBottom: '2px solid #ede3da' };
export const thStyle = { padding: '10px 8px', fontSize: 11.5, fontWeight: 800, color: '#7c6858', whiteSpace: 'nowrap' };
export const trStyle = { borderBottom: '1px solid #f3ebe3' };
export const tdStyle = { padding: '10px 8px', fontSize: 12.5, verticalAlign: 'middle' };

export const tableSearchInputStyle = {
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #dccfc1',
  background: '#faf7f4',
  fontSize: 12,
  width: 185,
  maxWidth: '100%',
  outline: 'none',
  fontFamily: 'Cairo, sans-serif'
};

export const filterToggleBoxStyle = {
  display: 'flex',
  background: '#faf7f4',
  padding: 2,
  borderRadius: 8,
  border: '1px solid #ede4da',
  flexWrap: 'wrap'
};

export const filterToggleBtnStyle = (active) => ({
  border: 0,
  borderRadius: 6,
  padding: '5px 10px',
  background: active ? '#b96d3c' : 'transparent',
  color: active ? '#fff' : '#7c6858',
  fontWeight: active ? 800 : 600,
  fontSize: 11.5,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
});

export const sortSelectStyle = {
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid #dccfc1',
  background: '#fff',
  fontSize: 11.5,
  fontWeight: 600,
  fontFamily: 'Cairo, sans-serif'
};

export const productThumbPlaceholderStyle = {
  width: 38,
  height: 38,
  borderRadius: 8,
  background: '#faf7f4',
  border: '1px solid #ebdcd0',
  display: 'grid',
  placeItems: 'center',
  fontSize: 16,
  color: '#b96d3c',
  flexShrink: 0
};

export const offerCardStyle = {
  background: '#faf7f4',
  border: '1px solid #ede4da',
  borderRadius: 12,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between'
};

export const offerCodeBadgeStyle = {
  background: '#251710',
  color: '#fff',
  padding: '2px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: '0.5px'
};

export const offerStatsBoxStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  background: '#ffffff',
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid #ede4da',
  marginTop: 6
};

export const reviewCardStyle = {
  background: '#faf7f4',
  padding: '14px 16px',
  borderRadius: 12,
  border: '1px solid #ede4da'
};

export const reviewAvatarStyle = {
  width: 32,
  height: 32,
  borderRadius: '50%',
  background: '#b96d3c',
  color: '#fff',
  display: 'grid',
  placeItems: 'center',
  fontWeight: 800,
  fontSize: 13
};
