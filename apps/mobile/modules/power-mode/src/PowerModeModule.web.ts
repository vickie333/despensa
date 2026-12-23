import { NativeModule, registerWebModule } from 'expo';

class PowerModeModule extends NativeModule<Record<string, never>> {
  isLowPowerModeEnabled(): boolean {
    return false;
  }
}

export default registerWebModule(PowerModeModule, 'PowerModeModule');
