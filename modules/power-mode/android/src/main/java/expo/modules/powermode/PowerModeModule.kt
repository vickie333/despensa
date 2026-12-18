package expo.modules.powermode

import android.content.Context
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exposes the system battery saver state to JS.
 * The app uses it to pause background sync and save battery.
 */
class PowerModeModule : Module() {
  private val powerManager: PowerManager?
    get() = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager

  override fun definition() = ModuleDefinition {
    Name("PowerMode")

    Function("isLowPowerModeEnabled") {
      powerManager?.isPowerSaveMode ?: false
    }
  }
}
