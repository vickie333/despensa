import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class PowerModeModule extends NativeModule<Record<string, never>> {
  isLowPowerModeEnabled(): boolean;
}

/** Null in Expo Go and in tests, where this module isn't compiled in. */
export default requireOptionalNativeModule<PowerModeModule>('PowerMode');
