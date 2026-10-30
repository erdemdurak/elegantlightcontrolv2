import AsyncStorage from "@react-native-async-storage/async-storage";
import Slider from "@react-native-community/slider";
import Svg, { Circle, Path } from "react-native-svg";
import ColorPickerRaw from "react-native-wheel-color-picker";

/**
 * The wheel sizes itself from its own root style (`[ss.root, ..., style]`, root is flex:1),
 * so the size has to go on the component, not a wrapper. `style` is missing from the
 * package's type definitions even though it is applied, hence the cast.
 */
const ColorPicker = ColorPickerRaw as unknown as React.ComponentType<
  Record<string, unknown> & { style?: { width: number; height: number } }
>;
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  ActivityIndicator,
  Dimensions,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { Device } from "react-native-ble-plx";

import {
  BleAmbientController,
  type GattEntry,
  type SweepStep,
  type ZoneSweepStep,
} from "./src/ble/bleAmbientController";
import type {
  AmbientMode,
  AppStateSnapshot,
  CustomPreset,
  DayNightProfile,
  ScheduleSlot,
  ControlTarget,
  LightSettings,
  LockedProfile,
} from "./src/types";
import {
  CROSSFADE_MS,
  computeEffectRgb,
  crossfadeRgb,
  frameIntervalMs,
  isAnimatedMode,
} from "./src/ble/effectEngine";
import {
  consumeSiriCommand,
  onCarPlayCommand,
  publishEntitlement,
  publishPresets,
  type SiriCommand,
} from "./src/ble/siriCommands";
import {
  publishDeviceId,
  seedNativeState,
  setNativeSuppressed,
} from "./src/ble/nativeBle";
import { hexToHsv, hexToRgb, hsvToHex, hsvToRgb, vibrantSaturation } from "./src/utils/color";
import { Paywall } from "./src/components/Paywall";
import {
  MANAGE_URL,
  loadEntitlement,
  restore as restorePurchases,
  startPurchaseListeners,
  type Entitlement,
} from "./src/billing/entitlement";
import { FREE_MODES, FREE_THEME_IDS, isModeFree, isThemeFree } from "./src/billing/gate";
import { InteriorPreview } from "./src/components/InteriorPreview";
import {
  BUILT_IN_THEMES,
  defaultSchedule,
  slotAt,
  themeToProfile,
  themeToSettings,
  type Theme,
} from "./src/themes";
import { isCarPlayActive } from "./src/ble/carPlayStatus";
import { APP_SPOKEN_NAME, SIRI_COLOR_NAMES, SIRI_MODE_NAMES } from "./src/siriPhrases";

const STORAGE_KEY = "ambient-light-controller-state";

/** Bump on every build so "which version am I running" is answerable at a glance. */
/**
 * The four tabs. Everything the app does belongs to exactly one of them; the sections
 * themselves are unchanged, they are simply gated on `tab`.
 *
 * Connect has no tab of its own: Scan lives in the header, where it is reachable from every
 * tab and only shows while nothing is connected. Stop, Disconnect and the sweeps are rare
 * enough to sit under More.
 *
 * Icons are inline SVG paths rather than an icon package — four glyphs is not worth a
 * dependency, and `react-native-svg` is already here.
 */
type TabKey = "manual" | "presets" | "schedule" | "more";

type IconName = "sliders" | "grid" | "clock" | "dots";

const TABS: { key: TabKey; label: string; icon: IconName }[] = [
  { key: "manual", label: "Manual", icon: "sliders" },
  { key: "presets", label: "Presets", icon: "grid" },
  { key: "schedule", label: "Schedule", icon: "clock" },
  { key: "more", label: "More", icon: "dots" },
];

function TabIcon({ name, color }: { name: IconName; color: string }) {
  const stroke = { stroke: color, strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      {name === "sliders" ? (
        <>
          <Path d="M4 7h8M16 7h4M4 12h4M12 12h8M4 17h12M19 17h1" {...stroke} />
          <Circle cx={14} cy={7} r={2} {...stroke} />
          <Circle cx={10} cy={12} r={2} {...stroke} />
          <Circle cx={17} cy={17} r={2} {...stroke} />
        </>
      ) : null}
      {name === "grid" ? (
        <Path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" {...stroke} />
      ) : null}
      {name === "clock" ? (
        <>
          <Circle cx={12} cy={12} r={8.5} {...stroke} />
          <Path d="M12 7v5.2l3.2 2" {...stroke} />
        </>
      ) : null}
      {name === "dots" ? (
        <>
          <Circle cx={5} cy={12} r={1.6} fill={color} />
          <Circle cx={12} cy={12} r={1.6} fill={color} />
          <Circle cx={19} cy={12} r={1.6} fill={color} />
        </>
      ) : null}
    </Svg>
  );
}

const BUILD_LABEL = "v2 · lenze-v103 · freemium";

/**
 * Protocol Sweep, Area Sweep, Command Lab and Diagnostics are identification tools — they were
 * needed to find the protocol, not to use the lights. They stay hidden in a release build: an
 * App Store reviewer landing on a screen that writes arbitrary hex to a BLE device is a
 * rejection waiting to happen.
 *
 * On in a dev build. In release, tap the build stamp this many times to bring them back.
 */
const DEV_TOOLS_TAPS = 7;

/**
 * Erdem's own palette, ordered around the wheel rather than as given so the grid reads as a
 * spectrum: reds and warms, then greens, then blues and violets, ending on white.
 *
 * Most entries are fully saturated — one channel at 255, one at 0. The two salmons are the
 * deliberate exceptions and will read paler on the strip, which is the intent, not the
 * dilution bug that made the previous palette look washed.
 *
 * Two pairs given in the list were exact duplicates (orange 2 / orange 3, orange / red 2) and
 * are stored once: the grid keys swatches by colour, so a repeat would collide.
 */
const presetColors = [
  "#FF0000", // red
  "#FF2100", // orange
  "#FF5300", // orange 2
  "#FF9100", // light orange
  "#FFCB3D", // salmon
  "#FFBB70", // salmon 2
  "#FFF600", // yellow 2
  "#FFFF00", // yellow
  "#B4FF00", // light yellow
  "#57FF00", // green-yellow
  "#00FF00", // green
  "#00FF0C", // light green
  "#00FFA3", // teal
  "#00B894", // deep teal
  "#00FFF7", // teal 2
  "#00FFED", // electric blue
  "#00BBFF", // baby blue
  "#005FFF", // light blue
  "#0008FF", // violet 2
  "#0000FF", // blue
  "#1500FF", // blue 3
  "#2000FF", // blue 2
  "#3800FF", // violet
  "#A400FF", // purple
  "#FF00D3", // pink 2
  "#FF009E", // pink
  "#EB4393", // rose
  "#FFFFFF", // white
];

const modeOptions: AmbientMode[] = ["monochrome", "gradient", "strobe", "breathe", "auto"];

/**
 * Button labels. "monochrome" is the stored value — renaming it would invalidate saved state
 * and the Siri mode enum — but it is long enough to wrap the row onto two lines now that auto
 * is there, so it displays as "Mono".
 */
const modeLabels: Record<AmbientMode, string> = {
  monochrome: "Mono",
  gradient: "Gradient",
  strobe: "Strobe",
  breathe: "Breathe",
  auto: "Auto",
};

const speedLabels: Record<number, string> = {
  1: "Extra Slow",
  2: "Slow",
  3: "Normal",
  4: "Fast",
  5: "Very Fast",
};

const targetOptions: Array<{ key: ControlTarget; label: string }> = [
  { key: "area1", label: "Area 1" },
  { key: "area2", label: "Area 2" },
  { key: "both", label: "Both" },
];

const defaultArea1: LightSettings = {
  hue: 200,
  saturation: 85,
  brightness: 80,
  mode: "monochrome",
  speed: 3,
  gradientColors: ["#3B82F6", "#E84393"],
};

const defaultArea2: LightSettings = {
  ...defaultArea1,
  hue: 10,
  gradientColors: ["#FF6A00", "#FFCC00", "#00C8FF"],
};

/** Slider positions for preset rotation. Index 0 is off; the rest are minutes. */
const ROTATE_STEPS: Array<number | null> = [null, 1, 3, 5, 10, 15, 30];

/** Enough variety to be worth watching, few enough to stay a deliberate choice. */
const MAX_CYCLE_PRESETS = 5;

/** What the cycle falls back to when it is switched on with nothing picked. */
const DEFAULT_CYCLE_MINUTES = 3;

const MAX_GRADIENT_COLORS = 6;

/** Colour wheel is square and must be a concrete size — see styles.wheelBox. */
/**
 * Deliberately narrower than the card. Touching the wheel has to disable scrolling, or a
 * vertical drag would pick a colour and scroll the page at once — so at full width the wheel
 * became a dead zone the page could not be scrolled through. The gutters either side belong
 * to the ScrollView and always scroll. Losing some radius costs little now that the outer
 * band of the wheel snaps to full saturation.
 */
const WHEEL_SIZE = Math.min(300, Math.round(Dimensions.get("window").width - 120));

/**
 * Candidate commands recovered by decompiling the vendor Android app
 * (com.mingmao.zyblack). Sent verbatim as ASCII.
 */
const vendorCommands: Array<{ label: string; text?: string; hex?: string }> = [
  // CAPTURED from the vendor iOS app on 2026-07-31 via PacketLogger HCI trace.
  // These are literal bytes observed controlling this exact hardware. Send to FFB1.
  // Format: 55 | LEN | CMD | payload | ~(sum) | AA   — both areas in one frame.
  { label: "★ RED both", hex: "550704ff0102ff0102f0aa" },
  { label: "★ GREEN both", hex: "55070403fe1203fe12ceaa" },
  { label: "★ BLUE both", hex: "5507040101fd0101fdf6aa" },
  { label: "★ A1 red / A2 blue", hex: "550704ff01020101fdf3aa" },
  { label: "★ A1 blue / A2 red", hex: "5507040101fdff0102f3aa" },
  { label: "★ WHITE both", hex: "550704fffffffffffffaaa" },
  { label: "★ query state", hex: "550100feaa" },
  { label: "★ switch 00", hex: "55020500f8aa" },
  { label: "★ switch 01", hex: "55020501f7aa" },
  // Superseded guesses, kept only so old notes still resolve.
  { label: "A5 RED (dead)", hex: "a5ff010005ff00000064000005ff01ff01010000" },
  // Bracket ASCII — from the other vendor app, kept for completeness.
  { label: "Handshake", text: "[0A01]" },
  { label: "RED ch1", text: "[06ff0000]" },
  { label: "RED ch2", text: "[10ff0000]" },
  { label: "RED ch3", text: "[09ff0000]" },
];

/** Modes the controller runs itself. Driving these from here would fight the chip. */
const CHIP_MODES = new Set<AmbientMode>(["breathe", "auto"]);

/**
 * Whether the phone has to compute this mode's frames.
 *
 * `breathe` and `auto` are handled by the controller, so they keep running with the app
 * closed. Everything else is computed here and stops when the app is backgrounded, unless
 * the audio keepalive is holding it up.
 */
function isPhoneDrivenMode(settings: LightSettings): boolean {
  return !CHIP_MODES.has(settings.mode) && isAnimatedMode(settings);
}

const defaultPalette = ["#3B82F6", "#E84393", "#FF6A00", "#00B894"];

/** The read-only half of the swatch grid. Saved colours are checked against it. */
const builtInColors = new Set(presetColors.map((color) => color.toUpperCase()));

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeLight(light: LightSettings): LightSettings {
  return {
    hue: clamp(light.hue, 0, 360),
    saturation: clamp(light.saturation, 0, 100),
    value: clamp(light.value ?? 100, 0, 100),
    brightness: clamp(light.brightness, 0, 100),
    mode: modeOptions.includes(light.mode) ? light.mode : "monochrome",
    speed: clamp(Math.round(light.speed), 1, 5) as LightSettings["speed"],
    gradientColors: Array.from(
      new Set((light.gradientColors ?? []).map((hex) => hex.trim().toUpperCase())),
    ).slice(0, MAX_GRADIENT_COLORS),
  };
}

function normalizeHex(hex: string): string {
  return hex.trim().toUpperCase();
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  return "Unknown BLE error";
}

/**
 * Accepts hex ("7E 00 05 03 FF 00 00 00 EF") or, when the text contains brackets,
 * the vendor's ASCII command form ("[06ff0000]") sent verbatim as characters.
 */
function parseHexBytes(input: string): number[] | null {
  const trimmed = input.trim();
  if (trimmed.includes("[") || trimmed.includes("]")) {
    const bytes: number[] = [];
    for (let index = 0; index < trimmed.length; index += 1) {
      bytes.push(trimmed.charCodeAt(index) & 0xff);
    }
    return bytes.length > 0 ? bytes : null;
  }

  const cleaned = input.replace(/0x/gi, "").replace(/[^0-9a-fA-F]/g, "");
  if (cleaned.length === 0 || cleaned.length % 2 !== 0) {
    return null;
  }

  const bytes: number[] = [];
  for (let index = 0; index < cleaned.length; index += 2) {
    bytes.push(parseInt(cleaned.slice(index, index + 2), 16));
  }
  return bytes;
}

function shortUuid(uuid: string): string {
  const normalized = uuid.toLowerCase().replace(/-/g, "");
  if (normalized.length === 32 && normalized.startsWith("0000")) {
    return uuid.slice(4, 8).toUpperCase();
  }
  return uuid.toUpperCase();
}

function describeGattEntry(entry: GattEntry): string {
  const flags = [
    entry.readable ? "R" : null,
    entry.writableWithResponse ? "W" : null,
    entry.writableWithoutResponse ? "Wnr" : null,
    entry.notifiable ? "N" : null,
  ]
    .filter(Boolean)
    .join("/");

  return `${shortUuid(entry.serviceUuid)} → ${shortUuid(entry.characteristicUuid)}  [${flags || "none"}]`;
}

export default function App() {
  const bleRef = useRef<BleAmbientController | null>(null);
  const getBle = useCallback((): BleAmbientController => {
    if (!bleRef.current) {
      bleRef.current = new BleAmbientController();
    }
    return bleRef.current;
  }, []);

  const [area1, setArea1] = useState<LightSettings>(defaultArea1);
  const [area2, setArea2] = useState<LightSettings>(defaultArea2);
  const [activeTarget, setActiveTarget] = useState<ControlTarget>("both");
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [lastDeviceId, setLastDeviceId] = useState<string | null>(null);
  const [autoDayNight, setAutoDayNight] = useState(false);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [showPlans, setShowPlans] = useState(false);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const [rotateMinutes, setRotateMinutes] = useState<number | null>(null);
  const [cycleThemeIds, setCycleThemeIds] = useState<string[]>([]);
  const [cycleAnchorAt, setCycleAnchorAt] = useState<number | null>(null);
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>([]);
  const [customName, setCustomName] = useState("");
  const [schedule, setSchedule] = useState<ScheduleSlot[]>(defaultSchedule);
  /** Bumped whenever CarPlay is seen active, to re-trigger the reconnect effect. */
  const [carPlayTick, setCarPlayTick] = useState(0);
  /** Guards the day/night preset so one connection cannot apply it twice. */
  const dayNightAppliedRef = useRef(false);
  /** A Siri command that arrived before the controller was connected. */
  const pendingSiriRef = useRef<SiriCommand | null>(null);
  const [savedPalette, setSavedPalette] = useState<string[]>(defaultPalette);
  const [lockedProfile, setLockedProfile] = useState<LockedProfile | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [device, setDevice] = useState<Device | null>(null);
  const [scanResults, setScanResults] = useState<Device[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [tab, setTab] = useState<TabKey>("presets");
  const [statusMessage, setStatusMessage] = useState("Ready. Scan for your controller.");

  const [gattEntries, setGattEntries] = useState<GattEntry[]>([]);
  const [notifyLog, setNotifyLog] = useState<string[]>([]);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  /**
   * Off in every build, debug included. It used to default to `__DEV__`, which meant a debug
   * install on the phone showed the sweeps, Command Lab and Diagnostics in More — four
   * developer cards above the things actually being tested. The build-stamp tap still
   * unlocks them when they are wanted.
   */
  const [devToolsVisible, setDevToolsVisible] = useState(false);
  const devTapsRef = useRef(0);
  const [showVoice, setShowVoice] = useState(false);
  const [hexInput, setHexInput] = useState("7E 00 05 03 FF 00 00 00 EF");
  const [hexTargetIndex, setHexTargetIndex] = useState(0);
  const [labCommandIndex, setLabCommandIndex] = useState(-1);
  /** True while a finger is on the colour wheel, so the ScrollView stops stealing the drag. */
  const [pickerActive, setPickerActive] = useState(false);
  /** Colour the wheel started the current drag from — see the picker's `color` prop. */
  const wheelSeedRef = useRef("#000000");
  /** True only between touch-down and touch-up on the wheel — see handleDragColor. */
  const draggingRef = useRef(false);
  const [labRunning, setLabRunning] = useState(false);
  const [workingCommands, setWorkingCommands] = useState<string[]>([]);
  const labCancelRef = useRef(false);

  const [sweepPlan, setSweepPlan] = useState<SweepStep[]>([]);
  const [sweepIndex, setSweepIndex] = useState(-1);
  const [zonePlan, setZonePlan] = useState<ZoneSweepStep[]>([]);
  const [zoneIndex, setZoneIndex] = useState(-1);
  const [sweepLog, setSweepLog] = useState<string[]>([]);

  const appendNotifyLog = useCallback((line: string) => {
    setNotifyLog((prev) => [line, ...prev].slice(0, 40));
  }, []);

  const appendSweepLog = useCallback((line: string) => {
    setSweepLog((prev) => [line, ...prev].slice(0, 30));
  }, []);

  // Load persisted state once.
  useEffect(() => {
    const load = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as Partial<AppStateSnapshot> & {
            zoneA?: LightSettings;
            zoneB?: LightSettings;
            light?: LightSettings;
          };

          // Older builds used zoneA/zoneB, then a single `light`.
          const stored1 = parsed.area1 ?? parsed.light ?? parsed.zoneA;
          const stored2 = parsed.area2 ?? parsed.zoneB;
          if (stored1) {
            setArea1(normalizeLight(stored1));
          }
          if (stored2) {
            setArea2(normalizeLight(stored2));
          }

          if (Array.isArray(parsed.savedPalette) && parsed.savedPalette.length > 0) {
            setSavedPalette(Array.from(new Set(parsed.savedPalette)).slice(0, 20));
          }

          if (parsed.lockedProfile) {
            setLockedProfile(parsed.lockedProfile);
            getBle().setLockedProfile(parsed.lockedProfile);
          }

          if (parsed.lastDeviceId) {
            setLastDeviceId(parsed.lastDeviceId);
          }

          if (parsed.activeThemeId && BUILT_IN_THEMES.some((t) => t.id === parsed.activeThemeId)) {
            setActiveThemeId(parsed.activeThemeId);
          }

          if (
            parsed.activeTarget === "area1" ||
            parsed.activeTarget === "area2" ||
            parsed.activeTarget === "both"
          ) {
            setActiveTarget(parsed.activeTarget);
          }

          if (parsed.rotateMinutes === null || typeof parsed.rotateMinutes === "number") {
            setRotateMinutes(parsed.rotateMinutes);
          }

          if (Array.isArray(parsed.customPresets)) {
            setCustomPresets(
              parsed.customPresets
                .filter((preset) => preset && typeof preset.id === "string")
                .map((preset) => ({
                  ...preset,
                  area1: normalizeLight(preset.area1),
                  area2: normalizeLight(preset.area2),
                })),
            );
          }

          if (typeof parsed.cycleAnchorAt === "number") {
            setCycleAnchorAt(parsed.cycleAnchorAt);
          }

          if (Array.isArray(parsed.cycleThemeIds)) {
            // Drop ids for presets that no longer exist, or the cycle would stall on a gap.
            setCycleThemeIds(
              parsed.cycleThemeIds
                .filter((id) => BUILT_IN_THEMES.some((theme) => theme.id === id))
                .slice(0, MAX_CYCLE_PRESETS),
            );
          }

          if (typeof parsed.autoDayNight === "boolean") {
            setAutoDayNight(parsed.autoDayNight);
          }

          // The three-slot schedule replaced a day/night pair, which replaced a pair of preset
          // ids. Both older shapes are read once so nobody's tuning is silently reset.
          if (Array.isArray(parsed.schedule) && parsed.schedule.length > 0) {
            setSchedule(
              parsed.schedule.map((slot) => ({
                ...slot,
                startHour: clamp(Math.round(slot.startHour), 0, 23),
                area1: normalizeLight(slot.area1),
                area2: normalizeLight(slot.area2),
              })),
            );
          } else {
            const day = parsed.dayProfile ?? (parsed.dayThemeId ? themeToProfile(parsed.dayThemeId) : null);
            const night =
              parsed.nightProfile ?? (parsed.nightThemeId ? themeToProfile(parsed.nightThemeId) : null);

            if (day || night) {
              setSchedule((current) =>
                current.map((slot) => {
                  const source = slot.id === "night" ? night : slot.id === "morning" ? day : null;
                  return source
                    ? { ...slot, area1: normalizeLight(source.area1), area2: normalizeLight(source.area2) }
                    : slot;
                }),
              );
            }
          }
        }
      } catch {
        setStatusMessage("Could not load saved state. Using defaults.");
      } finally {
        setHydrated(true);
      }
    };

    void load();
  }, [getBle]);

  // Persist, debounced so dragging the colour wheel does not hammer storage.
  useEffect(() => {
    if (!hydrated) {
      return;
    }

    const handle = setTimeout(() => {
      const payload: AppStateSnapshot = {
        area1,
        area2,
        savedPalette,
        lockedProfile,
        lastDeviceId,
        activeThemeId,
        activeTarget,
        autoDayNight,
        rotateMinutes,
        cycleThemeIds,
        cycleAnchorAt,
        customPresets,
        schedule,
      };
      void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }, 400);

    return () => clearTimeout(handle);
  }, [
    area1,
    area2,
    savedPalette,
    lockedProfile,
    lastDeviceId,
    activeThemeId,
    activeTarget,
    autoDayNight,
    rotateMinutes,
    cycleThemeIds,
    cycleAnchorAt,
    customPresets,
    schedule,
    hydrated,
  ]);

  useEffect(() => {
    return () => {
      bleRef.current?.destroy();
      bleRef.current = null;
    };
  }, []);

  /**
   * Work out whether this install is unlocked, before anything else is shown.
   *
   * Also listens for purchases that arrive without the app asking — a subscription renewing
   * while the app is open, or a purchase finishing after being interrupted — because every one
   * of them has to be handed back to the store or Google refunds it after three days.
   */
  useEffect(() => {
    let cancelled = false;

    void loadEntitlement().then((result) => {
      if (!cancelled) {
        setEntitlement(result);
      }
    });

    const stop = startPurchaseListeners((result) => {
      if (!cancelled) {
        setEntitlement(result);
      }
    });

    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const activeSettings = activeTarget === "area2" ? area2 : area1;

  /**
   * A free install keeps a working cabin — connect, power, colour, brightness and the four
   * presets in FREE_THEME_IDS. Everything that animates or runs on its own is paid.
   *
   * Locked controls stay visible and still respond: tapping one opens the plans rather than
   * doing nothing. A control that looks live and then ignores you reads as a bug.
   */
  const locked = !(entitlement?.unlocked ?? false);

  /** True when the tap was taken to the plans instead of being carried out. */
  const sentToPlans = (isFree: boolean): boolean => {
    if (!locked || isFree) {
      return false;
    }

    setShowPlans(true);
    return true;
  };

  const currentColor = useMemo(
    () => hsvToHex(activeSettings.hue, activeSettings.saturation, activeSettings.value ?? 100),
    [activeSettings.hue, activeSettings.saturation, activeSettings.value],
  );

  const area1Color = useMemo(
    () => hsvToHex(area1.hue, area1.saturation, area1.value ?? 100),
    [area1.hue, area1.saturation, area1.value],
  );
  const area2Color = useMemo(
    () => hsvToHex(area2.hue, area2.saturation, area2.value ?? 100),
    [area2.hue, area2.saturation, area2.value],
  );

  const canAddressAreas = Boolean(lockedProfile?.zoneVariantId);

  // Both halves share one grid keyed by colour, so a saved copy of a built-in would collide.
  const customPalette = useMemo(
    () => savedPalette.filter((color) => !builtInColors.has(normalizeHex(color))),
    [savedPalette],
  );

  /**
   * `withGradient` must be set only when the edit *is* to the gradient list.
   *
   * Targeting Both used to copy the whole settings object onto both areas, gradient stops
   * included — so changing a colour or brightness while on Both silently replaced each area's
   * saved gradient with the other's, and switching target then showed an empty list. Each area
   * now keeps its own stops unless they are what changed.
   */
  const applyToActive = useCallback(
    (next: LightSettings, withGradient = false) => {
      // Every manual edit funnels through here, so this is the one place a theme stops
      // being the thing on screen.
      setActiveThemeId(null);

      const keepStops = (prev: LightSettings): LightSettings =>
        withGradient ? next : { ...next, gradientColors: prev.gradientColors };

      if (activeTarget === "both") {
        setArea1(keepStops);
        setArea2(keepStops);
        return;
      }

      if (activeTarget === "area1") {
        setArea1(keepStops);
        return;
      }

      setArea2(keepStops);
    },
    [activeTarget],
  );

  const sendActive = useCallback(
    async (next: LightSettings) => {
      if (!device) {
        return;
      }

      try {
        setIsBusy(true);
        await getBle().sendArea(activeTarget, next);
      } catch (error) {
        setStatusMessage(`Send failed: ${getErrorMessage(error)}`);
      } finally {
        setIsBusy(false);
      }
    },
    [activeTarget, device, getBle],
  );

  const applyAndSend = (next: LightSettings) => {
    const normalized = normalizeLight(next);
    applyToActive(normalized);
    void sendActive(normalized);
  };

  /** Sets both areas at once and pushes them, used by presets and by the area swap. */
  const applyPair = (next1: LightSettings, next2: LightSettings, what: string) => {
    setArea1(next1);
    setArea2(next2);
    // Anything that writes both halves should leave both selected. Staying on a single area
    // dimmed the other one in the preview, so a preset looked like it had only half applied.
    setActiveTarget("both");

    if (!device) {
      setStatusMessage(`${what} set — connect to send it.`);
      return;
    }

    void (async () => {
      try {
        setIsBusy(true);
        // A frame carries both halves, so the protocol layer needs the new pair in hand
        // before either send — otherwise the first write ships the old other-half colour.
        getBle().seedAreaColors(next1, next2);

        if (canAddressAreas) {
          await getBle().sendArea("area1", next1);
          await getBle().sendArea("area2", next2);
        } else {
          // Broadcasting twice would just leave Area 2's colour on everything. The doors
          // are the larger surface, so they win the fallback.
          await getBle().sendArea("both", next1);
        }

        setStatusMessage(
          canAddressAreas
            ? `Applied ${what}.`
            : `Applied ${what} — both strips show the Area 1 colour until area addressing is found.`,
        );
      } catch (error) {
        setStatusMessage(`Send failed: ${getErrorMessage(error)}`);
      } finally {
        setIsBusy(false);
      }
    })();
  };

  const handleApplyTheme = (theme: Theme) => {
    if (sentToPlans(isThemeFree(theme.id))) {
      return;
    }

    // Whatever the cycle was fading towards, this supersedes it.
    if (fadeCancelRef.current) {
      fadeCancelRef.current.cancelled = true;
    }

    setActiveThemeId(theme.id);
    // A preset sets colour, brightness and mode — never the gradient stops. Those are a
    // separate thing the user built by hand, and overwriting them meant a round trip through
    // any preset silently emptied the list.
    applyPair(
      normalizeLight({ ...themeToSettings(theme, "area1"), gradientColors: area1.gradientColors }),
      normalizeLight({ ...themeToSettings(theme, "area2"), gradientColors: area2.gradientColors }),
      theme.name,
    );
  };

  /**
   * Breathe is whole-controller in practice. Selecting it for Area 2 alone did nothing in the
   * car, so the chip appears to run it globally regardless of what the per-area mode byte says.
   * Rather than leave a button that silently fails, breathe is applied to both areas — which
   * also stops a later write to the other area sending `static` and cancelling it.
   */
  const handleSelectMode = (mode: AmbientMode) => {
    if (sentToPlans(isModeFree(mode))) {
      return;
    }

    if (mode === "breathe") {
      applyPair(normalizeLight({ ...area1, mode }), normalizeLight({ ...area2, mode }), "breathe");
      return;
    }

    // An area only animates if it is in gradient mode *and* holds at least two stops, so
    // choosing gradient for Both while one area's list was short left that half sitting
    // static — it looked like gradient only worked on the doors. Targeting Both now gives
    // both areas the same stops, which is also the only way they cycle in step.
    if (mode === "gradient" && activeTarget === "both") {
      const gradientColors = activeSettings.gradientColors;
      applyPair(
        normalizeLight({ ...area1, mode, gradientColors }),
        normalizeLight({ ...area2, mode, gradientColors }),
        "gradient",
      );
      return;
    }

    applyAndSend({ ...activeSettings, mode });
  };

  /** Mirrors a preset across the cabin — vents get the doors' colour and vice versa. */
  const handleSwapAreas = () => {
    setActiveThemeId(null);
    applyPair(area2, area1, "Swapped areas");
  };

  const handleAddGradientColor = () => {
    const next = normalizeHex(currentColor);
    const existing = activeSettings.gradientColors;

    if (existing.includes(next)) {
      setStatusMessage("That colour is already in the gradient.");
      return;
    }

    if (existing.length >= MAX_GRADIENT_COLORS) {
      setStatusMessage(`A gradient holds up to ${MAX_GRADIENT_COLORS} colours.`);
      return;
    }

    applyToActive(normalizeLight({ ...activeSettings, gradientColors: [...existing, next] }), true);
    setStatusMessage(`Added ${next} to the gradient.`);
  };

  const handleRemoveGradientColor = (color: string) => {
    applyToActive(
      normalizeLight({
        ...activeSettings,
        gradientColors: activeSettings.gradientColors.filter((entry) => entry !== color),
      }),
      true,
    );
  };

  // The animation loop reads settings through a ref so that changing a colour mid-effect
  // does not tear down and restart the loop.
  const activeThemeIdRef = useRef(activeThemeId);
  activeThemeIdRef.current = activeThemeId;

  const settingsRef = useRef({ area1, area2 });
  settingsRef.current = { area1, area2 };

  /** Read from the AppState listener, which is registered once and would capture a stale value. */
  const deviceRef = useRef<Device | null>(null);
  deviceRef.current = device;

  // Mirror the live colours into the protocol layer on every change, so a single-area send
  // always fills the other half with the truth rather than a stale default.
  useEffect(() => {
    getBle().seedAreaColors(area1, area2);
  }, [area1, area2, getBle]);

  /**
   * Notice when the link drops instead of going on believing it is connected.
   *
   * Driving out of range, or the car being switched off, leaves the app showing Connected while
   * every write fails silently — and auto-reconnect never re-arms, because it is gated on there
   * being no device. Clearing the device here is what lets it try again.
   */
  useEffect(() => {
    const ble = getBle();
    ble.setDisconnectListener(() => {
      setDevice(null);
      setGattEntries([]);
      setStatusMessage("Controller disconnected — looking for it again...");
    });

    return () => ble.setDisconnectListener(null);
  }, [getBle]);

  /**
   * Applies a command handed over by an App Intent. Siri cold-launches the app, so this can
   * run before the controller is connected — in that case it is parked and replayed by the
   * reconnect effect below.
   */
  const runSiriCommand = useCallback(
    (command: SiriCommand) => {
      if (!device) {
        pendingSiriRef.current = command;
        setStatusMessage("Siri command queued — connecting...");
        return;
      }

      if (command.type === "preset") {
        const theme = BUILT_IN_THEMES.find((entry) => entry.id === command.value);
        if (theme) {
          handleApplyTheme(theme);
        }
        return;
      }

      if (command.type === "brightness") {
        const level = clamp(Number(command.value), 0, 100);
        const target = command.area;
        const next1 = normalizeLight({ ...area1, brightness: level });
        const next2 = normalizeLight({ ...area2, brightness: level });

        if (target === "both") {
          applyPair(next1, next2, `brightness ${level}%`);
          return;
        }

        const next = target === "area1" ? next1 : next2;
        if (target === "area1") {
          setArea1(next);
        } else {
          setArea2(next);
        }
        void getBle().sendArea(target, next);
        setStatusMessage(`Siri: brightness ${level}% on ${target}.`);
        return;
      }

      if (command.type === "mode") {
        const mode = command.value as LightSettings["mode"];
        // The intent is gated natively too, so this only catches a command parked before a
        // subscription lapsed.
        if (sentToPlans(isModeFree(mode))) {
          return;
        }

        const target = command.area;
        const next1 = normalizeLight({ ...area1, mode });
        const next2 = normalizeLight({ ...area2, mode });

        if (target === "both") {
          applyPair(next1, next2, mode);
          return;
        }

        const next = target === "area1" ? next1 : next2;
        if (target === "area1") {
          setArea1(next);
        } else {
          setArea2(next);
        }
        void getBle().sendArea(target, next);
        setStatusMessage(`Siri: ${mode} on ${target}.`);
        return;
      }

      if (command.type === "power") {
        void (async () => {
          try {
            await getBle().setPower(command.value === "on");
            setStatusMessage(`Lights ${command.value}.`);
          } catch (error) {
            setStatusMessage(`Power failed: ${getErrorMessage(error)}`);
          }
        })();
        return;
      }

      const hsv = hexToHsv(command.value);
      const next = normalizeLight({
        ...(command.area === "area2" ? area2 : area1),
        hue: hsv.h,
        saturation: hsv.s,
        value: hsv.v,
      });

      if (command.area === "both") {
        applyPair(next, next, normalizeHex(command.value));
        return;
      }

      setActiveTarget(command.area);
      if (command.area === "area1") {
        setArea1(next);
      } else {
        setArea2(next);
      }
      void getBle().sendArea(command.area, next);
      setStatusMessage(`Siri: ${normalizeHex(command.value)} on ${command.area}.`);
    },
    // `locked` is in here so a purchase made while the app is open reaches the Siri path too;
    // without it this closure would keep sending the buyer to the plans for the rest of the
    // session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [device, area1, area2, getBle, locked],
  );

  /**
   * Tell the native side what this install owns.
   *
   * Siri and CarPlay apply presets through AmbientBle without waking JS, so they cannot ask
   * the React tree. Published on every change, including the first resolve, because the free
   * lists only reach Swift this way — see src/billing/gate.ts.
   */
  useEffect(() => {
    if (!entitlement) {
      return;
    }

    publishEntitlement({
      unlocked: entitlement.unlocked,
      freeThemes: FREE_THEME_IDS,
      freeModes: FREE_MODES,
    });
  }, [entitlement]);

  // Keep the CarPlay screen's tiles in step with the presets defined here.
  useEffect(() => {
    publishPresets(
      BUILT_IN_THEMES.map((theme) => ({
        id: theme.id,
        name: theme.name,
        area1: theme.area1.hex,
        area2: theme.area2.hex,
        brightness1: theme.area1.brightness,
        brightness2: theme.area2.brightness,
      })),
    );
  }, []);

  // Drain whatever Siri left behind, on launch and every time the app comes forward.
  useEffect(() => {
    const drain = () => {
      void consumeSiriCommand().then((command) => {
        if (command) {
          runSiriCommand(command);
        }
      });
    };

    drain();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        drain();
      }
    });
    // CarPlay taps arrive while the app is backgrounded, where no foreground event ever comes.
    const carPlay = onCarPlayCommand(drain);

    return () => {
      subscription.remove();
      carPlay();
    };
  }, [runSiriCommand]);

  // Reconnect on our own to the controller last used. Without this a Siri command opens the
  // app to a disconnected screen and nothing happens.
  useEffect(() => {
    if (!hydrated || device || isConnecting || !lastDeviceId) {
      return;
    }

    let cancelled = false;
    let stop: ReturnType<typeof setTimeout> | undefined;
    const ble = getBle();

    void (async () => {
      try {
        // The BLE stack is not powered on the instant the app launches — CBCentralManager
        // starts in `unknown` and takes a moment. Scanning before then fails, and startScan
        // swallows the error, so auto-reconnect silently did nothing on a cold start and the
        // controller had to be tapped by hand.
        await ble.ensureReady();
      } catch {
        return;
      }

      if (cancelled) {
        return;
      }

      setStatusMessage("Looking for the controller...");

      // Try the identifier before the scan. Anything already holding the controller open — the
      // native writer after a CarPlay tap, or iOS having restored that connection in the
      // background — stops it advertising, and a scan then searches forever for a device that
      // is sitting right there. CoreBluetooth still knows it by identifier.
      const known = await ble.findKnownDevice(lastDeviceId);
      if (known) {
        cancelled = true;
        void handleConnect(known);
        return;
      }

      ble.startScan((scanned) => {
        if (cancelled || scanned.id !== lastDeviceId) {
          return;
        }

        cancelled = true;
        ble.stopScan();
        void handleConnect(scanned);
      });

      stop = setTimeout(() => {
        if (cancelled) {
          return;
        }

        cancelled = true;
        ble.stopScan();
        setStatusMessage("Controller not found — tap Scan to connect.");
      }, 20000);
    })();

    return () => {
      cancelled = true;
      if (stop) {
        clearTimeout(stop);
      }
      ble.stopScan();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, device, lastDeviceId, carPlayTick]);

  // Replay a command that arrived while disconnected.
  useEffect(() => {
    if (!device || !pendingSiriRef.current) {
      return;
    }

    const queued = pendingSiriRef.current;
    pendingSiriRef.current = null;
    runSiriCommand(queued);
  }, [device, runSiriCommand]);

  /**
   * Apply the slot in force once per connection.
   *
   * This used to be gated on CarPlay being detected, which read the audio route — but that
   * route only reports CarPlay reliably while our own audio session is active, which it
   * usually is not. The gate was meant to stop the cabin being overwritten at a desk; in
   * practice it stopped the feature working at all, so it is gone.
   */
  useEffect(() => {
    if (!device || !autoDayNight || dayNightAppliedRef.current) {
      return;
    }

    const slot = slotAt(schedule, new Date());
    if (!slot) {
      return;
    }

    dayNightAppliedRef.current = true;
    setActiveThemeId(null);
    applyPair(normalizeLight(slot.area1), normalizeLight(slot.area2), slot.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, autoDayNight, schedule]);

  // Arm it again for the next connection.
  useEffect(() => {
    if (!device) {
      dayNightAppliedRef.current = false;
    }
  }, [device]);

  // Plugging into the car is the strongest hint that a connection is wanted. Re-checked on
  // every foreground, which is also when a Shortcuts automation will have brought us forward.
  useEffect(() => {
    const check = () => {
      void isCarPlayActive().then((inCar) => {
        if (inCar) {
          setCarPlayTick((value) => value + 1);
        }
      });
    };

    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        check();
      }
    });

    return () => subscription.remove();
  }, []);

  /**
   * Hand the radio to the native writer whenever this app is not in front.
   *
   * A backgrounded app can be suspended at any moment, and a suspended app cannot answer a
   * CarPlay tap — that is the whole reason AmbientBle exists. Reclaiming on foreground keeps
   * the two from ever writing at once.
   */
  useEffect(() => {
    const claim = (active: boolean) => setNativeSuppressed(active && Boolean(deviceRef.current));

    claim(AppState.currentState === "active");
    const subscription = AppState.addEventListener("change", (state) => claim(state === "active"));

    return () => {
      subscription.remove();
      // Unmounting means no JS is driving anything.
      setNativeSuppressed(false);
    };
  }, []);

  /**
   * Keep the native writer's idea of the cabin in step with ours.
   *
   * Its memory starts at white/100%, and every frame carries both areas — so without this the
   * first CarPlay tap after a cold start would reset whichever area it did not touch.
   */
  useEffect(() => {
    seedNativeState(area1Color, area2Color, area1.brightness, area2.brightness);
  }, [area1Color, area2Color, area1.brightness, area2.brightness]);

  // Refreshed every render, so the interval below always runs the current closure.
  /**
   * The presets the cycle steps through, in the order they appear in the grid.
   *
   * An empty selection means all of them — that is what rotation did before it could be
   * narrowed, so a save from an older build keeps behaving the way its owner set it up.
   */
  const cycleThemes = useMemo(() => {
    if (cycleThemeIds.length === 0) {
      return BUILT_IN_THEMES;
    }

    return BUILT_IN_THEMES.filter((theme) => cycleThemeIds.includes(theme.id));
  }, [cycleThemeIds]);

  const cycleThemesRef = useRef(cycleThemes);
  cycleThemesRef.current = cycleThemes;

  /** Raised to abandon a crossfade in progress, so two of them never write at once. */
  const fadeCancelRef = useRef<{ cancelled: boolean } | null>(null);

  /**
   * Walk the strips from what they are showing now to the next preset, rather than cutting.
   *
   * Only the colour is faded. Brightness is a separate command on this protocol — sending it
   * every frame would double the write rate for something almost nothing changes, since every
   * preset but Cobalt shares 85/70 — so the final `handleApplyTheme` sets colour, brightness
   * and mode exactly at the end.
   *
   * A phone-driven mode is already writing a frame every 110-190ms from the animation loop.
   * Fading underneath that would put two writers on the same characteristic, so in that case
   * the preset is applied outright, exactly as it was before.
   */
  const fadeToTheme = (theme: Theme) => {
    const from1 = settingsRef.current.area1;
    const from2 = settingsRef.current.area2;

    // Without area addressing a frame for one area reaches both, so the two halves of the fade
    // would overwrite each other. Cut instead, which is what the cycle did before.
    if (isPhoneDrivenMode(from1) || isPhoneDrivenMode(from2) || !canAddressAreas) {
      handleApplyTheme(theme);
      return;
    }

    if (fadeCancelRef.current) {
      fadeCancelRef.current.cancelled = true;
    }

    const token = { cancelled: false };
    fadeCancelRef.current = token;

    const start1 = hsvToRgb(from1.hue, from1.saturation, from1.value ?? 100);
    const start2 = hsvToRgb(from2.hue, from2.saturation, from2.value ?? 100);
    const end1 = hexToRgb(theme.area1.hex);
    const end2 = hexToRgb(theme.area2.hex);

    const ble = getBle();
    const interval = frameIntervalMs(2);
    const startedAt = Date.now();

    void (async () => {
      while (!token.cancelled) {
        const t = (Date.now() - startedAt) / CROSSFADE_MS;
        if (t >= 1) {
          break;
        }

        try {
          await ble.sendAnimationFrame("area1", crossfadeRgb(start1, end1, t));
          await ble.sendAnimationFrame("area2", crossfadeRgb(start2, end2, t));
        } catch {
          // A dropped frame mid-fade is not worth abandoning the preset change for.
        }

        await new Promise<void>((resolve) => setTimeout(resolve, interval));
      }

      if (!token.cancelled) {
        // Land on the preset itself, so colour, brightness and mode are exact rather than
        // wherever the interpolation happened to stop.
        handleApplyTheme(theme);
      }
    })();
  };

  /** Move the cycle on by `steps` places and remember when it happened. */
  const advanceCycle = (steps: number) => {
    const themes = cycleThemesRef.current;
    if (themes.length === 0 || steps < 1) {
      return;
    }

    // Not in the list — because the cycle was just narrowed, or a preset was applied by hand —
    // so findIndex returns -1 and the next step lands on the first entry.
    const current = themes.findIndex((theme) => theme.id === activeThemeIdRef.current);
    fadeToTheme(themes[(current + steps) % themes.length]);
  };

  const rotateRef = useRef(() => {});
  rotateRef.current = () => {
    advanceCycle(1);
    setCycleAnchorAt(Date.now());
  };

  /**
   * Land on the preset the cycle would be showing, after time it could not tick through.
   *
   * iOS suspends a backgrounded app and stops its timers, so the cycle stands still in your
   * pocket — `bluetooth-central` grants event-driven wake-ups, not a clock, and the silent-audio
   * keepalive that used to hold the app awake was removed for App Store guideline 2.5.4. Rather
   * than resume from wherever it stopped, work out how many intervals went by and skip to the
   * right one, so opening the app or plugging into the car shows the cabin the cycle owes you.
   */
  const catchUpRef = useRef(() => {});
  catchUpRef.current = () => {
    if (!rotateMinutes || !cycleAnchorAt) {
      return;
    }

    const periodMs = rotateMinutes * 60_000;
    const missed = Math.floor((Date.now() - cycleAnchorAt) / periodMs);
    if (missed < 1) {
      return;
    }

    advanceCycle(missed);
    // Keep the phase rather than restarting it, so the next tick falls where it would have.
    setCycleAnchorAt(cycleAnchorAt + missed * periodMs);
  };

  // Catch up whenever the app is alive again: on foreground, and on connecting to the
  // controller, which is the moment a cabin full of stale colour is about to be visible.
  useEffect(() => {
    if (!device || !rotateMinutes) {
      return;
    }

    catchUpRef.current();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        catchUpRef.current();
      }
    });

    return () => subscription.remove();
  }, [device, rotateMinutes]);

  /**
   * Schedule and Preset Cycle both apply presets on their own, so running both means two
   * things fighting over the cabin. Turning either one on closes the other.
   */
  /**
   * Keep the cabin exactly as it stands.
   *
   * Both areas are stored in full rather than two hex values, so brightness and mode come back
   * with the colour — the pair only looks right in the car as a whole.
   */
  const handleSaveCustomPreset = () => {
    if (sentToPlans(false)) {
      return;
    }

    const name = customName.trim() || `Custom ${customPresets.length + 1}`;

    setCustomPresets((prev) => [
      { id: `custom-${Date.now()}`, name, area1: { ...area1 }, area2: { ...area2 } },
      ...prev,
    ]);
    setCustomName("");
    setStatusMessage(`Saved "${name}".`);
  };

  const handleApplyCustomPreset = (preset: CustomPreset) => {
    if (sentToPlans(false)) {
      return;
    }

    // Not a built-in, so nothing in the preset grid should look selected.
    setActiveThemeId(null);
    applyPair(normalizeLight(preset.area1), normalizeLight(preset.area2), preset.name);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((preset) => preset.id !== id));
  };

  const handleRestorePurchases = async () => {
    setRestoreNote("Checking with the store...");

    try {
      const result = await restorePurchases();
      setEntitlement(result);
      setRestoreNote(
        result.unlocked
          ? "Purchase restored."
          : "No purchase found on this account.",
      );
    } catch {
      setRestoreNote("Could not reach the store.");
    }
  };

  const handleToggleSchedule = () => {
    if (sentToPlans(false)) {
      return;
    }

    setAutoDayNight((prev) => {
      if (!prev) {
        setRotateMinutes(null);
        setCycleAnchorAt(null);
      }
      return !prev;
    });
  };

  const handleToggleCycle = () => {
    if (sentToPlans(false)) {
      return;
    }

    setRotateMinutes((prev) => {
      if (prev) {
        setCycleAnchorAt(null);
        return null;
      }

      setAutoDayNight(false);
      setCycleAnchorAt(Date.now());
      return DEFAULT_CYCLE_MINUTES;
    });
  };

  const handleToggleCyclePreset = (id: string) => {
    if (sentToPlans(false)) {
      return;
    }

    setCycleThemeIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((entry) => entry !== id);
      }

      if (prev.length >= MAX_CYCLE_PRESETS) {
        return prev;
      }

      return [...prev, id];
    });
  };

  /**
   * Step through the presets on a timer.
   *
   * Runs off the app's own clock, so it only ticks while the app is in front. A backgrounded
   * app is suspended within seconds and its timers stop: `bluetooth-central` grants
   * event-driven wake-ups, not a clock, and the silent-audio keepalive that used to hold the
   * app awake was removed for App Store guideline 2.5.4. `catchUpRef` is what covers the gap,
   * skipping to the preset the cycle owes you the moment the app is alive again.
   *
   * The tick goes through a ref because the interval is created once and would otherwise keep
   * calling the closure from the render that made it. That closure captured `canAddressAreas`,
   * which is false until the profile locks in — so rotation could spend its whole life
   * broadcasting Area 1's colour to both strips instead of addressing them separately.
   */
  useEffect(() => {
    if (!device || !rotateMinutes) {
      return;
    }

    const handle = setInterval(() => rotateRef.current(), rotateMinutes * 60_000);

    return () => clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, rotateMinutes]);

  // Restart the loop only when something structural changes, not on every colour tweak.
  const animationKey = [
    isPhoneDrivenMode(area1) ? `1:${area1.mode}:${area1.gradientColors.length}` : "",
    isPhoneDrivenMode(area2) ? `2:${area2.mode}:${area2.gradientColors.length}` : "",
    canAddressAreas ? "zoned" : "broadcast",
  ].join("|");

  useEffect(() => {
    if (!device || !lockedProfile) {
      return;
    }

    // Without area addressing every command hits both strips, so only one area can
    // drive the animation — otherwise the two would fight over the same output.
    const targets: ControlTarget[] = canAddressAreas
      ? ([
          isPhoneDrivenMode(settingsRef.current.area1) ? "area1" : null,
          isPhoneDrivenMode(settingsRef.current.area2) ? "area2" : null,
        ].filter(Boolean) as ControlTarget[])
      : isPhoneDrivenMode(settingsRef.current.area1)
        ? ["area1"]
        : isPhoneDrivenMode(settingsRef.current.area2)
          ? ["area2"]
          : [];

    if (targets.length === 0) {
      return;
    }

    let cancelled = false;
    const startedAt = Date.now();
    const ble = getBle();
    const interval = frameIntervalMs(targets.length);

    const loop = async () => {
      while (!cancelled) {
        const elapsed = Date.now() - startedAt;

        for (const target of targets) {
          if (cancelled) {
            break;
          }

          const settings = target === "area1" ? settingsRef.current.area1 : settingsRef.current.area2;
          if (!isPhoneDrivenMode(settings)) {
            continue;
          }

          try {
            await ble.sendAnimationFrame(
              canAddressAreas ? target : "both",
              computeEffectRgb(settings, elapsed),
            );
          } catch {
            // A dropped frame is not worth stopping the effect for.
          }
        }

        await new Promise<void>((resolve) => setTimeout(() => resolve(),interval));
      }
    };

    void loop();

    return () => {
      cancelled = true;
    };
  }, [device, lockedProfile, animationKey, canAddressAreas, getBle]);

  const handleStartScan = async () => {
    const ble = getBle();

    try {
      const granted = await ble.requestPermissions();
      if (!granted) {
        setStatusMessage("Bluetooth permissions were denied.");
        return;
      }

      await ble.ensureReady();
      setStatusMessage("Scanning...");
      setScanResults([]);
      setIsScanning(true);

      const seen = new Set<string>();
      ble.startScan((scanned) => {
        if (seen.has(scanned.id)) {
          return;
        }
        seen.add(scanned.id);
        setScanResults((prev) => [...prev, scanned]);
      });

      setTimeout(() => {
        ble.stopScan();
        setIsScanning(false);
      }, 20000);
    } catch (error) {
      setIsScanning(false);
      setStatusMessage(getErrorMessage(error));
    }
  };

  const handleStopScan = () => {
    getBle().stopScan();
    setIsScanning(false);
    setStatusMessage("Scan stopped.");
  };

  const handleConnect = async (targetDevice: Device) => {
    if (isConnecting) {
      return;
    }

    const ble = getBle();

    try {
      setIsConnecting(true);
      ble.stopScan();
      setIsScanning(false);
      setStatusMessage(`Connecting to ${targetDevice.name ?? targetDevice.id}...`);

      const connected = await ble.connect(targetDevice.id);
      setDevice(connected);
      setLastDeviceId(targetDevice.id);

      const table = ble.getGattTable();
      setGattEntries(table);

      // The controller locks the captured FFB0/FFB1 profile by itself during discovery.
      // Mirror that into UI state, otherwise `canAddressAreas` stays false and the effect
      // loop never starts — which is why gradient/breathe/strobe silently did nothing
      // unless a Protocol Sweep had been run first.
      const auto = ble.getLockedProfile();
      if (auto) {
        setLockedProfile(auto);
      }

      // Frames carry both areas; tell the protocol layer what each one is already showing
      // so editing one does not blank the other.
      ble.seedAreaColors(settingsRef.current.area1, settingsRef.current.area2);

      // JS now owns the radio: two CoreBluetooth centrals writing at once would interleave
      // frames, and every Lenze frame carries both areas, so the half not being edited would
      // visibly reset. Native stands down until we disconnect or go to the background.
      setNativeSuppressed(true);
      publishDeviceId(targetDevice.id);

      const plan = ble.buildSweepPlan();
      setSweepPlan(plan);
      setSweepIndex(-1);
      setZonePlan(ble.buildZoneSweepPlan());
      setZoneIndex(-1);
      setSweepLog([]);

      const subscribed = await ble.startNotifications((event) => {
        appendNotifyLog(
          `${shortUuid(event.characteristicUuid)}: ${event.hex}${event.text ? `  "${event.text}"` : ""}`,
        );
      });

      setStatusMessage(
        `Connected. ${table.length} characteristics, ${subscribed} notify subscriptions, ${plan.length} sweep steps.`,
      );
    } catch (error) {
      setStatusMessage(`Connect failed: ${getErrorMessage(error)}`);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await getBle().disconnect();
    } catch (error) {
      setStatusMessage(`Disconnect failed: ${getErrorMessage(error)}`);
    } finally {
      setDevice(null);
      setGattEntries([]);
      setSweepPlan([]);
      setSweepIndex(-1);
      setZonePlan([]);
      setZoneIndex(-1);
      setNotifyLog([]);
      // Hand the radio back so a CarPlay tap still reaches the lights.
      setNativeSuppressed(false);
      setStatusMessage("Disconnected.");
    }
  };

  const runSweepStep = async (index: number) => {
    const step = sweepPlan[index];
    if (!step || !device) {
      return;
    }

    try {
      setIsBusy(true);
      setSweepIndex(index);
      setStatusMessage(`Testing step ${index + 1} of ${sweepPlan.length}. Watch the lights.`);
      await getBle().runSweepStep(step, appendSweepLog);
      setStatusMessage(`Step ${index + 1} sent. Did the lights flash RED, GREEN, then BLUE?`);
    } catch (error) {
      appendSweepLog(`  error: ${getErrorMessage(error)}`);
      setStatusMessage(`Step ${index + 1} failed: ${getErrorMessage(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const [autoRunning, setAutoRunning] = useState(false);
  const autoCancelRef = useRef(false);

  const startAutoSweep = () => {
    if (!device || sweepPlan.length === 0) {
      return;
    }

    autoCancelRef.current = false;
    setAutoRunning(true);

    void (async () => {
      let index = sweepIndex + 1;

      while (!autoCancelRef.current && index < sweepPlan.length) {
        await runSweepStep(index);
        if (autoCancelRef.current) {
          break;
        }
        await new Promise<void>((resolve) => setTimeout(() => resolve(),900));
        index += 1;
      }

      setAutoRunning(false);

      if (!autoCancelRef.current) {
        setStatusMessage(
          `Swept all ${sweepPlan.length} steps with no lock-in. Capture the vendor app traffic next.`,
        );
      }
    })();
  };

  const stopAutoSweep = () => {
    autoCancelRef.current = true;
    setAutoRunning(false);
    setStatusMessage("Stopped. Pick the step that made the lights react.");
  };

  const handleLockStep = (index: number) => {
    const step = sweepPlan[index];
    if (!step) {
      return;
    }

    const profile: LockedProfile = {
      serviceUuid: step.target.serviceUuid,
      characteristicUuid: step.target.characteristicUuid,
      familyId: step.familyId,
      familyLabel: step.familyLabel,
      zoneVariantId: null,
      zoneVariantLabel: null,
    };

    setLockedProfile(profile);
    const ble = getBle();
    ble.setLockedProfile(profile);
    setZonePlan(ble.buildZoneSweepPlan());
    setZoneIndex(-1);
    setSweepIndex(index);
    setStatusMessage(`Locked in ${step.familyLabel}. Now run the Area Sweep below.`);
  };

  const runZoneStep = async (index: number) => {
    const step = zonePlan[index];
    if (!step || !device) {
      return;
    }

    try {
      setIsBusy(true);
      setZoneIndex(index);
      setStatusMessage(`Area test ${index + 1} of ${zonePlan.length}.`);
      await getBle().runZoneSweepStep(step, appendSweepLog);
      setStatusMessage("Is Area 1 RED and Area 2 BLUE? If both are the same, try the next one.");
    } catch (error) {
      appendSweepLog(`  error: ${getErrorMessage(error)}`);
      setStatusMessage(`Area test failed: ${getErrorMessage(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleLockZoneVariant = () => {
    const step = zonePlan[zoneIndex];
    if (!step || !lockedProfile) {
      return;
    }

    const profile: LockedProfile = {
      ...lockedProfile,
      zoneVariantId: step.variantId,
      zoneVariantLabel: step.variantLabel,
    };

    setLockedProfile(profile);
    getBle().setLockedProfile(profile);
    setStatusMessage(`Area addressing locked: ${step.variantLabel}.`);
  };

  const handleClearLock = () => {
    setLockedProfile(null);
    getBle().setLockedProfile(null);
    setZonePlan([]);
    setZoneIndex(-1);
    setStatusMessage("Cleared saved protocol.");
  };

  const writableEntries = useMemo(
    () => gattEntries.filter((entry) => entry.writableWithResponse || entry.writableWithoutResponse),
    [gattEntries],
  );

  const handleSendHex = async () => {
    const bytes = parseHexBytes(hexInput);
    if (!bytes) {
      setStatusMessage("Enter hex bytes, or a bracketed command like [06ff0000].");
      return;
    }

    const entry = writableEntries[hexTargetIndex];
    if (!entry || !device) {
      setStatusMessage("Connect and pick a writable characteristic first.");
      return;
    }

    try {
      setIsBusy(true);
      await getBle().writeRawBytes(
        { serviceUuid: entry.serviceUuid, characteristicUuid: entry.characteristicUuid },
        bytes,
      );
      appendSweepLog(
        `  manual -> ${shortUuid(entry.characteristicUuid)}: ${bytes
          .map((byte) => byte.toString(16).padStart(2, "0").toUpperCase())
          .join(" ")}`,
      );
      setStatusMessage(`Sent ${bytes.length} bytes to ${shortUuid(entry.characteristicUuid)}.`);
    } catch (error) {
      setStatusMessage(`Manual send failed: ${getErrorMessage(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const sendCommandText = useCallback(
    async (payload: { text?: string; hex?: string }, label: string) => {
      const entry = writableEntries[hexTargetIndex];
      if (!entry || !device) {
        setStatusMessage("Connect and pick a characteristic first.");
        return;
      }

      const bytes = payload.hex
        ? parseHexBytes(payload.hex)
        : payload.text
          ? Array.from(payload.text, (char) => char.charCodeAt(0) & 0xff)
          : null;

      if (!bytes || bytes.length === 0) {
        setStatusMessage(`${label}: could not build payload.`);
        return;
      }

      try {
        await getBle().writeRawBytes(
          { serviceUuid: entry.serviceUuid, characteristicUuid: entry.characteristicUuid },
          bytes,
        );
        const shown = payload.text ?? payload.hex ?? "";
        appendSweepLog(`  ${label}: ${shown} -> ${shortUuid(entry.characteristicUuid)}`);
        setStatusMessage(`Sent ${label}`);
      } catch (error) {
        setStatusMessage(`${label} failed: ${getErrorMessage(error)}`);
      }
    },
    [appendSweepLog, device, getBle, hexTargetIndex, writableEntries],
  );

  const runLabCommand = async (index: number) => {
    const command = vendorCommands[index];
    if (!command) {
      return;
    }

    setLabCommandIndex(index);
    await sendCommandText({ text: command.text, hex: command.hex }, command.label);
  };

  const startLabRun = () => {
    if (!device) {
      return;
    }

    labCancelRef.current = false;
    setLabRunning(true);

    void (async () => {
      // Always lead with the handshake and power-on the vendor app sends.
      await sendCommandText({ hex: "a5ff010005000000ff64000005ff01ff01010000" }, "A5 power on");
      await new Promise<void>((resolve) => setTimeout(() => resolve(),400));
      await sendCommandText({ hex: "a5ff010005ff0000000064000005ff01ff01010000" }, "A5 red");
      await new Promise<void>((resolve) => setTimeout(() => resolve(),400));

      let index = 2;
      while (!labCancelRef.current && index < vendorCommands.length) {
        await runLabCommand(index);
        if (labCancelRef.current) {
          break;
        }
        await new Promise<void>((resolve) => setTimeout(() => resolve(),1500));
        index += 1;
      }

      setLabRunning(false);
      if (!labCancelRef.current) {
        setStatusMessage("Ran every command. If nothing reacted, try the other characteristic.");
      }
    })();
  };

  const stopLabRun = () => {
    labCancelRef.current = true;
    setLabRunning(false);
    setStatusMessage("Stopped. Mark the command that worked.");
  };

  const markWorking = (index: number) => {
    const command = vendorCommands[index];
    const entry = writableEntries[hexTargetIndex];
    if (!command || !entry) {
      return;
    }

    const note = `${command.label}  ${command.text}  -> ${shortUuid(entry.characteristicUuid)}`;
    setWorkingCommands((prev) => (prev.includes(note) ? prev : [note, ...prev]));
    setStatusMessage(`Noted: ${note}`);
  };

  const handleSelectColor = (hex: string) => {
    const hsv = hexToHsv(hex);
    // Carry v through as well. Dropping it made every picked colour render at full value,
    // so dark shades came back washed out.
    applyAndSend({ ...activeSettings, hue: hsv.h, saturation: hsv.s, value: hsv.v });
  };

  /**
   * Wheel picks run through the vibrance curve; swatches go through handleSelectColor and
   * stay exact. `send` is false for drag frames — the interior preview tracks the finger,
   * but the write waits for release, since the BLE queue cannot take a frame per touch.
   */
  const handleWheelColor = (hex: string, send: boolean) => {
    const hsv = hexToHsv(hex);
    const next = {
      ...activeSettings,
      hue: hsv.h,
      saturation: vibrantSaturation(hsv.s),
      value: hsv.v,
    };

    if (send) {
      applyAndSend(next);
      return;
    }

    applyToActive(normalizeLight(next));
  };

  /**
   * Guarded on a real touch: the picker also fires its callbacks from `animate()` whenever
   * its `color` prop changes, so an unguarded version would answer its own echo and the two
   * could ping-pong on hex/HSV rounding.
   */
  const handleDragColor = (hex: string) => {
    if (!draggingRef.current) {
      return;
    }

    handleWheelColor(hex, false);
  };

  const handleSavePaletteColor = () => {
    const next = normalizeHex(currentColor);

    if (builtInColors.has(next)) {
      setStatusMessage(`${next} is already a built-in colour.`);
      return;
    }

    setSavedPalette((prev) => (prev.includes(next) ? prev : [next, ...prev].slice(0, 20)));
    setStatusMessage(`Saved ${next}.`);
  };

  const currentStep = sweepIndex >= 0 ? sweepPlan[sweepIndex] : null;
  const currentZoneStep = zoneIndex >= 0 ? zonePlan[zoneIndex] : null;

  const updateSlot = (id: string, patch: Partial<ScheduleSlot>) => {
    if (sentToPlans(false)) {
      return;
    }

    setSchedule((current) => current.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot)));
  };

  const renderSlot = (slot: ScheduleSlot) => {
    const active = slotAt(schedule, new Date())?.id === slot.id;

    return (
      <View key={slot.id} style={styles.stepCard}>
        <View style={styles.slotHeader}>
          <Text style={styles.stepCounter}>
            {slot.name}
            {active ? "  · now" : ""}
          </Text>
          <View style={styles.slotClock}>
            <Pressable
              style={styles.slotStep}
              onPress={() => updateSlot(slot.id, { startHour: (slot.startHour + 23) % 24 })}
            >
              <Text style={styles.slotStepText}>−</Text>
            </Pressable>
            <Text style={styles.slotTime}>{String(slot.startHour).padStart(2, "0")}:00</Text>
            <Pressable
              style={styles.slotStep}
              onPress={() => updateSlot(slot.id, { startHour: (slot.startHour + 1) % 24 })}
            >
              <Text style={styles.slotStepText}>+</Text>
            </Pressable>
          </View>
        </View>

        {(["area1", "area2"] as const).map((key) => {
          const settings = slot[key];
          const hex = hsvToHex(settings.hue, settings.saturation, settings.value ?? 100);

          return (
            <View key={key} style={styles.areaCard}>
              <View style={[styles.areaSwatch, { backgroundColor: hex }]} />
              <View style={styles.areaTextWrap}>
                <Text style={styles.areaLabel}>
                  {key === "area1" ? "Area 1 · doors" : "Area 2 · vents"}
                </Text>
                <Text style={styles.areaValue}>
                  {normalizeHex(hex)} · {Math.round(settings.brightness)}% · {settings.mode}
                </Text>
              </View>
            </View>
          );
        })}

        <View style={styles.row}>
          <Pressable
            style={styles.actionButton}
            onPress={() => {
              updateSlot(slot.id, { area1, area2 });
              setStatusMessage(`${slot.name} saved from the current cabin.`);
            }}
          >
            <Text style={styles.actionText}>Save Current</Text>
          </Pressable>
          <Pressable
            style={styles.actionButtonSecondary}
            onPress={() => {
              setActiveThemeId(null);
              applyPair(normalizeLight(slot.area1), normalizeLight(slot.area2), slot.name);
            }}
          >
            <Text style={styles.actionText}>Apply Now</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const handleBuildStampTap = () => {
    if (devToolsVisible) {
      return;
    }
    devTapsRef.current += 1;
    if (devTapsRef.current >= DEV_TOOLS_TAPS) {
      devTapsRef.current = 0;
      setDevToolsVisible(true);
      setStatusMessage("Developer tools unlocked.");
    }
  };

  /**
   * The wheel, rendered in both Light Control and Custom Presets. One definition because it
   * carries three pieces of drag state; two copies of that would drift.
   *
   * Both instances share `pickerActive`, which is correct — only one can be under a finger.
   */
  /**
   * The upgrade line a fully-paid card carries, rendered as its own sibling above the card so
   * the card itself can be dimmed without dimming this too.
   */
  const renderLockNotice = (what: string) => (
    <Pressable style={styles.lockNotice} onPress={() => setShowPlans(true)}>
      <Text style={styles.lockNoticeText}>{what}</Text>
      <Text style={styles.lockNoticeAction}>See plans ›</Text>
    </Pressable>
  );

  const renderColorWheel = () => (
    <>
      <View
        style={styles.wheelBox}
        onStartShouldSetResponderCapture={(event) => {
          // The wheel is a circle in a square box, so roughly a fifth of the box is
          // dead corner. Claiming those too would stop the page scrolling for no
          // reason — only a touch that lands on the wheel itself locks the scroll.
          const radius = WHEEL_SIZE / 2;
          const dx = event.nativeEvent.locationX - radius;
          const dy = event.nativeEvent.locationY - radius;

          if (dx * dx + dy * dy > radius * radius) {
            return false;
          }

          wheelSeedRef.current = currentColor;
          draggingRef.current = true;
          setPickerActive(true);
          return false;
        }}
        onTouchEnd={() => {
          draggingRef.current = false;
          setPickerActive(false);
        }}
        onTouchCancel={() => {
          draggingRef.current = false;
          setPickerActive(false);
        }}
      >
        <ColorPicker
          style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
          // Frozen mid-drag. The picker animates its thumb back to this prop whenever
          // it changes, so feeding the live drag colour in here would have it fighting
          // the finger. It resumes tracking state the moment the touch ends.
          color={pickerActive ? wheelSeedRef.current : currentColor}
          onColorChange={handleDragColor}
          onColorChangeComplete={(finalColor: string) => {
            if (!draggingRef.current) {
              return;
            }

            draggingRef.current = false;
            setPickerActive(false);
            handleWheelColor(finalColor, true);
          }}
          thumbSize={34}
          sliderHidden
          swatches={false}
          noSnap
          gapSize={0}
          useNativeDriver={false}
        />
      </View>
      <Text style={styles.wheelValue}>{normalizeHex(currentColor)}</Text>
    </>
  );

  const renderSwatch = (color: string, deletable = false) => {
    const isSelected = normalizeHex(color) === normalizeHex(currentColor);

    return (
      <Pressable
        key={color}
        style={[styles.swatch, { backgroundColor: color }, isSelected ? styles.swatchActive : null]}
        onPress={() => handleSelectColor(color)}
        onLongPress={() => {
          if (deletable) {
            setSavedPalette((prev) => prev.filter((saved) => saved !== color));
          }
        }}
        delayLongPress={400}
      />
    );
  };

  if (entitlement === null) {
    // Deliberately blank rather than a spinner: the check is a storage read plus one store
    // call, and a flash of "loading" on every cold start reads worse than a dark screen.
    return <SafeAreaView style={styles.safeArea} />;
  }

  // The app used to stop here whenever it was locked. It no longer does: a free install gets
  // a working cabin, and the paywall is somewhere the locked controls send you. Always
  // dismissable now, because there is always something behind it.
  if (showPlans) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" />
        <Paywall
          onUnlocked={(next) => {
            setEntitlement(next);
            setShowPlans(false);
          }}
          onClose={() => setShowPlans(false)}
        />
      </SafeAreaView>
    );
  }

  return (
    <>
      {/* Two safe areas so the home-indicator strip can take the bar's colour while the
          status-bar strip keeps the page's. One SafeAreaView can only paint both the same. */}
      <SafeAreaView style={styles.safeAreaTop} />
      <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        scrollEnabled={!pickerActive}
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>{device ? "Connected" : "Not Connected"}</Text>
          <Text style={styles.heroSubtitle}>{device?.name ?? device?.id ?? "No controller"}</Text>
          <Pressable onPress={handleBuildStampTap}>
            <Text style={styles.buildStamp}>Build: {BUILD_LABEL}</Text>
          </Pressable>

          {/* Auto-reconnect does not always take, so Scan is on every tab, and only while there
              is nothing connected. A scan does not connect by itself — a controller has to be
              picked from the list — so this also switches to the tab that shows the list. */}
          {device ? null : (
            <Pressable
              style={[styles.heroScan, isScanning || isConnecting ? styles.bigButtonDisabled : null]}
              disabled={isScanning || isConnecting}
              onPress={() => {
                setTab("more");
                void handleStartScan();
              }}
            >
              <Text style={styles.actionText}>
                {isScanning ? "Scanning..." : isConnecting ? "Connecting..." : "Scan"}
              </Text>
            </Pressable>
          )}
          {/* No "run the sweep below" fallback when there is no locked profile: the sweep is
              hidden in a release build, so it pointed at a section that is not on screen. */}
          {lockedProfile ? (
            <>
              <Text style={styles.heroLocked}>
                Protocol: {lockedProfile.familyLabel} → {shortUuid(lockedProfile.characteristicUuid)}
              </Text>
              <Text style={canAddressAreas ? styles.heroLocked : styles.heroWarn}>
                {canAddressAreas
                  ? `Areas: ${lockedProfile.zoneVariantLabel}`
                  : "Areas: not identified — both strips change together"}
              </Text>
            </>
          ) : null}
        </View>

        {tab === "more" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Connect</Text>
          <View style={styles.row}>
            <Pressable style={styles.actionButton} onPress={() => void handleStartScan()}>
              <Text style={styles.actionText}>Scan</Text>
            </Pressable>
            <Pressable style={styles.actionButtonSecondary} onPress={handleStopScan}>
              <Text style={styles.actionText}>Stop</Text>
            </Pressable>
            <Pressable style={styles.actionButtonSecondary} onPress={() => void handleDisconnect()}>
              <Text style={styles.actionText}>Disconnect</Text>
            </Pressable>
          </View>

          {isScanning || isConnecting ? <ActivityIndicator color="#66f2cf" /> : null}

          <View style={styles.scanList}>
            {scanResults.map((scanned) => (
              <Pressable
                key={scanned.id}
                style={styles.deviceRow}
                disabled={isConnecting}
                onPress={() => void handleConnect(scanned)}
              >
                <Text style={styles.deviceTitle}>{scanned.name ?? "Unnamed Device"}</Text>
                <Text style={styles.deviceMeta}>{scanned.id}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        ) : null}

        {devToolsVisible && tab === "more" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Protocol Sweep</Text>
          <Text style={styles.helperText}>
            Each step sends one protocol to one characteristic, flashing RED → GREEN → BLUE.
            When your lights follow that sequence, press “This One Worked”.
          </Text>

          {sweepPlan.length === 0 ? (
            <Text style={styles.helperText}>Connect a device to build the sweep plan.</Text>
          ) : (
            <>
              <View style={styles.stepCard}>
                <Text style={styles.stepCounter}>
                  {currentStep ? `Step ${sweepIndex + 1} of ${sweepPlan.length}` : `${sweepPlan.length} steps ready`}
                </Text>
                <Text style={styles.stepFamily}>{currentStep?.familyLabel ?? "Press Test Next to start"}</Text>
                {currentStep ? (
                  <Text style={styles.stepTarget}>
                    {shortUuid(currentStep.target.serviceUuid)} → {shortUuid(currentStep.target.characteristicUuid)}
                  </Text>
                ) : null}
              </View>

              {autoRunning ? (
                <Pressable style={styles.stopButton} onPress={stopAutoSweep}>
                  <Text style={styles.bigButtonText}>■ STOP — I SAW SOMETHING</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={[styles.bigButton, isBusy || !device ? styles.bigButtonDisabled : null]}
                  disabled={isBusy || !device}
                  onPress={startAutoSweep}
                >
                  <Text style={styles.bigButtonText}>
                    {sweepIndex < 0 ? "▶ Start Auto Sweep" : "▶ Resume Auto Sweep"}
                  </Text>
                </Pressable>
              )}

              {!autoRunning ? (
                <View style={styles.row}>
                  <Pressable
                    style={styles.actionButtonSecondary}
                    disabled={isBusy || !device}
                    onPress={() => void runSweepStep(Math.min(sweepIndex + 1, sweepPlan.length - 1))}
                  >
                    <Text style={styles.actionText}>Step Once</Text>
                  </Pressable>
                  <Pressable
                    style={styles.actionButtonSecondary}
                    disabled={isBusy || sweepIndex < 0}
                    onPress={() => void runSweepStep(sweepIndex)}
                  >
                    <Text style={styles.actionText}>Repeat</Text>
                  </Pressable>
                  <Pressable
                    style={styles.actionButtonSecondary}
                    disabled={isBusy || sweepIndex < 0}
                    onPress={() => {
                      setSweepIndex(-1);
                      setStatusMessage("Sweep reset to the start.");
                    }}
                  >
                    <Text style={styles.actionText}>Restart</Text>
                  </Pressable>
                </View>
              ) : null}

              {!autoRunning && sweepIndex >= 0 ? (
                <View style={styles.pickerBlock}>
                  <Text style={styles.helperText}>
                    Which step made the lights react? The one you noticed may be a step or two back.
                  </Text>
                  {[0, 1, 2].map((back) => {
                    const index = sweepIndex - back;
                    const step = sweepPlan[index];
                    if (!step) {
                      return null;
                    }

                    return (
                      <Pressable
                        key={index}
                        style={back === 0 ? styles.successButton : styles.pickerButton}
                        onPress={() => handleLockStep(index)}
                      >
                        <Text style={styles.pickerText}>
                          Step {index + 1}: {step.familyLabel} → {shortUuid(step.target.characteristicUuid)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {lockedProfile ? (
                <Pressable style={styles.actionButtonSecondary} onPress={handleClearLock}>
                  <Text style={styles.actionText}>Clear Saved Protocol</Text>
                </Pressable>
              ) : null}
            </>
          )}

          <Text style={styles.statusText}>{statusMessage}</Text>
        </View>
        ) : null}

        {devToolsVisible && lockedProfile && tab === "more" ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Area Sweep</Text>
            <Text style={styles.helperText}>
              Finds how your controller addresses each strip separately. Each step drives
              Area 1 RED and Area 2 BLUE. When the two areas show different colours,
              press “This One Worked”.
            </Text>

            {zonePlan.length === 0 ? (
              <Text style={styles.helperText}>
                This protocol has no known area-addressing variants. Both strips will change together.
              </Text>
            ) : (
              <>
                <View style={styles.stepCard}>
                  <Text style={styles.stepCounter}>
                    {currentZoneStep
                      ? `Area test ${zoneIndex + 1} of ${zonePlan.length}`
                      : `${zonePlan.length} encodings to try`}
                  </Text>
                  <Text style={styles.stepFamily}>
                    {currentZoneStep?.variantLabel ?? "Press Test Next to start"}
                  </Text>
                  <Text style={styles.stepTarget}>Area 1 → RED, Area 2 → BLUE</Text>
                </View>

                <Pressable
                  style={[styles.bigButton, isBusy ? styles.bigButtonDisabled : null]}
                  disabled={isBusy || !device}
                  onPress={() => void runZoneStep(Math.min(zoneIndex + 1, zonePlan.length - 1))}
                >
                  <Text style={styles.bigButtonText}>{isBusy ? "Sending..." : "Test Next Area Encoding"}</Text>
                </Pressable>

                <View style={styles.row}>
                  <Pressable
                    style={styles.actionButtonSecondary}
                    disabled={isBusy || zoneIndex < 0}
                    onPress={() => void runZoneStep(zoneIndex)}
                  >
                    <Text style={styles.actionText}>Repeat</Text>
                  </Pressable>
                  <Pressable
                    style={styles.actionButtonSecondary}
                    disabled={isBusy || zoneIndex <= 0}
                    onPress={() => void runZoneStep(zoneIndex - 1)}
                  >
                    <Text style={styles.actionText}>Back</Text>
                  </Pressable>
                </View>

                <Pressable
                  style={[styles.successButton, zoneIndex < 0 ? styles.bigButtonDisabled : null]}
                  disabled={zoneIndex < 0}
                  onPress={handleLockZoneVariant}
                >
                  <Text style={styles.bigButtonText}>✓ This One Worked</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : null}

        {devToolsVisible && tab === "more" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Command Lab</Text>
          <Text style={styles.helperText}>
            Commands taken from the vendor app. Pick a characteristic, then run them and
            watch the strips. Tap “That Worked” on anything that gets a reaction.
          </Text>

          <View style={styles.row}>
            {writableEntries.map((entry, index) => (
              <Pressable
                key={`lab-${entry.serviceUuid}-${entry.characteristicUuid}`}
                style={[styles.zoneButton, hexTargetIndex === index ? styles.zoneActive : null]}
                onPress={() => setHexTargetIndex(index)}
              >
                <Text
                  style={[
                    styles.zoneButtonText,
                    hexTargetIndex === index ? styles.zoneButtonTextActive : null,
                  ]}
                >
                  {shortUuid(entry.characteristicUuid)}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.stepCard}>
            <Text style={styles.stepCounter}>
              {labCommandIndex >= 0
                ? `Command ${labCommandIndex + 1} of ${vendorCommands.length}`
                : `${vendorCommands.length} commands ready`}
            </Text>
            <Text style={styles.stepFamily}>
              {labCommandIndex >= 0 ? vendorCommands[labCommandIndex].label : "Press Run All to start"}
            </Text>
            <Text style={styles.stepTarget}>
              {labCommandIndex >= 0
                ? vendorCommands[labCommandIndex].text ?? vendorCommands[labCommandIndex].hex ?? ""
                : "A5 power-on sent first"}
            </Text>
          </View>

          {labRunning ? (
            <Pressable style={styles.stopButton} onPress={stopLabRun}>
              <Text style={styles.bigButtonText}>■ STOP — I SAW SOMETHING</Text>
            </Pressable>
          ) : (
            <Pressable
              style={[styles.bigButton, !device ? styles.bigButtonDisabled : null]}
              disabled={!device}
              onPress={startLabRun}
            >
              <Text style={styles.bigButtonText}>▶ Run All Commands</Text>
            </Pressable>
          )}

          {!labRunning && labCommandIndex >= 0 ? (
            <View style={styles.pickerBlock}>
              <Text style={styles.helperText}>Which one got a reaction?</Text>
              {[0, 1, 2].map((back) => {
                const index = labCommandIndex - back;
                const command = vendorCommands[index];
                if (!command) {
                  return null;
                }

                return (
                  <Pressable
                    key={`mark-${index}`}
                    style={back === 0 ? styles.successButton : styles.pickerButton}
                    onPress={() => markWorking(index)}
                  >
                    <Text style={styles.pickerText}>
                      ★ {command.label}  {command.text ?? command.hex}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.sectionSubtitle}>Send individually</Text>
          <View style={styles.row}>
            {vendorCommands.map((command, index) => (
              <Pressable
                key={command.label}
                style={[styles.modeButton, labCommandIndex === index ? styles.modeActive : null]}
                disabled={!device || labRunning}
                onPress={() => void runLabCommand(index)}
              >
                <Text style={styles.modeText}>{command.label}</Text>
              </Pressable>
            ))}
          </View>

          {workingCommands.length > 0 ? (
            <>
              <Text style={styles.sectionSubtitle}>Marked as working</Text>
              {workingCommands.map((note) => (
                <Text key={note} style={styles.workingLine}>★ {note}</Text>
              ))}
            </>
          ) : null}

          <Text style={styles.statusText}>{statusMessage}</Text>
        </View>
        ) : null}

        {tab === "presets" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Presets</Text>

          <InteriorPreview
            area1Color={area1Color}
            area2Color={area2Color}
            activeTarget={activeTarget}
            onSelectArea={setActiveTarget}
          />

          {/* The same control as the one in Light Control, repeated here because brightness is
              the thing most often wanted straight after tapping a preset, and Light Control is
              several sections further down. It drives whichever area the chips above select. */}
          <Text style={styles.sliderLabel}>
            Brightness ({Math.round(activeSettings.brightness)}%) ·{" "}
            {activeTarget === "area1" ? "doors" : activeTarget === "area2" ? "vents" : "both areas"}
          </Text>
          <Slider
            minimumValue={0}
            maximumValue={100}
            value={activeSettings.brightness}
            minimumTrackTintColor="#45f0b6"
            maximumTrackTintColor="#425461"
            onValueChange={(value) => applyToActive({ ...activeSettings, brightness: value })}
            onSlidingComplete={(value) => applyAndSend({ ...activeSettings, brightness: value })}
          />

          <View style={styles.grid}>
            {BUILT_IN_THEMES.map((theme) => {
              const selected = activeThemeId === theme.id;
              const paid = locked && !isThemeFree(theme.id);

              return (
                <Pressable
                  key={theme.id}
                  style={[
                    styles.themeChip,
                    selected ? styles.themeChipActive : null,
                    paid ? styles.themeChipLocked : null,
                  ]}
                  onPress={() => handleApplyTheme(theme)}
                >
                  <View style={styles.themeSwatch}>
                    <View style={[styles.themeHalf, { backgroundColor: theme.area1.hex }]} />
                    <View style={[styles.themeHalf, { backgroundColor: theme.area2.hex }]} />
                  </View>
                  <Text style={[styles.themeName, selected ? styles.themeNameActive : null]}>
                    {theme.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.row}>
            <Pressable style={styles.actionButton} onPress={handleSwapAreas}>
              <Text style={styles.actionText}>⇄ Swap Areas</Text>
            </Pressable>
          </View>

          <Text style={styles.helperText}>
            {BUILT_IN_THEMES.find((theme) => theme.id === activeThemeId)?.hint ??
              "Each preset sets both areas at once. Left half of the chip is the door lines, right half the vents."}
          </Text>

          {locked ? (
            <Text style={styles.helperText}>
              {FREE_THEME_IDS.length} presets are yours to keep. A subscription opens the other{" "}
              {BUILT_IN_THEMES.length - FREE_THEME_IDS.length}.
            </Text>
          ) : null}
        </View>
        ) : null}

        {tab === "manual" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Light Control</Text>

          <View style={styles.row}>
            {targetOptions.map((option) => (
              <Pressable
                key={option.key}
                style={[styles.zoneButton, activeTarget === option.key ? styles.zoneActive : null]}
                onPress={() => setActiveTarget(option.key)}
              >
                <Text
                  style={[
                    styles.zoneButtonText,
                    activeTarget === option.key ? styles.zoneButtonTextActive : null,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            ))}
            <Pressable style={styles.zoneButton} onPress={handleSwapAreas}>
              <Text style={styles.zoneButtonText}>⇄ Swap</Text>
            </Pressable>
          </View>

          {/*
            Only worth saying once connected. Before that, every user is in this state, and the
            warning read as a fault report on a working app. The Area Sweep it used to point at
            is a dev tool hidden in release builds, so it told users to run something they cannot
            see — see devToolsVisible.
          */}
          {device && !canAddressAreas ? (
            <Text style={styles.warnText}>
              This controller has not told us how to address each area, so commands go to both
              strips together.
            </Text>
          ) : null}

          <View style={styles.areaRow}>
            <View style={[styles.areaCard, activeTarget !== "area2" ? styles.areaCardActive : null]}>
              <View style={[styles.areaSwatch, { backgroundColor: area1Color }]} />
              <View style={styles.areaTextWrap}>
                <Text style={styles.areaLabel}>Area 1</Text>
                <Text style={styles.areaValue}>
                  {normalizeHex(area1Color)} · {Math.round(area1.brightness)}%
                </Text>
              </View>
            </View>
            <View style={[styles.areaCard, activeTarget !== "area1" ? styles.areaCardActive : null]}>
              <View style={[styles.areaSwatch, { backgroundColor: area2Color }]} />
              <View style={styles.areaTextWrap}>
                <Text style={styles.areaLabel}>Area 2</Text>
                <Text style={styles.areaValue}>
                  {normalizeHex(area2Color)} · {Math.round(area2.brightness)}%
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.sliderLabel}>Brightness ({Math.round(activeSettings.brightness)}%)</Text>
          <Slider
            minimumValue={0}
            maximumValue={100}
            value={activeSettings.brightness}
            minimumTrackTintColor="#45f0b6"
            maximumTrackTintColor="#425461"
            onValueChange={(value) => applyToActive({ ...activeSettings, brightness: value })}
            onSlidingComplete={(value) => applyAndSend({ ...activeSettings, brightness: value })}
          />

          <View style={styles.wheelCard}>
            {renderColorWheel()}

            {/* The wheel is nearly a full screen tall, so the preview at the top of Presets
                has long since scrolled away by the time a colour is being picked. This one
                rides with the wheel, below it, where a thumb on the wheel cannot cover it. */}
            <InteriorPreview
              area1Color={area1Color}
              area2Color={area2Color}
              activeTarget={activeTarget}
              hideLegend
            />
          </View>

          {/* Built-ins first and read-only, then yours. Long-press deletes, which is why the
              two groups have to stay distinguishable even though they share a grid. */}
          <View style={styles.grid}>{presetColors.map((color) => renderSwatch(color))}</View>

          {customPalette.length > 0 ? (
            <>
              <View style={styles.paletteDivider} />
              <View style={styles.grid}>
                {customPalette.map((color) => renderSwatch(color, true))}
              </View>
            </>
          ) : null}
          <View style={styles.row}>
            <Pressable style={styles.actionButton} onPress={handleSavePaletteColor}>
              <Text style={styles.actionText}>+ Save Current Colour</Text>
            </Pressable>
          </View>
          <Text style={styles.helperText}>
            Built-in colours above the line, yours below. Long-press one of yours to remove it.
          </Text>

          <Text style={styles.sliderLabel}>Mode</Text>
          <Text style={styles.helperText}>
            Breathe and auto run on the controller and keep going with the app closed — breathe
            keeps your colour, auto uses the chip's own palette. Gradient and strobe are
            computed on the phone, so they use your colours but need the app running.
          </Text>
          <View style={styles.row}>
            {modeOptions.map((mode) => {
              const paid = locked && !isModeFree(mode);

              return (
                <Pressable
                  key={mode}
                  style={[
                    styles.modeButton,
                    activeSettings.mode === mode ? styles.modeActive : null,
                    paid ? styles.themeChipLocked : null,
                  ]}
                  onPress={() => handleSelectMode(mode)}
                >
                  <Text style={styles.modeText}>{modeLabels[mode]}</Text>
                </Pressable>
              );
            })}
          </View>

          {activeSettings.mode === "gradient" ? (
            <View style={styles.gradientBlock}>
              <Text style={styles.helperText}>
                The phone cycles these colours and fades between them. Tap a chip to remove it.
                {activeSettings.gradientColors.length < 2
                  ? " Add at least 2 colours to start."
                  : ""}
              </Text>
              <View style={styles.row}>
                {activeSettings.gradientColors.map((color) => (
                  <Pressable
                    key={color}
                    style={[styles.gradientChip, { backgroundColor: color }]}
                    onPress={() => handleRemoveGradientColor(color)}
                  >
                    <Text style={styles.gradientChipText}>×</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable style={styles.actionButton} onPress={handleAddGradientColor}>
                <Text style={styles.actionText}>Add Current Colour</Text>
              </Pressable>
            </View>
          ) : null}

          <Text style={styles.sliderLabel}>
            Effect Speed: {speedLabels[activeSettings.speed]}
          </Text>
          <Text style={styles.helperText}>
            Drives gradient and strobe on the phone, and is sent to the controller for breathe
            and auto.
          </Text>
          <Slider
            minimumValue={1}
            maximumValue={5}
            step={1}
            value={activeSettings.speed}
            minimumTrackTintColor="#45f0b6"
            maximumTrackTintColor="#425461"
            onValueChange={(value) =>
              applyToActive({ ...activeSettings, speed: value as LightSettings["speed"] })
            }
            onSlidingComplete={(value) =>
              applyAndSend({ ...activeSettings, speed: value as LightSettings["speed"] })
            }
          />

        </View>
        ) : null}

        {tab === "schedule" && locked
          ? renderLockNotice("Set the cabin by the hour")
          : null}

        {tab === "schedule" ? (
        <View style={[styles.card, locked ? styles.cardLocked : null]}>
          <Text style={styles.sectionTitle}>Schedule</Text>
          <Text style={styles.helperText}>
            Three intervals. Each stores both areas in full — colour, brightness and mode — and
            runs from its start time until the next one begins, the last wrapping past midnight.
            Set the cabin up in Light Control, then Save Current on the interval you want it on.
            Applied once each time the app connects.
          </Text>

          <View style={styles.row}>
            <Pressable
              style={[styles.modeButton, autoDayNight ? styles.modeActive : null]}
              onPress={handleToggleSchedule}
            >
              <Text style={styles.modeText}>
                {autoDayNight ? "✓ Automatic on connect" : "Automatic on connect"}
              </Text>
            </Pressable>
            {rotateMinutes ? (
              <Text style={styles.warnText}>Closed — Preset Cycle is running</Text>
            ) : null}
          </View>

          {[...schedule].sort((a, b) => a.startHour - b.startHour).map(renderSlot)}

        </View>
        ) : null}

        {tab === "schedule" && locked
          ? renderLockNotice("Fade through presets on a timer")
          : null}

        {tab === "schedule" ? (
        <View style={[styles.card, locked ? styles.cardLocked : null]}>
          <Text style={styles.sectionTitle}>Preset Cycle</Text>
          <Text style={styles.helperText}>
            Step through a handful of presets on a timer, fading from one to the next over
            about {Math.round(CROSSFADE_MS / 1000)} seconds. Pick up to {MAX_CYCLE_PRESETS};
            with none picked it runs through all {BUILT_IN_THEMES.length}. It uses the app's own
            clock, so it only advances while the app is open, and it overrides the schedule once
            it starts.
          </Text>

          <View style={styles.grid}>
            {BUILT_IN_THEMES.map((theme) => {
              const picked = cycleThemeIds.includes(theme.id);
              const full = !picked && cycleThemeIds.length >= MAX_CYCLE_PRESETS;

              return (
                <Pressable
                  key={theme.id}
                  onPress={() => handleToggleCyclePreset(theme.id)}
                  disabled={full}
                  style={[
                    styles.themeChip,
                    picked ? styles.themeChipActive : null,
                    full ? styles.themeChipDisabled : null,
                  ]}
                >
                  <View style={styles.themeSwatch}>
                    <View style={[styles.themeHalf, { backgroundColor: theme.area1.hex }]} />
                    <View style={[styles.themeHalf, { backgroundColor: theme.area2.hex }]} />
                  </View>
                  <Text style={[styles.themeName, picked ? styles.themeNameActive : null]}>
                    {theme.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.sectionSubtitle}>
            {cycleThemeIds.length > 0
              ? `${cycleThemeIds.length} of ${MAX_CYCLE_PRESETS} picked`
              : `All ${BUILT_IN_THEMES.length} presets`}
            {" · "}
            {rotateMinutes ? `every ${rotateMinutes} min` : "cycle off"}
          </Text>
          <Slider
            minimumValue={0}
            maximumValue={ROTATE_STEPS.length - 1}
            step={1}
            value={Math.max(0, ROTATE_STEPS.indexOf(rotateMinutes))}
            minimumTrackTintColor="#45f0b6"
            maximumTrackTintColor="#425461"
            onSlidingComplete={(value) => {
              if (sentToPlans(false)) {
                return;
              }

              const next = ROTATE_STEPS[Math.round(value)];
              setRotateMinutes(next);
              setCycleAnchorAt(next ? Date.now() : null);
              if (next) {
                setAutoDayNight(false);
              }
            }}
          />

          <View style={styles.row}>
            <Pressable
              style={[styles.modeButton, rotateMinutes ? styles.modeActive : null]}
              onPress={handleToggleCycle}
            >
              <Text style={styles.modeText}>
                {rotateMinutes
                  ? "✓ Cycling — tap to stop"
                  : `Start cycling every ${DEFAULT_CYCLE_MINUTES} min`}
              </Text>
            </Pressable>
            {autoDayNight ? (
              <Text style={styles.warnText}>Closed — the Schedule is running</Text>
            ) : null}
          </View>
        </View>
        ) : null}

        {tab === "presets" && locked
          ? renderLockNotice("Save cabins of your own")
          : null}

        {tab === "presets" ? (
        <View style={[styles.card, locked ? styles.cardLocked : null]}>
          <Text style={styles.sectionTitle}>Custom Presets</Text>
          <Text style={styles.helperText}>
            Build a cabin here — tap an area, pick its colour — then name it and save. It stores
            both colours, both brightness levels and the mode, and comes back in one tap.
          </Text>

          <InteriorPreview
            area1Color={area1Color}
            area2Color={area2Color}
            activeTarget={activeTarget}
            onSelectArea={setActiveTarget}
            hideLegend
          />

          {/* Read-out and area selector in one row: the legend below the preview shows colour
              but not hex or brightness, and two rows of chips saying the same thing is worse
              than one row saying all of it. */}
          <View style={styles.customNow}>
            <Pressable
              style={[
                styles.customNowArea,
                activeTarget !== "area2" ? styles.customNowAreaActive : null,
              ]}
              onPress={() => setActiveTarget("area1")}
            >
              <View style={[styles.customNowDot, { backgroundColor: area1Color }]} />
              <View style={styles.customNowText}>
                <Text style={styles.customNowLabel}>Doors & console</Text>
                <Text style={styles.customNowValue}>
                  {area1Color.toUpperCase()} · {area1.brightness}%
                </Text>
              </View>
            </Pressable>
            <Pressable
              style={[
                styles.customNowArea,
                activeTarget !== "area1" ? styles.customNowAreaActive : null,
              ]}
              onPress={() => setActiveTarget("area2")}
            >
              <View style={[styles.customNowDot, { backgroundColor: area2Color }]} />
              <View style={styles.customNowText}>
                <Text style={styles.customNowLabel}>Vents & tweeters</Text>
                <Text style={styles.customNowValue}>
                  {area2Color.toUpperCase()} · {area2.brightness}%
                </Text>
              </View>
            </Pressable>
          </View>

          {/* The wheel drives whichever area the cards above select, so a cabin can be built
              without leaving the section. */}
          <View style={styles.wheelCard}>{renderColorWheel()}</View>

          <View style={styles.customSaveRow}>
            <TextInput
              style={styles.customNameInput}
              value={customName}
              onChangeText={setCustomName}
              placeholder="Name this cabin"
              placeholderTextColor="#5C6B8A"
              maxLength={24}
            />
            <Pressable style={styles.customSaveButton} onPress={handleSaveCustomPreset}>
              <Text style={styles.modeText}>Save Current</Text>
            </Pressable>
          </View>

          {customPresets.length === 0 ? (
            <Text style={styles.helperText}>Nothing saved yet.</Text>
          ) : (
            <View style={styles.grid}>
              {customPresets.map((preset) => (
                <Pressable
                  key={preset.id}
                  style={styles.themeChip}
                  onPress={() => handleApplyCustomPreset(preset)}
                  onLongPress={() => handleDeleteCustomPreset(preset.id)}
                  delayLongPress={600}
                >
                  <View style={styles.themeSwatch}>
                    <View
                      style={[
                        styles.themeHalf,
                        { backgroundColor: hsvToHex(preset.area1.hue, preset.area1.saturation, preset.area1.value ?? 100) },
                      ]}
                    />
                    <View
                      style={[
                        styles.themeHalf,
                        { backgroundColor: hsvToHex(preset.area2.hue, preset.area2.saturation, preset.area2.value ?? 100) },
                      ]}
                    />
                  </View>
                  <Text style={styles.themeName}>{preset.name}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {customPresets.length > 0 ? (
            <Text style={styles.helperText}>Hold a preset to delete it.</Text>
          ) : null}
        </View>
        ) : null}

        {tab === "more" ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Subscription</Text>
          <Text style={styles.helperText}>
            {locked
              ? "Free as it stands: the cabin, colour, brightness, power and four presets. A subscription adds the other twelve presets, the effect modes, your own saved cabins, the schedule, the cycle, Siri and CarPlay."
              : entitlement.source === "legacy"
              ? "You have the full app for free — it was yours before subscriptions existed, and it stays that way."
              : entitlement.source === "cache"
                ? "Active. The store could not be reached just now, so this is the last answer it gave."
                : entitlement.source === "unavailable"
                  ? "Open for now. The store has no plans on sale yet, so nothing is charged; this is checked again each time the app starts."
                  : "Active. Thank you for supporting the app."}
          </Text>

          <View style={styles.row}>
            <Pressable style={styles.modeButton} onPress={() => void handleRestorePurchases()}>
              <Text style={styles.modeText}>Restore Purchases</Text>
            </Pressable>
            <Pressable style={styles.modeButton} onPress={() => setShowPlans(true)}>
              <Text style={styles.modeText}>
                {locked || entitlement.source === "legacy" ? "See Plans" : "Plans"}
              </Text>
            </Pressable>
            <Pressable style={styles.modeButton} onPress={() => void Linking.openURL(MANAGE_URL)}>
              <Text style={styles.modeText}>Manage</Text>
            </Pressable>
          </View>

          {restoreNote ? <Text style={styles.helperText}>{restoreNote}</Text> : null}

          <Text style={styles.helperText}>
            Manage opens your store account, which is the only place a subscription can be
            cancelled. Restore brings a purchase back after reinstalling or on a new device.
          </Text>
        </View>
        ) : null}

        {tab === "more" ? (
        <View style={styles.card}>
          <Pressable onPress={() => setShowVoice((prev) => !prev)}>
            <Text style={styles.sectionTitle}>Voice Commands {showVoice ? "▾" : "▸"}</Text>
          </Pressable>

          {locked ? (
            <Text style={styles.helperText}>
              Siri and CarPlay carry the four free presets, power, colour and brightness. The
              rest ask for a subscription when spoken.
            </Text>
          ) : null}

          {showVoice ? (
            <>
              <Text style={styles.helperText}>
                Say “Hey Siri” first. The app opens to perform the command, then applies it — a
                second or two of delay is it reconnecting, not a fault.
              </Text>

              <Text style={styles.helperText}>
                Every command is “{APP_SPOKEN_NAME}” followed by what you want — one shape for
                all four.
              </Text>

              <Text style={styles.sectionSubtitle}>Colour</Text>
              <Text style={styles.monoLine}>{APP_SPOKEN_NAME} «colour»</Text>
              <Text style={styles.helperText}>{SIRI_COLOR_NAMES.join(" · ")}</Text>

              <Text style={styles.sectionSubtitle}>Preset</Text>
              <Text style={styles.monoLine}>{APP_SPOKEN_NAME} «preset»</Text>
              <Text style={styles.helperText}>
                {BUILT_IN_THEMES.map((theme) => theme.name).join(" · ")}
              </Text>

              <Text style={styles.sectionSubtitle}>Mode</Text>
              <Text style={styles.monoLine}>{APP_SPOKEN_NAME} «mode»</Text>
              <Text style={styles.helperText}>
                {modeOptions.map((mode) => SIRI_MODE_NAMES[mode] ?? mode).join(" · ")}
              </Text>

              <Text style={styles.sectionSubtitle}>Power</Text>
              <Text style={styles.monoLine}>{APP_SPOKEN_NAME} on</Text>
              <Text style={styles.monoLine}>{APP_SPOKEN_NAME} off</Text>

              <Text style={styles.sectionSubtitle}>Brightness</Text>
              <Text style={styles.helperText}>
                No spoken phrase — a number cannot appear in a Siri shortcut phrase. Use the
                Shortcuts app action “Set Light Brightness”, which is also where the
                CarPlay-connect automation lives.
              </Text>

              <Text style={styles.sectionSubtitle}>If Siri does not respond</Text>
              <Text style={styles.helperText}>
                Check Settings → Siri → Language is English. The phrases are built as English
                text, so another language will not match however clearly you say them.
              </Text>
            </>
          ) : null}
        </View>
        ) : null}

        {devToolsVisible && tab === "more" ? (
        <View style={styles.card}>
          <Pressable onPress={() => setShowDiagnostics((prev) => !prev)}>
            <Text style={styles.sectionTitle}>Diagnostics {showDiagnostics ? "▾" : "▸"}</Text>
          </Pressable>

          {showDiagnostics ? (
            <>
              <Text style={styles.sectionSubtitle}>Build</Text>
              <Text style={styles.monoLine}>{BUILD_LABEL}</Text>
              <Text style={styles.monoLine}>
                sweep steps: {sweepPlan.length} · zone variants: {zonePlan.length}
              </Text>

              <Text style={styles.sectionSubtitle}>Manual hex send</Text>
              <Text style={styles.helperText}>
                Paste captured bytes and send them straight to the controller.
              </Text>
              <TextInput
                style={styles.hexInput}
                value={hexInput}
                onChangeText={setHexInput}
                autoCapitalize="characters"
                autoCorrect={false}
                multiline
                placeholder="[06ff0000]  or  7E 00 05 03 FF 00 00 00 EF"
                placeholderTextColor="#6C7CA4"
              />
              <View style={styles.row}>
                {writableEntries.map((entry, index) => (
                  <Pressable
                    key={`${entry.serviceUuid}-${entry.characteristicUuid}`}
                    style={[styles.modeButton, hexTargetIndex === index ? styles.modeActive : null]}
                    onPress={() => setHexTargetIndex(index)}
                  >
                    <Text style={styles.modeText}>{shortUuid(entry.characteristicUuid)}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                style={[styles.actionButton, isBusy || !device ? styles.bigButtonDisabled : null]}
                disabled={isBusy || !device}
                onPress={() => void handleSendHex()}
              >
                <Text style={styles.actionText}>Send Bytes</Text>
              </Pressable>

              <Text style={styles.sectionSubtitle}>GATT table ({gattEntries.length})</Text>
              {gattEntries.length === 0 ? (
                <Text style={styles.helperText}>Connect to populate.</Text>
              ) : (
                gattEntries.map((entry) => (
                  <Text key={`${entry.serviceUuid}-${entry.characteristicUuid}`} style={styles.monoLine}>
                    {describeGattEntry(entry)}
                  </Text>
                ))
              )}

              <Text style={styles.sectionSubtitle}>Incoming notifications ({notifyLog.length})</Text>
              {notifyLog.length === 0 ? (
                <Text style={styles.helperText}>
                  Nothing received yet. Any reply here means the controller understood a command.
                </Text>
              ) : (
                notifyLog.map((line, index) => (
                  <Text key={`${line}-${index}`} style={styles.monoLine}>
                    {line}
                  </Text>
                ))
              )}

              <Text style={styles.sectionSubtitle}>Sweep log</Text>
              {sweepLog.map((line, index) => (
                <Text key={`${line}-${index}`} style={styles.monoLine}>
                  {line}
                </Text>
              ))}
            </>
          ) : null}
        </View>
        ) : null}
      </ScrollView>

      <View style={styles.tabBar}>
        {TABS.map((entry) => {
          const active = tab === entry.key;

          return (
            <Pressable key={entry.key} style={styles.tabItem} onPress={() => setTab(entry.key)}>
              <View style={[styles.tabIconWrap, active ? styles.tabIconWrapActive : null]}>
                <TabIcon name={entry.icon} color={active ? "#7FB2FF" : "#6E7CA0"} />
              </View>
              <Text style={[styles.tabLabel, active ? styles.tabLabelActive : null]}>
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  /** Status-bar strip: the page's colour. */
  safeAreaTop: {
    backgroundColor: "#151B2E",
  },
  /** Everything else, including the home-indicator strip under the tab bar. */
  safeArea: {
    flex: 1,
    backgroundColor: "#1A2340",
  },
  scroll: {
    flex: 1,
    backgroundColor: "#151B2E",
  },
  heroScan: {
    alignSelf: "flex-start",
    marginTop: 10,
    backgroundColor: "#1E82F4",
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#25304F",
    backgroundColor: "#1A2340",
    // No bottom padding: the row sits directly on the home-indicator inset the SafeAreaView
    // already reserves, which is what makes it read as part of the footer rather than
    // floating above it. iOS will not let anything sit closer than that inset.
    paddingTop: 6,
    paddingBottom: 0,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    gap: 3,
    // 44pt of height in total with the bar's own padding — Apple's minimum target.
    paddingVertical: 2,
  },
  tabIconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tabIconWrapActive: {
    backgroundColor: "#24365E",
  },
  tabLabel: {
    color: "#6E7CA0",
    fontSize: 10,
    fontWeight: "700",
  },
  tabLabelActive: {
    color: "#7FB2FF",
  },
  container: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 40,
    gap: 14,
  },
  heroCard: {
    borderRadius: 20,
    backgroundColor: "#242E4D",
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 3,
  },
  heroTitle: {
    color: "#F8FCFF",
    fontSize: 22,
    fontWeight: "700",
  },
  heroSubtitle: {
    color: "#C9D3ED",
    fontSize: 13,
  },
  heroLocked: {
    color: "#66F2CF",
    fontSize: 12,
    fontWeight: "700",
    marginTop: 3,
  },
  heroWarn: {
    color: "#FFC46B",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 3,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#2C3654",
    backgroundColor: "#1C2440",
    padding: 14,
    gap: 10,
  },
  /** A card whose whole point is paid. Dimmed, not disabled: its controls lead to the plans. */
  cardLocked: {
    opacity: 0.55,
  },
  lockNotice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#3E5AA8",
    backgroundColor: "#222E52",
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  lockNoticeText: {
    color: "#D6E0FF",
    flex: 1,
    fontSize: 13,
  },
  lockNoticeAction: {
    color: "#8FB4FF",
    fontWeight: "700",
    fontSize: 13,
  },
  sectionTitle: {
    color: "#E8EEFF",
    fontWeight: "700",
    fontSize: 17,
  },
  sectionSubtitle: {
    color: "#8FA0C8",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 8,
  },
  row: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  actionButton: {
    backgroundColor: "#1E82F4",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionButtonSecondary: {
    backgroundColor: "#3A4566",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionText: {
    color: "#F8FCFF",
    fontWeight: "700",
    fontSize: 12,
    textTransform: "uppercase",
  },
  helperText: {
    color: "#8B9AC0",
    fontSize: 12,
    lineHeight: 17,
  },
  warnText: {
    color: "#FFC46B",
    fontSize: 12,
    lineHeight: 17,
  },
  statusText: {
    color: "#C9D6F2",
    fontSize: 13,
    marginTop: 6,
  },
  scanList: {
    gap: 8,
  },
  deviceRow: {
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: "#333F63",
    backgroundColor: "#232C4C",
  },
  deviceTitle: {
    color: "#E6ECFB",
    fontSize: 15,
    fontWeight: "600",
  },
  deviceMeta: {
    color: "#8494BA",
    fontSize: 11,
    marginTop: 2,
  },
  stepCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#232D52",
    padding: 14,
    gap: 4,
  },
  stepCounter: {
    color: "#8FA0C8",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  stepFamily: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "800",
  },
  stepTarget: {
    color: "#9DB2E0",
    fontSize: 13,
  },
  bigButton: {
    backgroundColor: "#1E82F4",
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: "center",
  },
  bigButtonDisabled: {
    opacity: 0.45,
  },
  successButton: {
    backgroundColor: "#17A673",
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: "center",
  },
  bigButtonText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
  },
  zoneButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#232D52",
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  zoneActive: {
    borderColor: "#1D7DF0",
    backgroundColor: "#1D7DF0",
  },
  zoneButtonText: {
    color: "#A8B7DA",
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  zoneButtonTextActive: {
    color: "#FFFFFF",
  },
  areaRow: {
    flexDirection: "row",
    gap: 8,
  },
  areaCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#333F63",
    backgroundColor: "#232C4C",
    paddingHorizontal: 10,
    paddingVertical: 9,
    opacity: 0.55,
  },
  areaCardActive: {
    borderColor: "#77A8F0",
    opacity: 1,
  },
  areaSwatch: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#3B4874",
  },
  areaTextWrap: {
    flex: 1,
  },
  areaLabel: {
    color: "#8FA0C8",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  areaValue: {
    color: "#DCE5F8",
    fontSize: 12,
    fontWeight: "700",
  },
  wheelCard: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    gap: 8,
  },
  /**
   * react-native-wheel-color-picker derives the wheel radius from its parent's onLayout.
   * Inside a centred flex container an unsized wrapper measures as zero, which collapses the
   * wheel and everything rendered after it. Explicit pixels, always.
   */
  wheelBox: {
    width: WHEEL_SIZE,
    height: WHEEL_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  wheelValue: {
    color: "#E4EBFB",
    fontSize: 16,
    fontWeight: "700",
    marginTop: 8,
  },
  sliderLabel: {
    color: "#9DACD0",
    fontSize: 13,
    marginTop: 6,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  swatch: {
    height: 32,
    width: "14%",
    minWidth: 30,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: "#2B3557",
  },
  swatchActive: {
    borderColor: "#FFFFFF",
    borderWidth: 3,
  },
  slotHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  slotClock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  slotStep: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#232D52",
    alignItems: "center",
    justifyContent: "center",
  },
  slotStepText: {
    color: "#D3DDF6",
    fontSize: 17,
    fontWeight: "700",
  },
  slotTime: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
    minWidth: 54,
    textAlign: "center",
  },
  paletteDivider: {
    height: 1,
    backgroundColor: "#39456B",
    marginTop: 2,
    marginBottom: 2,
  },
  themeChip: {
    // Four across rather than three. Sixteen presets at the old size pushed Light Control off
    // the first screen entirely; the swatch is what identifies a preset, and 20px still reads.
    //
    // 22 rather than 23: four chips plus the grid's three 8px gaps have to fit the row, and at
    // 23% they overflowed on a 360dp phone and wrapped to three. The iPhone is wide enough to
    // have hidden it.
    width: "22%",
    // No minWidth. Four chips at 70dp plus the grid's three 8dp gaps come to 304dp, which
    // overflows the ~297dp card on a 360dp phone and wraps the fourth onto its own row — the
    // floor was what forced three columns, not the percentage.
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#2B3557",
    backgroundColor: "#232D52",
    padding: 4,
    gap: 4,
  },
  /** Greyed while the cap is reached, so it is obvious why tapping does nothing. */
  themeChipDisabled: {
    opacity: 0.35,
  },
  /** Still legible, still tappable — it opens the plans rather than doing nothing. */
  themeChipLocked: {
    opacity: 0.5,
    borderStyle: "dashed",
  },
  themeChipActive: {
    borderColor: "#FFFFFF",
    backgroundColor: "#2E4A7C",
  },
  themeSwatch: {
    flexDirection: "row",
    height: 20,
    borderRadius: 6,
    overflow: "hidden",
  },
  themeHalf: {
    flex: 1,
  },
  themeName: {
    color: "#C3D0EE",
    // 10px because "Nightshade" and "Ultraviolet" have to fit a quarter-width chip on a narrow
    // phone without wrapping to a second line and making the row uneven.
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
  themeNameActive: {
    color: "#FFFFFF",
  },
  modeButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#232D52",
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  modeActive: {
    borderColor: "#69A8F7",
    backgroundColor: "#2E4A7C",
  },
  modeText: {
    color: "#D3DDF6",
    fontSize: 12,
    textTransform: "capitalize",
    fontWeight: "700",
  },
  gradientBlock: {
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#202A4B",
    padding: 10,
  },
  gradientChip: {
    borderRadius: 999,
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#4B5A85",
  },
  gradientChipText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "900",
  },
  stopButton: {
    backgroundColor: "#C0392B",
    borderRadius: 14,
    paddingVertical: 20,
    alignItems: "center",
  },
  pickerBlock: {
    gap: 8,
    marginTop: 4,
  },
  pickerButton: {
    backgroundColor: "#3A4566",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  pickerText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    paddingHorizontal: 8,
  },
  buildStamp: {
    color: "#7C8CB4",
    fontSize: 10,
    fontWeight: "600",
    marginTop: 4,
  },
  /** What a save would capture right now, so the chip is never a surprise. */
  customNow: {
    flexDirection: "row",
    gap: 8,
  },
  customNowArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#2B3557",
    backgroundColor: "#1B2445",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  customNowAreaActive: {
    borderColor: "#69A8F7",
    backgroundColor: "#22325C",
  },
  customNowDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#3B4874",
  },
  customNowText: {
    flexShrink: 1,
    gap: 2,
  },
  customNowLabel: {
    color: "#8FA0C4",
    fontSize: 10,
    fontWeight: "700",
  },
  customNowValue: {
    color: "#DCE5F8",
    fontSize: 10,
    fontFamily: "Courier",
  },
  customSaveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  /** Its own style rather than `hexInput`: that one is a 64px-tall box for pasting frames. */
  customNameInput: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#141C36",
    color: "#DCE5F8",
    paddingHorizontal: 10,
    paddingVertical: 0,
    height: 34,
    fontSize: 13,
  },
  customSaveButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#232D52",
    justifyContent: "center",
    paddingHorizontal: 13,
    height: 34,
  },
  hexInput: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#3B4874",
    backgroundColor: "#141C36",
    color: "#DCE5F8",
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: "Courier",
    minHeight: 64,
  },
  workingLine: {
    color: "#66F2CF",
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
  monoLine: {
    color: "#9FB2DC",
    fontSize: 11,
    fontFamily: "Courier",
    lineHeight: 16,
  },
});
