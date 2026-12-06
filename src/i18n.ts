import { NativeModules } from "react-native";

/**
 * Two languages, one dictionary, no dependency.
 *
 * An i18n library would bring a provider, a hook and a bundle loader for a table this size,
 * and the language cannot change while the app runs — iOS restarts an app when its language
 * changes — so there is nothing for reactivity to do. A plain lookup resolved once at import
 * is the whole requirement.
 *
 * Only what a customer sees is in here. The Protocol Sweep, the Area Sweep, Command Lab and
 * Diagnostics stay in English: they are identification tools, hidden behind seven taps on the
 * build stamp, and their text is protocol jargon that would read as nonsense translated.
 *
 * Preset names are deliberately absent too. They are identifiers as much as labels — Siri
 * listens for them, CarPlay and the watch print them, and the store listing names them — so
 * they stay in one language everywhere. See src/themes.ts.
 */

const en = {
  // Tabs
  tabManual: "Manual",
  tabPresets: "Presets",
  tabSchedule: "Schedule",
  tabMore: "More",

  // Modes
  modeMono: "Mono",
  modeGradient: "Gradient",
  modeStrobe: "Strobe",
  modeBreathe: "Breathe",
  modeAuto: "Auto",

  // Speeds
  speedExtraSlow: "Extra Slow",
  speedSlow: "Slow",
  speedNormal: "Normal",
  speedFast: "Fast",
  speedVeryFast: "Very Fast",

  // Areas
  area1: "Area 1",
  area2: "Area 2",
  areaBoth: "Both",
  area1Doors: "Area 1 · doors",
  area2Vents: "Area 2 · vents",
  doorsAndConsole: "Doors & console",
  ventsAndTweeters: "Vents & tweeters",
  bothAreas: "both areas",

  // Connection
  connected: "Connected",
  notConnected: "Not Connected",
  noController: "No controller",
  connect: "Connect",
  scan: "Scan",
  stop: "Stop",
  disconnect: "Disconnect",
  unnamedDevice: "Unnamed Device",
  statusReady: "Ready. Scan for your controller.",
  statusLooking: "Looking for the controller...",
  statusNotFound: "Controller not found — tap Scan to connect.",
  statusDisconnected: "Controller disconnected — looking for it again...",
  statusScanStopped: "Scan stopped.",
  statusSiriQueued: "Siri command queued — connecting...",
  statusBluetoothDenied: "Bluetooth permissions were denied.",
  statusLoadFailed: "Could not load saved state. Using defaults.",
  statusSwapped: "Swapped areas",
  statusColorInGradient: "That color is already in the gradient.",
  statusDevUnlocked: "Developer tools unlocked.",
  areasNotIdentified: "Areas: not identified — both strips change together",
  runSweepBelow: "run the sweep below",

  // Presets
  presetsTitle: "Presets",
  presetsHint:
    "Each preset sets both areas at once. Left half of the chip is the door lines, right half the vents.",
  swapAreas: "⇄ Swap Areas",

  // Light control
  lightControlTitle: "Light Control",
  swap: "⇄ Swap",
  saveCurrentColor: "+ Save Current Color",
  modeLabel: "Mode",
  addCurrentColor: "Add Current Color",
  gradientNeedsTwo: "Add at least 2 colors to start.",

  // Schedule
  scheduleTitle: "Schedule",
  scheduleSubtitle: "Set the cabin by the hour",
  scheduleOn: "✓ Automatic on connect",
  scheduleOff: "Automatic on connect",
  scheduleClosedByCycle: "Closed — Preset Cycle is running",
  cycleTitle: "Preset Cycle",
  cycleSubtitle: "Fade through presets on a timer",
  cycleOn: "✓ Cycling — tap to stop",
  cycleOff: "cycle off",
  cycleClosedBySchedule: "Closed — the Schedule is running",

  // Custom presets
  customPresetsTitle: "Custom Presets",
  customPresetsSubtitle: "Save cabins of your own",
  nameThisCabin: "Name this cabin",
  saveCurrent: "Save Current",
  nothingSavedYet: "Nothing saved yet.",
  holdToDelete: "Hold a preset to delete it.",
  applyNow: "Apply Now",
  seePlansArrow: "See plans ›",

  // Subscription
  subscriptionTitle: "Subscription",
  subscriptionFree:
    "Free as it stands: the cabin, color, brightness, power and four presets. A subscription adds the other twelve presets, the effect modes, your own saved cabins, the schedule, the cycle, Siri and CarPlay.",
  subscriptionGrandfathered:
    "You have the full app for free — it was yours before subscriptions existed, and it stays that way.",
  subscriptionStale:
    "Active. The store could not be reached just now, so this is the last answer it gave.",
  subscriptionNoProducts:
    "Open for now. The store has no plans on sale yet, so nothing is charged; this is checked again each time the app starts.",
  subscriptionActive: "Active. Thank you for supporting the app.",
  restorePurchases: "Restore Purchases",
  seePlans: "See Plans",
  manage: "Manage",
  storeChecking: "Checking with the store...",
  storeRestored: "Purchase restored.",
  storeNoPurchase: "No purchase found on this account.",
  storeUnreachable: "Could not reach the store.",

  // Siri card
  siriColor: "Color",
  siriPreset: "Preset",
  siriMode: "Mode",
  siriPower: "Power",
  siriBrightness: "Brightness",
  siriNoResponse: "If Siri does not respond",

  // Paywall
  payTerms: "Terms",
  payPrivacy: "Privacy",
  payLifetime: "Lifetime",
  payLifetimePeriod: "one payment",
  payLifetimeDetail: "Yours permanently. Does not renew.",
  payYearly: "Yearly",
  payYearlyPeriod: "per year",
  payYearlyDetail: "Renews yearly until canceled.",
  payMonthly: "Monthly",
  payMonthlyPeriod: "per month",
  payMonthlyDetail: "Renews monthly until canceled.",
  payBenefitPresets: "All {n} presets, set for a cabin",
  payBenefitEffects: "Gradient, breathe, strobe and auto effects",
  payBenefitCabins: "Your own cabins, saved and recalled in one tap",
  payBenefitSchedule: "A daily schedule, and the preset cycle",
  payBenefitSiri: "Siri and CarPlay, phone left in your pocket",
  payTrialSingle: "Your first {period} is free; you are charged {price} when it ends.",
  payTrialPlural:
    "Your first {period} are free; you are charged {price} when the free period ends.",
  payStoreUnreachable: "Could not reach the store. Check your connection and try again.",
  payPurchaseIncomplete: "The purchase did not complete.",
  payNoPrevious: "No previous purchase found on this account.",
  payRestoreUnreachable: "Could not reach the store to restore.",
  payFreeNote: "Connecting, color, brightness, power and four presets stay free.",
  payNoOptions: "No purchase options are available right now.",
  payRestoring: "Restoring...",
  payBack: "Back to the app",
  payLegal:
    "Subscriptions renew automatically until canceled. Cancel any time in your account settings, at least 24 hours before the period ends. Any free period is shown above when your account qualifies for one, and is offered once. Lifetime is a single payment and does not renew.",

  // Status lines with values. {name} is replaced by tf().
  statusScanning: "Scanning...",
  statusConnecting: "Connecting...",
  statusConnectingTo: "Connecting to {name}...",
  statusConnectedSummary:
    "Connected. {chars} characteristics, {subs} notify subscriptions, {steps} sweep steps.",
  statusConnectFailed: "Connect failed: {error}",
  statusDisconnectFailed: "Disconnect failed: {error}",
  statusDisconnectedPlain: "Disconnected.",
  statusSendFailed: "Send failed: {error}",
  statusSetConnectToSend: "{what} set — connect to send it.",
  statusApplied: "Applied {what}.",
  statusAppliedBroadcast:
    "Applied {what} — both strips show the Area 1 color until area addressing is found.",
  statusGradientFull: "A gradient holds up to {max} colors.",
  statusGradientAdded: "Added {color} to the gradient.",
  statusPowerFailed: "Power failed: {error}",
  statusLights: "Lights {state}.",
  statusSiriBrightness: "Siri: brightness {level}% on {target}.",
  statusSiriMode: "Siri: {mode} on {target}.",
  statusSiriColor: "Siri: {color} on {area}.",
  statusColorBuiltIn: "{color} is already a built-in color.",
  statusColorSaved: "Saved {color}.",
  statusSavedName: "Saved \"{name}\".",
  statusSlotSaved: "{name} saved from the current cabin.",
  brightnessWhat: "brightness {level}%",
  brightnessLabel: "Brightness ({pct}%)",
  customDefaultName: "Custom {n}",
  unknownBleError: "Unknown BLE error",

  // Short labels
  doors: "doors",
  vents: "vents",
  nowMarker: "  · now",
  areasLabel: "Areas: {label}",
  plans: "Plans",
  cyclePicked: "{n} of {max} picked",
  cycleAll: "All {n} presets",
  cycleEvery: "every {n} min",
  cycleStart: "Start cycling every {n} min",

  // Helper paragraphs
  helpAreasUnaddressed:
    "This controller has not told us how to address each area, so commands go to both strips together.",
  helpSwatches:
    "Built-in colors above the line, yours below. Long-press one of yours to remove it.",
  helpModes:
    "Breathe and auto run on the controller and keep going with the app closed — breathe keeps your color, auto uses the chip's own palette. Gradient and strobe are computed on the phone, so they use your colors but need the app running.",
  helpGradient:
    "The phone cycles these colors and fades between them. Tap a chip to remove it.",
  helpSpeed:
    "Drives gradient and strobe on the phone, and is sent to the controller for breathe and auto.",
  helpSchedule:
    "Three intervals. Each stores both areas in full — color, brightness and mode — and runs from its start time until the next one begins, the last wrapping past midnight. Set the cabin up in Light Control, then Save Current on the interval you want it on. Applied once each time the app connects.",
  helpCycle:
    "Step through a handful of presets on a timer, fading from one to the next over about {seconds} seconds. Pick up to {max}; with none picked it runs through all {all}. It uses the app's own clock, so it only advances while the app is open, and it overrides the schedule once it starts.",
  helpCustomPresets:
    "Build a cabin here — tap an area, pick its color — then name it and save. It stores both colors, both brightness levels and the mode, and comes back in one tap.",
  helpSubscriptionManage:
    "Manage opens your store account, which is the only place a subscription can be canceled. Restore brings a purchase back after reinstalling or on a new device.",
  helpSiriLocked:
    "Siri and CarPlay carry the four free presets, power, color and brightness. The rest ask for a subscription when spoken.",
  helpSiriIntro:
    "Say \u201CHey Siri\u201D first. The app opens to perform the command, then applies it — a second or two of delay is it reconnecting, not a fault.",
  helpSiriBrightness:
    "No spoken phrase — a number cannot appear in a Siri shortcut phrase. Use the Shortcuts app action \u201CSet Light Brightness\u201D, which is also where the CarPlay-connect automation lives.",
  helpSiriLanguage:
    "Check Settings → Siri → Language is English. The phrases are built as English text, so another language will not match however clearly you say them.",
} as const;

export type StringKey = keyof typeof en;

const tr: Record<StringKey, string> = {
  tabManual: "Manuel",
  tabPresets: "Hazır",
  tabSchedule: "Program",
  tabMore: "Daha",

  modeMono: "Tek Renk",
  modeGradient: "Geçiş",
  modeStrobe: "Flaş",
  modeBreathe: "Nefes",
  modeAuto: "Otomatik",

  speedExtraSlow: "Çok Yavaş",
  speedSlow: "Yavaş",
  speedNormal: "Normal",
  speedFast: "Hızlı",
  speedVeryFast: "Çok Hızlı",

  area1: "Bölge 1",
  area2: "Bölge 2",
  areaBoth: "İkisi",
  area1Doors: "Bölge 1 · kapılar",
  area2Vents: "Bölge 2 · havalandırma",
  doorsAndConsole: "Kapılar ve konsol",
  ventsAndTweeters: "Havalandırma ve tweeterlar",
  bothAreas: "her iki bölge",

  connected: "Bağlandı",
  notConnected: "Bağlı Değil",
  noController: "Kumanda yok",
  connect: "Bağlan",
  scan: "Tara",
  stop: "Durdur",
  disconnect: "Bağlantıyı Kes",
  unnamedDevice: "Adsız Cihaz",
  statusReady: "Hazır. Kumandanı taratmaya başla.",
  statusLooking: "Kumanda aranıyor...",
  statusNotFound: "Kumanda bulunamadı — bağlanmak için Tara'ya dokun.",
  statusDisconnected: "Kumandayla bağlantı koptu — yeniden aranıyor...",
  statusScanStopped: "Tarama durduruldu.",
  statusSiriQueued: "Siri komutu sıraya alındı — bağlanılıyor...",
  statusBluetoothDenied: "Bluetooth izni verilmedi.",
  statusLoadFailed: "Kayıtlı ayarlar yüklenemedi. Varsayılanlar kullanılıyor.",
  statusSwapped: "Bölgeler değiştirildi",
  statusColorInGradient: "Bu renk geçişte zaten var.",
  statusDevUnlocked: "Geliştirici araçları açıldı.",
  areasNotIdentified: "Bölgeler ayrıştırılamadı — iki şerit birlikte değişiyor",
  runSweepBelow: "aşağıdaki taramayı çalıştır",

  presetsTitle: "Hazır Ayarlar",
  presetsHint:
    "Her hazır ayar iki bölgeyi birden ayarlar. Dairenin sol yarısı kapı çizgileri, sağ yarısı havalandırma.",
  swapAreas: "⇄ Bölgeleri Değiştir",

  lightControlTitle: "Işık Kontrolü",
  swap: "⇄ Değiştir",
  saveCurrentColor: "+ Rengi Kaydet",
  modeLabel: "Mod",
  addCurrentColor: "Rengi Ekle",
  gradientNeedsTwo: "Başlamak için en az 2 renk ekle.",

  scheduleTitle: "Program",
  scheduleSubtitle: "Kabini saate göre ayarla",
  scheduleOn: "✓ Bağlanınca otomatik",
  scheduleOff: "Bağlanınca otomatik",
  scheduleClosedByCycle: "Kapalı — Hazır Ayar Döngüsü çalışıyor",
  cycleTitle: "Hazır Ayar Döngüsü",
  cycleSubtitle: "Hazır ayarlar arasında zamanlı geçiş",
  cycleOn: "✓ Dönüyor — durdurmak için dokun",
  cycleOff: "döngü kapalı",
  cycleClosedBySchedule: "Kapalı — Program çalışıyor",

  customPresetsTitle: "Kendi Ayarların",
  customPresetsSubtitle: "Kendi kabinlerini kaydet",
  nameThisCabin: "Bu kabine bir ad ver",
  saveCurrent: "Mevcudu Kaydet",
  nothingSavedYet: "Henüz kayıt yok.",
  holdToDelete: "Silmek için bir ayara basılı tut.",
  applyNow: "Şimdi Uygula",
  seePlansArrow: "Planlara bak ›",

  subscriptionTitle: "Abonelik",
  subscriptionFree:
    "Şu hâliyle ücretsiz: kabin, renk, parlaklık, güç ve dört hazır ayar. Abonelik diğer on iki hazır ayarı, efekt modlarını, kendi kaydettiğin kabinleri, programı, döngüyü, Siri'yi ve CarPlay'i ekler.",
  subscriptionGrandfathered:
    "Uygulamanın tamamı sende ücretsiz — abonelikler çıkmadan önce senindi, öyle de kalıyor.",
  subscriptionStale:
    "Etkin. Mağazaya şu an ulaşılamadı, bu onun verdiği son cevap.",
  subscriptionNoProducts:
    "Şimdilik açık. Mağazada henüz satışta plan yok, yani bir ücret alınmıyor; bu her açılışta yeniden denetleniyor.",
  subscriptionActive: "Etkin. Uygulamayı desteklediğin için teşekkürler.",
  restorePurchases: "Satın Alımları Geri Yükle",
  seePlans: "Planlara Bak",
  manage: "Yönet",
  storeChecking: "Mağazaya soruluyor...",
  storeRestored: "Satın alım geri yüklendi.",
  storeNoPurchase: "Bu hesapta satın alım bulunamadı.",
  storeUnreachable: "Mağazaya ulaşılamadı.",

  siriColor: "Renk",
  siriPreset: "Hazır Ayar",
  siriMode: "Mod",
  siriPower: "Güç",
  siriBrightness: "Parlaklık",
  siriNoResponse: "Siri cevap vermezse",

  payTerms: "Koşullar",
  payPrivacy: "Gizlilik",
  payLifetime: "Ömür Boyu",
  payLifetimePeriod: "tek ödeme",
  payLifetimeDetail: "Kalıcı olarak senin. Yenilenmez.",
  payYearly: "Yıllık",
  payYearlyPeriod: "yılda",
  payYearlyDetail: "İptal edilene kadar yılda bir yenilenir.",
  payMonthly: "Aylık",
  payMonthlyPeriod: "ayda",
  payMonthlyDetail: "İptal edilene kadar ayda bir yenilenir.",
  payBenefitPresets: "Kabine göre ayarlanmış {n} hazır ayarın hepsi",
  payBenefitEffects: "Geçiş, nefes, flaş ve otomatik efektler",
  payBenefitCabins: "Kendi kabinlerin, kaydedilip tek dokunuşla geri gelir",
  payBenefitSchedule: "Günlük program ve hazır ayar döngüsü",
  payBenefitSiri: "Siri ve CarPlay, telefon cebinde kalsın",
  payTrialSingle: "İlk {period} ücretsiz; süre bitince {price} tahsil edilir.",
  payTrialPlural: "İlk {period} ücretsiz; ücretsiz süre bitince {price} tahsil edilir.",
  payStoreUnreachable: "Mağazaya ulaşılamadı. Bağlantını denetleyip tekrar dene.",
  payPurchaseIncomplete: "Satın alma tamamlanmadı.",
  payNoPrevious: "Bu hesapta önceki bir satın alım bulunamadı.",
  payRestoreUnreachable: "Geri yükleme için mağazaya ulaşılamadı.",
  payFreeNote: "Bağlanma, renk, parlaklık, güç ve dört hazır ayar ücretsiz kalır.",
  payNoOptions: "Şu anda satın alma seçeneği yok.",
  payRestoring: "Geri yükleniyor...",
  payBack: "Uygulamaya dön",
  payLegal:
    "Abonelikler iptal edilene kadar otomatik yenilenir. Hesap ayarlarından, dönem bitmeden en az 24 saat önce istediğin zaman iptal edebilirsin. Ücretsiz süre, hesabın hak kazandığında yukarıda gösterilir ve bir kez sunulur. Ömür Boyu tek ödemedir ve yenilenmez.",

  statusScanning: "Taranıyor...",
  statusConnecting: "Bağlanılıyor...",
  statusConnectingTo: "{name} cihazına bağlanılıyor...",
  statusConnectedSummary:
    "Bağlandı. {chars} karakteristik, {subs} bildirim aboneliği, {steps} tarama adımı.",
  statusConnectFailed: "Bağlantı başarısız: {error}",
  statusDisconnectFailed: "Bağlantı kesilemedi: {error}",
  statusDisconnectedPlain: "Bağlantı kesildi.",
  statusSendFailed: "Gönderilemedi: {error}",
  statusSetConnectToSend: "{what} ayarlandı — göndermek için bağlan.",
  statusApplied: "{what} uygulandı.",
  statusAppliedBroadcast:
    "{what} uygulandı — bölge adresleme bulunana kadar iki şerit de Bölge 1 rengini gösteriyor.",
  statusGradientFull: "Bir geçiş en fazla {max} renk tutar.",
  statusGradientAdded: "{color} geçişe eklendi.",
  statusPowerFailed: "Güç komutu başarısız: {error}",
  statusLights: "Işıklar {state}.",
  statusSiriBrightness: "Siri: {target} parlaklık %{level}.",
  statusSiriMode: "Siri: {target} {mode}.",
  statusSiriColor: "Siri: {area} {color}.",
  statusColorBuiltIn: "{color} zaten hazır renklerden biri.",
  statusColorSaved: "{color} kaydedildi.",
  statusSavedName: "\"{name}\" kaydedildi.",
  statusSlotSaved: "{name}, mevcut kabinden kaydedildi.",
  brightnessWhat: "parlaklık %{level}",
  brightnessLabel: "Parlaklık (%{pct})",
  customDefaultName: "Kabin {n}",
  unknownBleError: "Bilinmeyen BLE hatası",

  doors: "kapılar",
  vents: "havalandırma",
  nowMarker: "  · şimdi",
  areasLabel: "Bölgeler: {label}",
  plans: "Planlar",
  cyclePicked: "{max} içinden {n} seçili",
  cycleAll: "{n} hazır ayarın hepsi",
  cycleEvery: "{n} dakikada bir",
  cycleStart: "{n} dakikada bir döndürmeye başla",

  helpAreasUnaddressed:
    "Bu kumanda her bölgenin nasıl adresleneceğini bildirmedi, bu yüzden komutlar iki şeride birden gidiyor.",
  helpSwatches:
    "Çizginin üstünde hazır renkler, altında seninkiler. Kendi renklerinden birini silmek için basılı tut.",
  helpModes:
    "Nefes ve otomatik kumandanın kendisinde çalışır, uygulama kapalıyken de devam eder — nefes senin rengini korur, otomatik çipin kendi paletini kullanır. Geçiş ve flaş telefonda hesaplanır, yani senin renklerini kullanır ama uygulamanın açık olmasını gerektirir.",
  helpGradient:
    "Telefon bu renkleri sırayla dolaşır ve aralarında yumuşak geçiş yapar. Bir rengi kaldırmak için üstüne dokun.",
  helpSpeed:
    "Geçiş ve flaşı telefonda sürer; nefes ve otomatik için kumandaya gönderilir.",
  helpSchedule:
    "Üç aralık. Her biri iki bölgeyi de eksiksiz saklar — renk, parlaklık ve mod — ve başlangıç saatinden bir sonraki başlayana kadar çalışır, sonuncusu gece yarısını aşar. Kabini Işık Kontrolü'nde kur, sonra istediğin aralıkta Mevcudu Kaydet'e bas. Uygulama her bağlandığında bir kez uygulanır.",
  helpCycle:
    "Birkaç hazır ayar arasında zamanlı olarak dolaşır, birinden diğerine yaklaşık {seconds} saniyede geçer. En fazla {max} tane seç; hiçbiri seçili değilse {all} ayarın hepsini dolaşır. Uygulamanın kendi saatini kullanır, yani yalnızca uygulama açıkken ilerler ve başladığında programın önüne geçer.",
  helpCustomPresets:
    "Kabini burada kur — bir bölgeye dokun, rengini seç — sonra ad verip kaydet. İki rengi, iki parlaklık seviyesini ve modu saklar, tek dokunuşla geri gelir.",
  helpSubscriptionManage:
    "Yönet, mağaza hesabını açar; bir abonelik yalnızca oradan iptal edilebilir. Geri Yükle, yeniden kurulumdan sonra veya yeni bir cihazda satın alımı geri getirir.",
  helpSiriLocked:
    "Siri ve CarPlay dört ücretsiz hazır ayarı, gücü, rengi ve parlaklığı taşır. Geri kalanı söylendiğinde abonelik ister.",
  helpSiriIntro:
    "Önce \u201CHey Siri\u201D de. Uygulama komutu yerine getirmek için açılır, sonra uygular — bir iki saniyelik gecikme yeniden bağlanmasıdır, arıza değil.",
  helpSiriBrightness:
    "Sesli kalıbı yok — bir Siri kısayol kalıbında sayı yer alamaz. Kısayollar uygulamasındaki \u201CSet Light Brightness\u201D eylemini kullan; CarPlay bağlantı otomasyonu da orada.",
  helpSiriLanguage:
    "Ayarlar → Siri → Dil'in İngilizce olduğundan emin ol. Kalıplar İngilizce metin olarak kuruldu, başka bir dilde ne kadar net söylersen söyle eşleşmez.",
};

/**
 * The OS language, read once.
 *
 * Three sources, in order of how much they can be trusted here. `Intl` is answered by Hermes
 * from the system locale and is the one that actually works under the New Architecture —
 * `NativeModules.SettingsManager` came back undefined on a Turkish simulator, which is how
 * the first attempt at this shipped an English UI to a Turkish phone. The other two stay as
 * fallbacks in case a build has Intl stripped.
 *
 * Anything that is not Turkish falls through to English: with two languages an allowlist is
 * both shorter and safer than a denylist.
 */
function deviceLanguage(): string {
  const sources: Array<() => string | undefined> = [
    () => Intl?.DateTimeFormat?.().resolvedOptions?.().locale,
    () => {
      const settings = NativeModules.SettingsManager?.settings;
      return settings?.AppleLocale ?? settings?.AppleLanguages?.[0];
    },
    () => NativeModules.I18nManager?.localeIdentifier,
  ];

  for (const read of sources) {
    try {
      const tag = read();
      if (typeof tag === "string" && tag.length > 0) {
        return tag;
      }
    } catch (error) {
      // Never fatal: a missing API must not stop the app from rendering in English.
      console.warn("i18n: a language source failed", error);
    }
  }

  return "en";
}

export const isTurkish = deviceLanguage().toLowerCase().startsWith("tr");

const table: Record<StringKey, string> = isTurkish ? tr : en;

/** Look up a string in the device's language. */
export function t(key: StringKey): string {
  return table[key];
}

/**
 * The same, with `{name}` placeholders filled in.
 *
 * Turkish puts its parts in a different order from English — "Siri: brightness 40% on Area 1"
 * against "Siri: Bölge 1 parlaklık %40" — so the values are named rather than positional and
 * each translation places them where its own grammar wants them.
 */
export function tf(key: StringKey, values: Record<string, string | number>): string {
  return table[key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}
