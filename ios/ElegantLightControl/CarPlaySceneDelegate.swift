import CarPlay
import Foundation
import UIKit

/**
 The CarPlay app.

 Shaped for someone driving, not for feature parity with the phone. Everything reachable in
 one tap, the first screen a grid rather than a list — big targets, no scrolling, no reading a
 column of text at speed — and a brightness row, because with a sleeping passenger the thing
 you want is *dimmer*, which otherwise needs the phone or your voice.

 Presets come from `carPlayPresets` in UserDefaults, published by JS. They change often and a
 Swift copy would go stale; this way the source of truth stays in src/themes.ts.

 Handover reuses the Siri path — a command in UserDefaults, drained by JS — because CarPlay can
 launch the app straight into the background where there is no JS runtime yet. A notification
 goes out too so a running app reacts immediately; see CarPlayBridge.m.
 */
@available(iOS 16.0, *)
class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private var interfaceController: CPInterfaceController?

  private struct Preset: Decodable {
    let id: String
    let name: String
    let area1: String
    let area2: String
  }

  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    self.interfaceController = interfaceController
    interfaceController.setRootTemplate(makeRootTemplate(), animated: false, completion: nil)

    // A known limitation, accepted deliberately: if iOS suspends the app, a tap here lands in
    // UserDefaults and does nothing until something resumes the app. CarPlay having a scene is
    // not enough to keep the app out of suspension, and a suspended app has no JS runtime.
    //
    // This used to be solved by holding a silent audio session for as long as CarPlay was
    // connected. That needs `audio` in UIBackgroundModes, which App Store guideline 2.5.4
    // forbids for this purpose. The correct fix is to write the frame from Swift over
    // CoreBluetooth so no JS runtime is needed at all — Task 1c.
  }

  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnectInterfaceController interfaceController: CPInterfaceController
  ) {
    self.interfaceController = nil
  }

  // MARK: - Templates

  private func makeRootTemplate() -> CPTemplate {
    // A list rather than a grid, because CarPlay renders CPGridButton artwork as a *template*
    // — it tints it flat, so two-tone swatches came out monochrome and the tiles were
    // distinguishable only by name. CPListItem images are drawn as-is, which is how audio apps
    // show album art, so the real colors survive here.
    let presets = makePresetsTemplate()
    presets.tabTitle = S.t(.tabPresets)
    presets.tabImage = UIImage(systemName: "paintpalette")

    let colors = makeColorsTemplate()
    colors.tabTitle = S.t(.tabColors)
    colors.tabImage = UIImage(systemName: "circle.hexagongrid.fill")

    let control = CPListTemplate(title: S.t(.tabControl), sections: Self.controlSections())
    control.tabTitle = S.t(.tabControl)
    control.tabImage = UIImage(systemName: "slider.horizontal.3")

    let voice = makeVoiceTemplate()
    voice.tabTitle = S.t(.tabVoice)
    voice.tabImage = UIImage(systemName: "mic")

    return CPTabBarTemplate(templates: [presets, colors, control, voice])
  }

  // MARK: - Presets

  /**
   The preset list, paged so none of them go missing.

   CarPlay drops whatever exceeds `CPListTemplate.maximumItemCount` — on most head units that
   is 12, and the preset list passed it. Everything from the 13th preset down simply was not
   there in the car, which is how Dune came to be the last one that worked.

   Truncating would make the newest presets permanently unreachable while driving, so the
   overflow moves onto a second screen behind a "More presets" row instead.
   */
  private func makePresetsTemplate() -> CPListTemplate {
    // A free install sees only the presets it owns, plus one row saying how many it does not.
    // Built once when the scene connects, so a purchase made mid-drive shows up on the next
    // CarPlay connect rather than immediately — the phone is where that purchase happens, and
    // rebuilding the template from a push would mean watching the entitlement from here.
    let all = Self.loadPresets()
    let owned = all.filter { Entitlement.allowsPreset($0.id) }
    let locked = all.count - owned.count
    let rows = owned.map { Self.presetRow($0) } + (locked > 0 ? [Self.lockedRow(locked)] : [])

    return paged(title: S.t(.tabPresets), rows: rows, moreTitle: S.t(.morePresets))
  }

  /**
   One screen of rows, with anything past the car's limit behind a "More …" row.

   `CPListTemplate.maximumItemCount` is 12 on most head units and both lists here are longer
   than that. CarPlay does not scroll the overflow, it drops it, so paging is what keeps the
   last colors and the newest presets reachable at all.
   */
  private func paged(title: String, rows: [CPListItem], moreTitle: String) -> CPListTemplate {
    let cap = CPListTemplate.maximumItemCount

    guard rows.count > cap else {
      return CPListTemplate(
        title: title,
        sections: [CPListSection(items: rows, header: nil, sectionIndexTitle: nil)]
      )
    }

    // One slot of the first page is spent on the row that opens the rest.
    let head = Array(rows.prefix(cap - 1))
    let rest = Array(rows.dropFirst(cap - 1))

    let more = CPListItem(text: moreTitle, detailText: "\(rest.count) more")
    more.accessoryType = .disclosureIndicator
    more.handler = { [weak self] _, completion in
      self?.interfaceController?.pushTemplate(
        CPListTemplate(
          title: moreTitle,
          sections: [CPListSection(items: rest, header: nil, sectionIndexTitle: nil)]
        ),
        animated: true,
        completion: nil
      )
      completion()
    }

    return CPListTemplate(
      title: title,
      sections: [CPListSection(items: head + [more], header: nil, sectionIndexTitle: nil)]
    )
  }

  /// No handler, so it does nothing when tapped: the plans are on the phone and CarPlay has
  /// no way to show them.
  private static func lockedRow(_ count: Int) -> CPListItem {
    CPListItem(
      text: "\(count) more with a subscription",
      detailText: S.t(.openOnPhone)
    )
  }

  private static func presetRow(_ preset: Preset) -> CPListItem {
    let item = CPListItem(
      text: preset.name,
      detailText: "\(preset.area1)   \(preset.area2)",
      image: swatch(preset)
    )
    item.handler = { _, completion in
      dispatch(["type": "preset", "value": preset.id])
      completion()
    }
    return item
  }

  // MARK: - Colors

  /**
   The colors, as a tap rather than a phrase.

   Siri already accepts all 21 by name, but that only helps someone who knows the name and is
   willing to speak it. The same list on screen costs nothing extra: the vocabulary, the hex
   values and the spoken names all come from `LightColorOption`, so the car and Siri can never
   offer different colors.

   Both areas at once. Choosing which one from a car screen would mean a second tap for every
   color, and the pair that makes an area selector worth having is a preset.
   */
  private func makeColorsTemplate() -> CPListTemplate {
    let rows = LightColorOption.allCases.map { option in
      Self.colorRow(name: option.spokenName, hex: option.hex)
    }

    return paged(title: S.t(.tabColors), rows: rows, moreTitle: S.t(.moreColors))
  }

  private static func colorRow(name: String, hex: String) -> CPListItem {
    let item = CPListItem(
      text: name.capitalized,
      detailText: hex.uppercased(),
      image: swatch(hex)
    )
    item.handler = { _, completion in
      // "both" rather than 0: JS reads this payload as a SiriCommand, where the area is a
      // name. CommandRouter maps it back to the native API’s area number.
      dispatch(["type": "color", "value": hex, "area": "both"])
      completion()
    }
    return item
  }

  // MARK: - Voice commands

  /**
   What you can say, because the phrases are invisible otherwise — nothing in the car or on the
   phone lists them, and a phrase you cannot remember is a phrase you will not use.

   Read-only: no row here changes the lights. The four categories each open the full vocabulary
   rather than showing it inline, so the first screen stays four short lines. Reading a column of
   21 color names at speed is exactly what this screen must not ask for.
   */
  private func makeVoiceTemplate() -> CPListTemplate {
    let name = Self.spokenAppName

    let categories: [(pattern: String, detail: String, screen: String, words: [String])] = [
      (
        "«color»", "\(LightColorOption.allCases.count) colors — red, teal, warm white…",
        S.t(.voiceColors), LightColorOption.allCases.map(\.spokenName)
      ),
      (
        "«preset»", "\(LightPresetOption.allCases.count) presets — Burmester, Night Drive…",
        S.t(.voicePresets), LightPresetOption.allCases.map(\.displayName)
      ),
      (
        "«mode»", "solid color, breathe, gradient…",
        S.t(.voiceModes), LightModeOption.allCases.map(\.spokenName)
      ),
      (
        "on / off", "turns the strips off without unpairing",
        S.t(.voicePower), LightPowerOption.allCases.map(\.rawValue)
      ),
    ]

    let rows = categories.map { category in
      let item = CPListItem(text: "\(name) \(category.pattern)", detailText: category.detail)
      item.accessoryType = .disclosureIndicator
      item.handler = { [weak self] _, completion in
        self?.interfaceController?.pushTemplate(
          Self.vocabularyTemplate(title: category.screen, words: category.words),
          animated: true,
          completion: nil
        )
        completion()
      }
      return item
    }

    // No handler: brightness has no spoken phrase at all, so there is nothing to open.
    let brightness = CPListItem(
      text: S.t(.brightness),
      detailText: S.t(.brightnessNoPhrase)
    )

    return CPListTemplate(
      title: S.t(.tabVoice),
      sections: [
        CPListSection(items: rows, header: S.t(.saySiri), sectionIndexTitle: nil),
        CPListSection(items: [brightness], header: S.t(.notSpoken), sectionIndexTitle: nil),
      ]
    )
  }

  /// One screen of accepted words, each written out as the whole phrase — a driver glancing at
  /// this should not have to assemble it from a pattern and a list.
  private static func vocabularyTemplate(title: String, words: [String]) -> CPListTemplate {
    // CarPlay drops a template that exceeds the car's row limit, and the color list is the
    // longest thing in this app by some way. Truncating keeps the screen rather than losing it.
    let items = words.prefix(CPListTemplate.maximumItemCount).map { word in
      CPListItem(text: "\(spokenAppName) \(word)", detailText: nil)
    }

    return CPListTemplate(
      title: title,
      sections: [CPListSection(items: Array(items), header: nil, sectionIndexTitle: nil)]
    )
  }

  /// Read rather than hardcoded: AppShortcut phrases interpolate `applicationName`, which *is*
  /// CFBundleDisplayName, so taking it from the same place means the two cannot drift.
  private static var spokenAppName: String {
    Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Elegant Light"
  }

  private static func controlSections() -> [CPListSection] {
    let brightness = [
      (S.t(.dim), "20"),
      (S.t(.half), "50"),
      (S.t(.full), "100"),
    ].map { label, value in
      row(title: label) { ["type": "brightness", "value": value, "area": "both"] }
    }

    let power = [
      row(title: S.t(.lightsOn)) { ["type": "power", "value": "on"] },
      row(title: S.t(.lightsOff)) { ["type": "power", "value": "off"] },
    ]

    return [
      CPListSection(items: brightness, header: S.t(.brightness), sectionIndexTitle: nil),
      CPListSection(items: power, header: S.t(.power), sectionIndexTitle: nil),
    ]
  }

  /// A row that fires and completes at once — a driver should never be left mid-interaction.
  private static func row(
    title: String,
    command: @escaping () -> [String: String]
  ) -> CPListItem {
    let item = CPListItem(text: title, detailText: nil)
    item.handler = { _, completion in
      dispatch(command())
      completion()
    }
    return item
  }

  /// Every row ends up here. See CommandRouter: the Watch app takes the same path.
  private static func dispatch(_ payload: [String: String]) {
    CommandRouter.route(payload)
  }

  // MARK: - Presets

  private static func loadPresets() -> [Preset] {
    guard
      let json = UserDefaults.standard.string(forKey: "carPlayPresets"),
      let data = json.data(using: .utf8),
      let presets = try? JSONDecoder().decode([Preset].self, from: data),
      !presets.isEmpty
    else {
      // The app has not run since install, so nothing has been published yet. Names alone are
      // still enough to drive with.
      return LightPresetOption.allCases.map {
        Preset(id: $0.rawValue, name: $0.displayName, area1: "#FFFFFF", area2: "#FFFFFF")
      }
    }

    return presets
  }

  /// The preset's two colors side by side. A stylised cabin was tried here and read worse at
  /// 44 points — CarPlay's cap for list images — than two flat blocks of color do.
  private static func swatch(_ preset: Preset) -> UIImage {
    swatch(preset.area1, preset.area2)
  }

  /// A single color fills the whole chip.
  private static func swatch(_ hex: String) -> UIImage {
    swatch(hex, hex)
  }

  private static func swatch(_ area1: String, _ area2: String) -> UIImage {
    let size = CGSize(width: 44, height: 44)
    let renderer = UIGraphicsImageRenderer(size: size)

    return renderer.image { context in
      UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: 10).addClip()

      color(area1).setFill()
      context.fill(CGRect(x: 0, y: 0, width: size.width / 2, height: size.height))
      color(area2).setFill()
      context.fill(CGRect(x: size.width / 2, y: 0, width: size.width / 2, height: size.height))
    }
  }

  private static func color(_ hex: String) -> UIColor {
    var value: UInt64 = 0
    Scanner(string: hex.replacingOccurrences(of: "#", with: "")).scanHexInt64(&value)

    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: 1
    )
  }
}
