export function calculateMarketingPacing({ liveOrdersPerMinute = 0, pauseThreshold = 60, remainingDevices = 0 } = {}) {
  const moderatelyBusy = Number(liveOrdersPerMinute) >= Math.floor(Number(pauseThreshold) / 2);
  const waveSize = moderatelyBusy ? 20 : 30;
  return {
    batchSize: Math.max(0, Math.min(waveSize, Math.floor(Number(remainingDevices) || 0))),
    delayMs: moderatelyBusy ? 15_000 : 8_000,
    reason: moderatelyBusy ? 'paced_under_moderate_load' : 'paced_normal_load',
  };
}
