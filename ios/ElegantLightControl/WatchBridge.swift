import Foundation
import WatchConnectivity

/**
 The phone half of the Watch app.

 The watch does not talk to the controller itself, deliberately. These kits take **one** BLE
 connection at a time, so a watch opening its own link would fight the phone for it — and the
 frame builder, the write queue and the preamble handshake all already live here. A tap on the
 wrist is a WatchConnectivity message instead, and `sendMessage` launches this app in the
 background to serve it, which is the same thing CarPlay relies on.

 Two messages, both answered on the spot:

 - `["request": "state"]` → the preset list and the entitlement, exactly as JS published them.
   The watch cannot read `src/themes.ts` any more than CarPlay can, and a Swift copy on the
   watch would be a *second* copy to go stale.
 - `["type": ..., "value": ...]` → routed through `CommandRouter`, the same path a CarPlay row
   takes, so the lights change with the phone asleep in a pocket.
 */
final class WatchBridge: NSObject, WCSessionDelegate {
  static let shared = WatchBridge()

  /// Called once from the app delegate. Without an activated session the watch's messages are
  /// never delivered, however reachable the phone is.
  func activate() {
    guard WCSession.isSupported() else {
      return
    }

    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if let error {
      NSLog("WatchBridge: activation failed — \(error.localizedDescription)")
    }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// Someone paired a different watch. Re-activating is what re-points the session at it.
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    if message["request"] as? String == "state" {
      replyHandler(Self.state())
      return
    }

    guard let type = message["type"] as? String, let value = message["value"] as? String else {
      replyHandler(["ok": false])
      return
    }

    var payload = ["type": type, "value": value]
    if let area = message["area"] as? String {
      payload["area"] = area
    }

    CommandRouter.route(payload)

    // Replied before the write lands. A BLE write takes a moment and the queue is serialised;
    // making the watch wait on it would hold its UI for longer than the tap is worth.
    replyHandler(["ok": true])
  }

  /// The two blobs JS publishes, passed through untouched so the watch and CarPlay are reading
  /// the same thing. Strings rather than parsed values: the watch has to decode them anyway.
  private static func state() -> [String: Any] {
    let defaults = UserDefaults.standard

    return [
      "presets": defaults.string(forKey: "carPlayPresets") ?? "[]",
      "entitlement": defaults.string(forKey: Entitlement.key) ?? "",
    ]
  }
}
