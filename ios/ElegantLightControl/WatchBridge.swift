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

    // JS publishes the presets and the entitlement whenever they change; the watch cannot see
    // that happen, so it is pushed across.
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(statePublished),
      name: Notification.Name("ElegantLightStatePublished"),
      object: nil
    )
  }

  @objc private func statePublished() {
    push()
  }

  /**
   Hand the current blobs to the watch without waiting to be asked.

   The watch's own `sendMessage` is the fast path, but it only works while the two are in
   contact and it fails whole: one unreachable moment and the wrist has nothing to show.
   `updateApplicationContext` is queued by the system instead and delivered whenever the watch
   next comes within reach, running or not, so the list survives the link being down.
   */
  private func push() {
    let session = WCSession.default

    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled
    else {
      return
    }

    do {
      try session.updateApplicationContext(Self.state())
    } catch {
      NSLog("WatchBridge: context push failed — \(error.localizedDescription)")
    }
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if let error {
      NSLog("WatchBridge: activation failed — \(error.localizedDescription)")
      return
    }

    // The watch may have installed, or been paired, since the last publish.
    push()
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
