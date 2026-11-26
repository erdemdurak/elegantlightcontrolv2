import Foundation
import WatchConnectivity

struct WatchPreset: Identifiable, Decodable {
  let id: String
  let name: String
  let area1: String
  let area2: String
}

/**
 The watch's end of the link to the phone.

 Everything shown here is published by JS on the phone and passed through by `WatchBridge`:
 the presets and the free/paid split both live in the app's source (src/themes.ts and
 src/billing/gate.ts), and a copy on the watch would be a third place for them to go stale.

 The last reply is cached so the list is on screen the instant the app opens, before the phone
 has answered — or at all, if it cannot be reached. An absent entitlement means *unlocked*,
 matching the rule on the phone: a subscriber must never be locked out by a blob that has not
 arrived yet.
 */
final class WatchLink: NSObject, ObservableObject, WCSessionDelegate {
  /// The presets this install may actually apply.
  @Published private(set) var presets: [WatchPreset] = []
  /// How many the subscription would add, for the row at the bottom of the list.
  @Published private(set) var locked = 0
  /// Set when a tap could not be delivered — the one failure worth a driver's attention.
  @Published private(set) var failure: String?
  @Published private(set) var applying: String?
  /// The phone could not be asked. Kept apart from `failure`: that one is a tap that did not
  /// land, this one is the reason the screen is empty.
  @Published private(set) var unreachable = false
  /// Whether the phone has answered at all, by reply or by pushed context. Without this an
  /// empty list and an unanswered question look identical, which is how the first version of
  /// this screen came to tell the user to do something they had already done.
  @Published private(set) var answered = false

  private let defaults = UserDefaults.standard
  private let presetsKey = "cachedPresets"
  private let entitlementKey = "cachedEntitlement"

  private struct Entitlement: Decodable {
    let unlocked: Bool
    let freeThemes: [String]
  }

  override init() {
    super.init()

    render()

    if WCSession.isSupported() {
      WCSession.default.delegate = self
      WCSession.default.activate()
    }
  }

  // MARK: - Phone

  /// Ask the phone for the current list. Called when the app appears, because a preset may
  /// have been added or a subscription bought since the last time it was open.
  func refresh() {
    guard WCSession.default.activationState == .activated else {
      // Not silent: this is also what the "Try again" button calls, and a button that does
      // nothing is worse than one that explains itself.
      set(unreachable: true)
      return
    }

    WCSession.default.sendMessage(
      ["request": "state"],
      replyHandler: { [weak self] reply in
        self?.set(unreachable: false)
        self?.store(reply)
      },
      errorHandler: { [weak self] error in
        NSLog("WatchLink: state request failed — \(error.localizedDescription)")
        // Only worth showing when there is nothing to show instead. With a cached list on
        // screen the list is still right, and the driver does not need to hear about the link.
        self?.set(unreachable: true)
      }
    )
  }

  func apply(_ preset: WatchPreset) {
    guard WCSession.default.activationState == .activated else {
      set(failure: "Not connected to iPhone")
      return
    }

    set(applying: preset.id)

    WCSession.default.sendMessage(
      ["type": "preset", "value": preset.id],
      replyHandler: { [weak self] _ in
        self?.set(applying: nil)
        self?.set(failure: nil)
      },
      errorHandler: { [weak self] error in
        self?.set(applying: nil)
        // The phone being out of range or switched off is the whole of this case in practice,
        // and the error's own wording is not something to put in front of a driver.
        NSLog("WatchLink: preset failed — \(error.localizedDescription)")
        self?.set(failure: "iPhone out of reach")
      }
    )
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if let error {
      NSLog("WatchLink: activation failed — \(error.localizedDescription)")
      return
    }

    // The phone pushes the list as application context, which the system holds for us and
    // hands over on activation — so there is an answer here even when the phone cannot be
    // reached right now.
    let context = session.receivedApplicationContext
    if !context.isEmpty {
      store(context)
    }

    refresh()
  }

  /// A push from the phone, sent whenever JS republishes the presets or the entitlement.
  func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    set(unreachable: false)
    store(context)
  }

  // MARK: - State

  private func store(_ reply: [String: Any]) {
    if let presets = reply["presets"] as? String {
      defaults.set(presets, forKey: presetsKey)
    }
    if let entitlement = reply["entitlement"] as? String {
      defaults.set(entitlement, forKey: entitlementKey)
    }

    set(answered: true)
    render()
  }

  /// Rebuild the visible list from whatever is cached.
  private func render() {
    let all = decodePresets()
    let entitlement = decodeEntitlement()

    let owned: [WatchPreset]
    if let entitlement, !entitlement.unlocked {
      owned = all.filter { entitlement.freeThemes.contains($0.id) }
    } else {
      owned = all
    }

    let locked = all.count - owned.count

    DispatchQueue.main.async {
      self.presets = owned
      self.locked = locked
    }
  }

  private func decodePresets() -> [WatchPreset] {
    guard
      let json = defaults.string(forKey: presetsKey),
      let data = json.data(using: .utf8),
      let presets = try? JSONDecoder().decode([WatchPreset].self, from: data)
    else {
      return []
    }

    return presets
  }

  private func decodeEntitlement() -> Entitlement? {
    guard
      let json = defaults.string(forKey: entitlementKey),
      let data = json.data(using: .utf8)
    else {
      return nil
    }

    return try? JSONDecoder().decode(Entitlement.self, from: data)
  }

  private func set(failure: String?) {
    DispatchQueue.main.async { self.failure = failure }
  }

  private func set(applying: String?) {
    DispatchQueue.main.async { self.applying = applying }
  }

  private func set(unreachable: Bool) {
    DispatchQueue.main.async { self.unreachable = unreachable }
  }

  private func set(answered: Bool) {
    DispatchQueue.main.async { self.answered = answered }
  }
}
