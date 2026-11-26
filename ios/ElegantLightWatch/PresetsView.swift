import SwiftUI
import WatchKit

struct PresetsView: View {
  @ObservedObject var link: WatchLink

  var body: some View {
    List {
      if link.presets.isEmpty {
        empty
      }

      ForEach(link.presets) { preset in
        Button {
          WKInterfaceDevice.current().play(.click)
          link.apply(preset)
        } label: {
          row(preset)
        }
      }

      if link.locked > 0 {
        // No button: the plans are on the phone and there is nothing useful to tap here.
        Text("\(link.locked) more with a subscription")
          .font(.footnote)
          .foregroundStyle(.secondary)
      }

      if let failure = link.failure {
        Text(failure)
          .font(.footnote)
          .foregroundStyle(.orange)
      }
    }
    .navigationTitle("Cabin")
    .onAppear { link.refresh() }
  }

  /// Why the list is empty, which is three different situations and used to be one sentence
  /// that guessed. Guessing sent the user to do something they had already done.
  @ViewBuilder private var empty: some View {
    if link.unreachable {
      Text("Can't reach your iPhone. Keep it nearby, unlocked, with Elegant Light installed.")
        .font(.footnote)
        .foregroundStyle(.orange)

      Button("Try again") { link.refresh() }
    } else if link.answered {
      Text("Your iPhone has no presets yet. Open Elegant Light there once.")
        .font(.footnote)
        .foregroundStyle(.secondary)
    } else {
      HStack(spacing: 8) {
        ProgressView()
        Text("Asking your iPhone…")
          .font(.footnote)
          .foregroundStyle(.secondary)
      }
    }
  }

  /// The pair of colors, then the name. A preset is recognised by its colors long before its
  /// name is read, and on a watch the glance is the whole interaction.
  private func row(_ preset: WatchPreset) -> some View {
    HStack(spacing: 10) {
      HStack(spacing: 0) {
        Color(hex: preset.area1)
        Color(hex: preset.area2)
      }
      .frame(width: 26, height: 26)
      .clipShape(Circle())

      Text(preset.name)
        .lineLimit(1)

      Spacer()

      if link.applying == preset.id {
        ProgressView()
      }
    }
  }
}

extension Color {
  /// The hex strings come from src/themes.ts, in the form `#RRGGBB`.
  init(hex: String) {
    var value: UInt64 = 0
    Scanner(string: hex.replacingOccurrences(of: "#", with: "")).scanHexInt64(&value)

    self.init(
      red: Double((value >> 16) & 0xFF) / 255,
      green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255
    )
  }
}
