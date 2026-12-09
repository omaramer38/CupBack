import { useState, useEffect, useCallback, useRef } from 'react';
import { getPlatformAreas, getOnboardingApplications } from '../../utils/api.js';
import { subTabsNavStyle, subTabBtnStyle } from '../cafe-details/styles.js';
import AreasManagementPanel from './AreasManagementPanel.jsx';
import OnboardingPipelinePanel from './OnboardingPipelinePanel.jsx';

export default function AreasAndOnboardingTab({ initialSubTab = 'onboarding', onRefreshPlatform, onNotify }) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [areas, setAreas] = useState([]);
  const [areasLoaded, setAreasLoaded] = useState(false);
  const [applications, setApplications] = useState([]);
  const [appsLoaded, setAppsLoaded] = useState(false);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const loadApplications = useCallback(async () => {
    try {
      const appsRes = await getOnboardingApplications('ALL');
      setApplications(appsRes?.data || []);
      setAppsLoaded(true);
    } catch (err) {
      onNotifyRef.current?.(err.message || 'تعذر تحميل طلبات الانضمام', true);
    }
  }, []);

  const loadAreas = useCallback(async () => {
    try {
      const areasRes = await getPlatformAreas();
      setAreas(areasRes?.data || []);
      setAreasLoaded(true);
    } catch (err) {
      onNotifyRef.current?.(err.message || 'تعذر تحميل بيانات المناطق', true);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'onboarding' && !appsLoaded) {
      loadApplications();
    } else if (subTab === 'areas' && !areasLoaded) {
      loadAreas();
    }
  }, [subTab, appsLoaded, areasLoaded, loadApplications, loadAreas]);

  const pendingCount = applications.filter((a) => a.status === 'pending' || a.status === 'under_review').length;

  return (
    <div style={{ display: 'grid', gap: 18, minWidth: 0, maxWidth: '100%' }}>
      <div style={subTabsNavStyle}>
        <button type="button" onClick={() => setSubTab('onboarding')} style={subTabBtnStyle(subTab === 'onboarding')}>
          📥 طلبات انضمام الكافيهات ({pendingCount} معلق)
        </button>
        <button type="button" onClick={() => setSubTab('areas')} style={subTabBtnStyle(subTab === 'areas')}>
          🗺️ إدارة المدن والمناطق{areasLoaded ? ` (${areas.length})` : ''}
        </button>
      </div>

      {subTab === 'onboarding' && (
        <OnboardingPipelinePanel
          applications={applications}
          onRefresh={() => {
            loadApplications();
            onRefreshPlatform?.();
          }}
          onNotify={onNotify}
        />
      )}

      {subTab === 'areas' && (
        <AreasManagementPanel
          areas={areas}
          onRefresh={() => {
            loadAreas();
            onRefreshPlatform?.();
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
