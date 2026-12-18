import PowerModeModule from './src/PowerModeModule';

/** True when Android battery saver or iOS Low Power Mode is on. */
export function isLowPowerModeEnabled(): boolean {
  return PowerModeModule?.isLowPowerModeEnabled() ?? false;
}
