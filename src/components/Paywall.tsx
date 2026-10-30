import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  MANAGE_URL,
  loadPrices,
  purchase,
  restore,
  type Entitlement,
  type PriceTag,
  type ProductKey,
} from "../billing/entitlement";
import { isThemeFree } from "../billing/gate";
import { BUILT_IN_THEMES } from "../themes";
import { InteriorPreview } from "./InteriorPreview";

/**
 * The screen in front of everything else.
 *
 * Prices come from the store rather than this file: both stores require the real, localised
 * price to be shown, and a hardcoded "$14.99" is wrong for everyone outside one country. A tier
 * the store does not return — still in review, or not available in that storefront — simply
 * does not appear rather than being offered and then failing.
 */

/**
 * Apple checks both links during review, so they have to resolve. They point at the copies in
 * this repository rather than the Netlify site: that site went down without anyone noticing,
 * and the first sign was a rejection. GitHub serves these for as long as the repo exists, and
 * the store's own privacy-policy field already points at the same place.
 */
const REPO = "https://github.com/erdemdurak/elegantlightcontrolv2/blob/master/docs";
const TERMS_URL = `${REPO}/terms-of-use.md`;
const PRIVACY_URL = `${REPO}/privacy-policy.md`;

/**
 * What each tier is, with no claim about a trial.
 *
 * Whether a free trial applies is decided by the store, per account, and it is spent once —
 * so anyone who has subscribed before gets none. Promising "3 days free" in fixed text told
 * those people something the purchase sheet then contradicted by charging immediately.
 *
 * `period` sits next to the price so the amount reads as a complete charge — "$9.99 per year",
 * not a bare number. Apple rejected 1.6 under 3.1.2(c) because the billed amount was no more
 * prominent than the tier name and the free trial was read first; the billed amount has to be
 * the loudest thing here, and everything else subordinate to it in size and position.
 */
const LABELS: Record<ProductKey, { title: string; period: string; detail: string }> = {
  lifetime: { title: "Lifetime", period: "one payment", detail: "Yours permanently. Does not renew." },
  yearly: { title: "Yearly", period: "per year", detail: "Renews yearly until cancelled." },
  monthly: { title: "Monthly", period: "per month", detail: "Renews monthly until cancelled." },
};

/** Lifetime first: it is the honest pick for an app with no running costs to fund. */
const ORDER: ProductKey[] = ["lifetime", "yearly", "monthly"];

/**
 * What the money buys, in the cabin's own words.
 *
 * The screen used to describe the whole app, which was accurate while the whole app was
 * locked and misleading the moment it was not. These are the paid half only, and they track
 * src/billing/gate.ts — change one and change the other.
 */
const BENEFITS = [
  `All ${BUILT_IN_THEMES.length} presets, set for a W205 cabin`,
  "Gradient, breathe, strobe and auto effects",
  "Your own cabins, saved and recalled in one tap",
  "A daily schedule, and the preset cycle",
  "Siri and CarPlay, phone left in your pocket",
];

/** The presets a free install does not have, shown in turn so the preview is doing something. */
const SHOWCASE = BUILT_IN_THEMES.filter((theme) => !isThemeFree(theme.id));

/**
 * "Your first week is free" rather than "Your first 1 week are free".
 *
 * The store decides the wording's subject: a 3-day trial comes back as "3 days free" and a
 * one-week trial as "1 week free", so the sentence has to agree with whichever it is. The
 * trial moved from three days to a week on 17 October and the old phrasing read as broken.
 */
function trialSentence(trial: string, price: string): string {
  const period = trial.replace(/ free$/, "");
  const single = period.startsWith("1 ");

  return single
    ? `Your first ${period.slice(2)} is free; you are charged ${price} when it ends.`
    : `Your first ${period} are free; you are charged ${price} when the free period ends.`;
}

type Props = {
  onUnlocked: (entitlement: Entitlement) => void;
  /** Present only when the paywall was opened voluntarily, so it can be dismissed. */
  onClose?: () => void;
};

export function Paywall({ onUnlocked, onClose }: Props) {
  const [prices, setPrices] = useState<PriceTag[] | null>(null);
  const [busy, setBusy] = useState<ProductKey | "restore" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setShown((prev) => (prev + 1) % SHOWCASE.length);
    }, 2600);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void loadPrices()
      .then((rows) => {
        if (!cancelled) {
          setPrices(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          // An empty list rather than a spinner forever; the retry is reopening the app.
          setPrices([]);
          setMessage("Could not reach the store. Check your connection and try again.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleBuy = async (key: ProductKey) => {
    setBusy(key);
    setMessage(null);

    try {
      const entitlement = await purchase(key);
      if (entitlement.unlocked) {
        onUnlocked(entitlement);
        return;
      }
      setMessage("The purchase did not complete.");
    } catch {
      // Cancelling is the common case here and is not worth an error message.
      setMessage(null);
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    setBusy("restore");
    setMessage(null);

    try {
      const entitlement = await restore();
      if (entitlement.unlocked) {
        onUnlocked(entitlement);
        return;
      }
      setMessage("No previous purchase found on this account.");
    } catch {
      setMessage("Could not reach the store to restore.");
    } finally {
      setBusy(null);
    }
  };

  const showcase = SHOWCASE[shown] ?? BUILT_IN_THEMES[0];
  const ordered = (prices ?? []).slice().sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Elegant Ambient Pro</Text>

      {/* The cabin itself, because a price for a lighting app means nothing without it. */}
      <InteriorPreview
        area1Color={showcase.area1.hex}
        area2Color={showcase.area2.hex}
        activeTarget="both"
        hideLegend
      />
      <Text style={styles.caption}>{showcase.name}</Text>

      <View style={styles.benefits}>
        {BENEFITS.map((line) => (
          <Text key={line} style={styles.benefit}>
            ·  {line}
          </Text>
        ))}
      </View>

      <Text style={styles.body}>
        Connecting, colour, brightness, power and four presets stay free.
      </Text>

      {prices === null ? (
        <ActivityIndicator style={styles.spinner} color="#7FB2FF" />
      ) : (
        ordered.map((row) => (
          <Pressable
            key={row.key}
            style={[styles.tier, row.key === "lifetime" ? styles.tierFeatured : null]}
            disabled={busy !== null}
            onPress={() => handleBuy(row.key)}
          >
            <Text style={styles.tierTitle}>{LABELS[row.key].title}</Text>

            {/* The charge, and nothing above it. */}
            <View style={styles.priceLine}>
              <Text style={styles.tierPrice}>
                {busy === row.key ? "..." : row.displayPrice}
              </Text>
              <Text style={styles.tierPeriod}>{LABELS[row.key].period}</Text>
            </View>

            <Text style={styles.tierDetail}>
              {row.trial ? `${LABELS[row.key].detail} ${trialSentence(row.trial, row.displayPrice)}` : LABELS[row.key].detail}
            </Text>
          </Pressable>
        ))
      )}

      {prices !== null && ordered.length === 0 ? (
        <Text style={styles.note}>No purchase options are available right now.</Text>
      ) : null}

      {message ? <Text style={styles.note}>{message}</Text> : null}

      <Pressable style={styles.secondary} disabled={busy !== null} onPress={handleRestore}>
        <Text style={styles.secondaryText}>
          {busy === "restore" ? "Restoring..." : "Restore Purchases"}
        </Text>
      </Pressable>

      {onClose ? (
        <Pressable style={styles.secondary} disabled={busy !== null} onPress={onClose}>
          <Text style={styles.secondaryText}>Back to the app</Text>
        </Pressable>
      ) : null}

      <Text style={styles.legal}>
        Subscriptions renew automatically until cancelled. Cancel any time in your account
        settings, at least 24 hours before the period ends. Any free period is shown above when
        your account qualifies for one, and is offered once. Lifetime is a single payment and
        does not renew.
      </Text>

      <View style={styles.links}>
        <Pressable onPress={() => void Linking.openURL(TERMS_URL)}>
          <Text style={styles.link}>Terms</Text>
        </Pressable>
        <Pressable onPress={() => void Linking.openURL(PRIVACY_URL)}>
          <Text style={styles.link}>Privacy</Text>
        </Pressable>
        <Pressable onPress={() => void Linking.openURL(MANAGE_URL)}>
          <Text style={styles.link}>Manage</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#141B33",
  },
  content: {
    padding: 22,
    gap: 14,
  },
  title: {
    color: "#F2F6FF",
    fontSize: 26,
    fontWeight: "800",
  },
  body: {
    color: "#A9B7D6",
    fontSize: 14,
    lineHeight: 20,
  },
  caption: {
    color: "#DCE5F8",
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  benefits: {
    gap: 6,
  },
  /** Well under the price's size: 3.1.2(c) wants the charge to be the loudest thing here. */
  benefit: {
    color: "#C6D2EC",
    fontSize: 14,
    lineHeight: 19,
  },
  spinner: {
    marginVertical: 24,
  },
  tier: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#2B3557",
    backgroundColor: "#1D2748",
    padding: 16,
    gap: 4,
  },
  tierFeatured: {
    borderColor: "#7FB2FF",
  },
  /** Subordinate to the price: smaller, and in the muted colour. */
  tierTitle: {
    color: "#A9B7D6",
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  priceLine: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  tierPrice: {
    color: "#FFFFFF",
    fontSize: 30,
    fontWeight: "800",
  },
  tierPeriod: {
    color: "#DCE5F8",
    fontSize: 15,
    fontWeight: "600",
  },
  tierDetail: {
    color: "#A9B7D6",
    fontSize: 12,
    lineHeight: 17,
  },
  secondary: {
    alignItems: "center",
    paddingVertical: 12,
  },
  secondaryText: {
    color: "#7FB2FF",
    fontSize: 14,
    fontWeight: "700",
  },
  note: {
    color: "#FFC46B",
    fontSize: 13,
  },
  legal: {
    color: "#7C89A8",
    fontSize: 11,
    lineHeight: 16,
  },
  links: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 20,
    paddingBottom: 12,
  },
  link: {
    color: "#7FB2FF",
    fontSize: 12,
    fontWeight: "700",
  },
});
