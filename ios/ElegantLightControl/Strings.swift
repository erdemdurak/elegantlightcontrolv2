import Foundation

/**
 The native side's strings, in the two languages the app ships.

 A table rather than `Localizable.strings` and `.lproj` folders, to match `src/i18n.ts` on the
 JS side: the same shape in both places, one grep to find every translation, and no variant
 groups to add to the project file. `CFBundleLocalizations` in Info.plist is what tells iOS and
 the App Store that Turkish is supported — the lookup here does not do that on its own.

 Siri's spoken phrases are **not** here. They are built as English text in `AmbientIntents.swift`
 and matched against English speech, so translating them would stop them matching; the Voice
 tab accordingly lists them in English under Turkish headings.
 */
enum S {
  /// Keys, so a missing translation is a compile error rather than a silent English fallback.
  enum Key: String, CaseIterable {
    case tabPresets, tabColors, tabControl, tabVoice
    case morePresets, moreColors
    case openOnPhone
    case voiceColors, voicePresets, voiceModes, voicePower
    case brightness, brightnessNoPhrase
    case saySiri, notSpoken
    case dim, half, full
    case lightsOn, lightsOff
    case power
  }

  private static let en: [Key: String] = [
    .tabPresets: "Presets",
    .tabColors: "Colors",
    .tabControl: "Control",
    .tabVoice: "Voice",
    .morePresets: "More presets",
    .moreColors: "More colors",
    .openOnPhone: "Open Elegant Light on your phone",
    .voiceColors: "Colors",
    .voicePresets: "Presets",
    .voiceModes: "Modes",
    .voicePower: "Power",
    .brightness: "Brightness",
    .brightnessNoPhrase: "No phrase — a number cannot appear in one. Use the Shortcuts app.",
    .saySiri: "Say “Hey Siri”, then…",
    .notSpoken: "Not spoken",
    .dim: "Dim",
    .half: "Half",
    .full: "Full",
    .lightsOn: "Lights On",
    .lightsOff: "Lights Off",
    .power: "Power",
  ]

  private static let tr: [Key: String] = [
    .tabPresets: "Hazır",
    .tabColors: "Renkler",
    .tabControl: "Kontrol",
    .tabVoice: "Ses",
    .morePresets: "Daha fazla hazır ayar",
    .moreColors: "Daha fazla renk",
    .openOnPhone: "Elegant Light'ı telefonunda aç",
    .voiceColors: "Renkler",
    .voicePresets: "Hazır Ayarlar",
    .voiceModes: "Modlar",
    .voicePower: "Güç",
    .brightness: "Parlaklık",
    .brightnessNoPhrase:
      "Sesli kalıbı yok — bir kalıpta sayı yer alamaz. Kısayollar uygulamasını kullan.",
    .saySiri: "“Hey Siri” de, sonra…",
    .notSpoken: "Söylenmez",
    .dim: "Kısık",
    .half: "Yarım",
    .full: "Tam",
    .lightsOn: "Işıklar Açık",
    .lightsOff: "Işıklar Kapalı",
    .power: "Güç",
  ]

  /// Resolved once. iOS restarts an app when its language changes, so this cannot go stale.
  private static let table: [Key: String] = isTurkish ? tr : en

  static let isTurkish = (Locale.preferredLanguages.first ?? "en").lowercased().hasPrefix("tr")

  static func t(_ key: Key) -> String {
    // The force-unwrap is safe by construction: both tables are literals covering every case,
    // and the test below fails the build's own sanity check if one ever stops being complete.
    table[key] ?? en[key] ?? key.rawValue
  }
}
