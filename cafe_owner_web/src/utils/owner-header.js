export function resolveOwnerHeader({ language, ownerName, cafe }) {
  const isEnglish = language === 'en';
  const cafeOwnerName = cafe?.ownerName?.trim();
  const sessionOwnerName = ownerName?.trim();
  const resolvedOwnerName = cafeOwnerName || sessionOwnerName || (isEnglish ? 'Cafe owner' : 'صاحب الكافيه');
  const resolvedCafeName = isEnglish
    ? cafe?.nameEn?.trim() || cafe?.name?.trim() || 'Your cafe'
    : cafe?.name?.trim() || cafe?.nameEn?.trim() || 'كافيهك';

  return {
    cafeName: resolvedCafeName,
    ownerName: resolvedOwnerName,
    dashboardTitle: cafeOwnerName || sessionOwnerName
      ? (isEnglish ? `Good morning, ${resolvedOwnerName} ☕` : `صباح الخير يا ${resolvedOwnerName} ☕`)
      : (isEnglish ? 'Good morning ☕' : 'صباح الخير ☕'),
    shiftActive: isEnglish
      ? `Morning Shift Active · ${resolvedCafeName}`
      : `شيفت الصباح نشط · ${resolvedCafeName}`,
  };
}
