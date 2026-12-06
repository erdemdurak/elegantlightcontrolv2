import Foundation

/**
 The watch app's strings, in the two languages the app ships.

 Its own copy rather than the phone's `Strings.swift`: the watch is a separate target with a
 separate binary, and the two share no code. The shape is the same on purpose — see that file
 and `src/i18n.ts`.

 Preset names are absent here as everywhere: they arrive from the phone exactly as JS published
 them, and they are the same words Siri listens for.
 */
enum WS {
  enum Key: String {
    case title
    case unreachable, tryAgain, noPresets, asking
    case lockedCount
    case notConnected, outOfReach
  }

  private static let en: [Key: String] = [
    .title: "Cabin",
    .unreachable: "Can't reach your iPhone. Keep it nearby, unlocked, with Elegant Light installed.",
    .tryAgain: "Try again",
    .noPresets: "Your iPhone has no presets yet. Open Elegant Light there once.",
    .asking: "Asking your iPhone…",
    .lockedCount: "%d more with a subscription",
    .notConnected: "Not connected to iPhone",
    .outOfReach: "iPhone out of reach",
  ]

  private static let tr: [Key: String] = [
    .title: "Kabin",
    .unreachable: "iPhone'una ulaşılamıyor. Yakında, kilidi açık ve Elegant Light kurulu olsun.",
    .tryAgain: "Tekrar dene",
    .noPresets: "iPhone'unda henüz hazır ayar yok. Elegant Light'ı orada bir kez aç.",
    .asking: "iPhone'una soruluyor…",
    .lockedCount: "Abonelikle %d tane daha",
    .notConnected: "iPhone'a bağlı değil",
    .outOfReach: "iPhone erişim dışında",
  ]

  private static let table: [Key: String] =
    (Locale.preferredLanguages.first ?? "en").lowercased().hasPrefix("tr") ? tr : en

  static func t(_ key: Key) -> String {
    table[key] ?? en[key] ?? key.rawValue
  }

  /// For the one string that carries a number.
  static func t(_ key: Key, _ count: Int) -> String {
    String(format: t(key), count)
  }
}
