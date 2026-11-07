import Foundation

/**
 One way in for every command that arrives from outside JS.

 A CarPlay row and a tap on the watch both have to do the same three things, in the same
 order: write the frame natively, because neither can count on a JS runtime being alive;
 park the command in UserDefaults, so whenever JS does start it agrees with what the lights
 are already doing; and post a notification, so an app that *is* running updates its UI
 instead of showing stale colors. Two copies of that sequence would drift apart.

 `AmbientBle` drops the native frames when JS owns the radio — see `isSuppressed` there — so
 routing the same command down both paths cannot write it twice.
 */
enum CommandRouter {
  /// The CarPlay name, kept because CarPlayBridge.m observes this exact string.
  static let notification = Notification.Name("ElegantLightCarPlayCommand")

  /**
   Apply a command, whatever asked for it.

   The entitlement check here is a backstop rather than the gate. Locked presets have no row
   on either screen, but a CarPlay template built before a subscription lapsed still carries
   their handlers, and a watch holding a cached list has the same problem.
   */
  static func route(_ payload: [String: String]) {
    if payload["type"] == "preset", let id = payload["value"], !Entitlement.allowsPreset(id) {
      return
    }

    applyNatively(payload)

    PendingCommand.write(payload)
    NotificationCenter.default.post(name: notification, object: nil, userInfo: payload)
  }

  private static func applyNatively(_ payload: [String: String]) {
    guard let type = payload["type"] else {
      return
    }

    switch type {
    case "preset":
      if let id = payload["value"] {
        AmbientBle.shared.applyPreset(id: id)
      }
    case "color":
      if let hex = payload["value"] {
        AmbientBle.shared.applyColor(hex: hex, area: area(payload))
      }
    case "brightness":
      if let value = payload["value"], let percent = Int(value) {
        AmbientBle.shared.applyBrightness(percent, area: area(payload))
      }
    case "power":
      AmbientBle.shared.applyPower(on: payload["value"] != "off")
    default:
      NSLog("CommandRouter: no native handler for \(type)")
    }
  }

  /// The payload carries the area as a name, because JS reads the same blob as a SiriCommand.
  /// Native takes a number, where 0 means both — matching how nil means both in LenzeState.
  private static func area(_ payload: [String: String]) -> Int {
    switch payload["area"] {
    case "area1": return 1
    case "area2": return 2
    default: return 0
    }
  }
}
