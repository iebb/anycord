export const defaultPreferences = Object.freeze({
  theme: 'dark', density: 'cozy', fontSize: 16, spacing: 12, showGroups: true,
  inlineMedia: true, embeds: true, reactions: true, clock: 'system',
  motion: 'system', underlineLinks: false, joinWithMic: false, joinDeafened: false,
  echoCancellation: true, noiseSuppression: true, autoGainControl: true,
  microphone: '', speaker: '', camera: '', videoQuality: '720',
});

const choices = {
  theme: ['system', 'light', 'dark', 'onyx'], density: ['cozy', 'compact'],
  clock: ['system', '12', '24'], motion: ['system', 'reduced', 'full'], videoQuality: ['360', '720', '1080'],
};

export function preferences(input) {
  const result = { ...defaultPreferences };
  for (const [key, fallback] of Object.entries(defaultPreferences)) {
    const value = input?.[key];
    if (choices[key]?.includes(value) ||
        (typeof fallback === 'boolean' && typeof value === 'boolean') ||
        (key === 'fontSize' && Number.isInteger(value) && value >= 14 && value <= 22) ||
        (key === 'spacing' && Number.isInteger(value) && value >= 0 && value <= 24) ||
        (['microphone', 'speaker', 'camera'].includes(key) && typeof value === 'string' && value.length <= 256)) {
      result[key] = value;
    }
  }
  return result;
}
