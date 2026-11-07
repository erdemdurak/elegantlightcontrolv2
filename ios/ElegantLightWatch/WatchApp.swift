import SwiftUI

/**
 The Watch app: the preset list, and nothing else.

 A wrist is the wrong place for a color wheel, a schedule or a gradient editor. What it is
 right for is the thing the phone app takes four taps to reach — getting into the car and
 putting the cabin into a known state — so that is all this is.

 The lights are driven by the phone, not from here. See WatchBridge.swift on the phone side.
 */
@main
struct ElegantLightWatchApp: App {
  @StateObject private var link = WatchLink()

  var body: some Scene {
    WindowGroup {
      PresetsView(link: link)
    }
  }
}
