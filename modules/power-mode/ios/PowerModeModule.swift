import ExpoModulesCore
import Foundation

/// Exposes iOS Low Power Mode to JS.
/// The app uses it to pause background sync and save battery.
public class PowerModeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PowerMode")

    Function("isLowPowerModeEnabled") { () -> Bool in
      ProcessInfo.processInfo.isLowPowerModeEnabled
    }
  }
}
