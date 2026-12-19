// Training readiness: the dashboard's verdict in a ring of 5 signal arcs, the week's miles, days to the goal race.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o });
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const P = (light, dark) => ({ light, dark });
// Glass, like the dashboard: the East River at dusk, blurred, under a dark tint. Green = good, amber = caution.
const NAVY = "#0B1120", BG = "https://images.unsplash.com/photo-1518391846015-55a9cc003b25?w=700&q=60&auto=format&fit=crop";
const { t, second, root } = system({ ground: NAVY, well: "#FFFFFF14", ink: "#FFFFFF", gray: "#FFFFFFC2", accent: "#62D28D", muted: "#FFFFFFA6" });
const ACC = "#62D28D", SOFT = "#FFFFFFC2", TRACK = "#FFFFFF24", CAUTION = "#F3BB52";
// The glass shell: photo, tint, then the content with 20 pt margins.
const glass = kid => ZStack({ containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: "#FFFFFF", design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Image(BG, { mode: "fill", ...FULL, blur: 10, label: "East River at dusk" }),
  Rectangle({ fill: { linear: ["#0B1120A6", "#0B1120D9"], from: "top", to: "bottom" }, ...FULL }),
  ZStack({ align: "topLeading", padding: 20, ...FULL }, kid));

const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// The goal race comes with the data; until then the one this widget was made for.
const RACE = "your race", RACE_DATE = "";   // set to the athlete's goal race; the feed's race and raceDate win
// 1 run a day: data is old after 2 missed runs plus 1 hour.
const OLD = 2 * DAY + 3600000, LEFT = { textAlign: "leading", maxWidth: "infinity", frameAlign: "leading" };
const text = (v, n = 40) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = v => (typeof v === "number" && isFinite(v) ? v : null);
const mi = v => (Math.round(v * 10) / 10).toString();

// The ring: 5 arcs, one per signal. Good = solid yellow, caution = white at half. Empty: only the track.
const ring = (d, signals, inner) => {
  const lw = Math.max(5, Math.round(d * 0.1)), r = 0.5 - 0.075 - lw / 2 / d, gap = 8 + lw * 40 / d, rad = a => a * Math.PI / 180;
  const arc = (rr, from, to, paint) => Path({ d: [["M", 0.5 + rr * Math.cos(rad(from)), 0.5 + rr * Math.sin(rad(from))], ["A", 0.5, 0.5, rr, from, to]], width: d, height: d, ...paint });
  // The HUD scale: 48 short ticks on the rim, every 4th longer, like the dashboard's reactor ring.
  const ticks = d >= 60 ? Path({ d: Array.from({ length: 48 }, (_, i) => { const a = rad(i * 7.5), o = 0.495, n = i % 4 ? 0.465 : 0.445; return [["M", 0.5 + o * Math.cos(a), 0.5 + o * Math.sin(a)], ["L", 0.5 + n * Math.cos(a), 0.5 + n * Math.sin(a)]]; }).flat(), stroke: "#FFFFFF4D", lineWidth: 1, width: d, height: d }) : null;
  const dots = d >= 60 ? arc(r - lw / d - 0.04, 0, 359.9, { stroke: "#FFFFFF40", lineWidth: 1.5, dash: [1, 5], lineCap: "round" }) : null;
  return ZStack({ width: d, height: d },
    ticks, dots,
    arc(r, 0, 359.9, { stroke: TRACK, lineWidth: lw, lineCap: "round" }),
    signals.length ? ZStack({ width: d, height: d, privacy: true, label: "Readiness signals" }, signals.map((x, i) => { const step = 360 / signals.length, from = -90 + i * step + gap / 2; return arc(r, from, from + step - gap, { stroke: x.good ? ACC : CAUTION, lineWidth: lw, lineCap: "round" }); })) : null,
    inner || Icon("person-simple-run", { font: d >= 76 ? Math.max(28, Math.round(d * 0.28)) : 17, style: "fill", color: "#FFFFFF", label: "Running" }));
};

const raceLine = ctx => { const name = ctx.state.race || RACE, day = dayOf(ctx.state.raceDate || RACE_DATE, ctx.timeZone), n = day - dayOf(ctx.now, ctx.timeZone);
  if (isNaN(n)) return "No race set"; return n > 1 ? n + " days to " + name : n === 1 ? name + " is tomorrow" : n === 0 ? name + " is today" : name + " is done"; };

widget = {
  layout: 2,
  initialState: { race: "", raceDate: "", at: 0, verdict: "", today: "", signals: [], weekStart: "", weekMi: null, lo: null, hi: null, days: [] },
  refreshMinutes: 60,
  async load(ctx) {
    const d = storage.get("data", null), s = ctx.state, at = d && typeof d.at === "string" ? Date.parse(d.at) : NaN;
    s.at = isNaN(at) ? 0 : at;
    s.verdict = d ? text(d.verdict, 16) : "";
    s.today = d ? text(d.today, 20) : "";
    s.signals = (d && Array.isArray(d.signals) ? d.signals : []).filter(x => x && text(x.name)).slice(0, 5).map(x => ({ name: text(x.name, 12), value: text(x.value, 8), good: x.good === true }));
    s.weekStart = d ? text(d.weekStart, 10) : "";
    s.weekMi = d ? num(d.weekMi) : null; s.lo = d ? num(d.targetLo) : null; s.hi = d ? num(d.targetHi) : null;
    s.race = d ? text(d.race, 14) : ""; s.raceDate = d ? text(d.raceDate, 10) : "";
    s.days = (d && Array.isArray(d.days) ? d.days : []).slice(0, 7).map(v => num(v) || 0);
  },
  timeline(ctx) { const list = midnights(ctx.now); if (ctx.state.at) list.push({ at: ctx.state.at + Math.max(OLD, DAY), state: {} }); return list.filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at); },
  render(ctx) {
    const s = ctx.state, f = ctx.family, W = ctx.width - 40, H = ctx.height - 40, has = s.signals.length > 0;
    const old = s.at > 0 && ctx.now - s.at >= OLD;
    const verdict = has ? (s.verdict || "Check signals") : "Waiting";
    const weekText = s.weekMi == null ? "Miles: next sync" : "Week " + mi(s.weekMi) + (s.lo != null && s.hi != null ? " / " + s.lo + "–" + s.hi : "") + " mi";
    const bar = w => { const top = Math.max(s.hi || 0, s.weekMi || 0, 1) * 1.15, share = s.weekMi ? Math.min(s.weekMi / top, 1) : 0;
      return ZStack({ align: "leading", width: w, height: 6 }, Capsule({ fill: TRACK, width: w, height: 6 }), share > 0 ? Capsule({ fill: ACC, width: Math.max(6, share * w), height: 6, privacy: true }) : null); };
    const meta = z => old ? HStack({ spacing: 4, height: z * 1.2, ...LEFT }, second("Synced", z, { fixedSize: true }), Text({ date: s.at, style: "relative", font: z, color: SOFT, lineLimit: 1, ...LEFT })) : second(raceLine(ctx), z, { ...LEFT, minScale: 0.85 });
    const base = { spacing: 0, align: "leading", ...FULL };
    const empty = (z, h) => VStack({ spacing: 4, height: h, ...LEFT, frameAlign: "leading" }, Icon("sun-horizon", { font: 17, style: "duotone", color: "#FFFFFF", fill: ACC, label: "Waiting" }), second("Signals come with the next sync", z, { lineLimit: 2, ...LEFT }));
    const label = z => old ? HStack({ spacing: 4, height: z * 1.2, ...LEFT }, second("Synced", z, { fixedSize: true }), Text({ date: s.at, style: "relative", font: z, color: SOFT, lineLimit: 1, ...LEFT })) : second("Readiness", z, LEFT);
    const smallLabel = old ? second("Old data", 13, LEFT) : second("Readiness", 13, LEFT);
    const mark = (x, z) => Icon(x.good ? "check-circle" : "warning-circle", { font: z, style: "fill", color: x.good ? ACC : CAUTION, label: x.good ? "Good" : "Caution" });

    if (f === "small") {
      // The ring and the verdict, then 1 signal a page.
      const rh = H - 44 - 8 - 24;
      const one = x => HStack({ spacing: 10, height: rh, ...LEFT }, mark(x, 17), VStack({ align: "leading", spacing: 4, ...LEFT }, t(x.name, 13, "semibold", LEFT), second(x.value || "–", 13, { ...LEFT, privacy: true })));
      return glass(VStack(base, HStack({ spacing: 10, height: 44, ...LEFT }, ring(44, s.signals),
          VStack({ align: "leading", spacing: 2, ...LEFT }, smallLabel, t(verdict, 15, "bold", { ...LEFT, minScale: 0.7, privacy: has, accentable: true }))),
        Spacer({ minLength: 8 }),
        has ? List({ id: "signals", spacing: 0 }, s.signals.map(one)) : empty(13, rh + 24)));
    }
    if (f === "medium") {
      // The ring beside the verdict and the race, then the 5 signals as equal columns: good in bold yellow, caution in regular white.
      const colW = Math.floor((W - 4 * 8) / 5);
      const col = x => VStack({ spacing: 4, width: colW, align: "leading" }, t(x.name, 13, x.good ? "bold" : "regular", { ...LEFT, minScale: 0.85, color: x.good ? ACC : CAUTION }), second(x.value || "–", 13, { ...LEFT, minScale: 0.75, privacy: true }));
      return glass(VStack({ ...base, spacing: 2 }, HStack({ spacing: 14, height: 84, ...LEFT }, ring(84, s.signals),
          VStack({ align: "leading", spacing: 0, ...LEFT }, label(15), t(verdict, 28, "semibold", { ...LEFT, minScale: 0.7, privacy: has, accentable: true }), second(raceLine(ctx), 15, { ...LEFT, minScale: 0.85 }))),
        has ? HStack({ spacing: 8, align: "top", ...LEFT, height: 36 }, s.signals.map(col)) : second("Signals come with the next sync", 13, { ...LEFT, height: 36 })));
    }
    // large and extraLarge: the ring and the verdict on top, then 1 row per signal.
    const xl = f === "extraLarge", top = 130, d = 100, cw = W - d - 16;
    const head = HStack({ spacing: 16, align: "center", height: top, ...LEFT }, ring(d, s.signals),
      VStack({ align: "leading", spacing: 0, width: cw },
        second("Readiness", 15, LEFT), t(verdict, 28, "semibold", { ...LEFT, minScale: 0.7, privacy: has, accentable: true }),
        t(s.today ? s.today + " today" : has ? "No plan today" : "Plan: next sync", 15, "regular", { ...LEFT, minScale: 0.8, privacy: !!s.today, padding: { top: 6 } }),
        xl ? null : t(weekText, 13, "semibold", { ...LEFT, minScale: 0.85, privacy: true, padding: { top: 8 } }),
        xl ? null : VStack({ spacing: 0, padding: { top: 4 } }, bar(cw)),
        VStack({ spacing: 0, padding: { top: xl ? 8 : 4 }, ...LEFT }, meta(13))));
    const rh = xl ? 36 : 32;
    const row = x => HStack({ spacing: 10, height: rh, ...LEFT }, mark(x, 17), t(x.name, 15, "semibold", LEFT), t(x.value || "–", 15, "regular", { color: SOFT, fixedSize: true, privacy: true }));
    const rows = has ? VStack({ spacing: 0, ...LEFT }, s.signals.map(row)) : empty(15, rh * 5);
    if (!xl) return glass(VStack({ ...base, spacing: 8 }, head, rows, Spacer({ minLength: 0 })));
    // extraLarge adds the week: 1 bar per day of miles run, from Sunday.
    const first = dayOf(s.weekStart || "", ctx.timeZone), today = dayOf(ctx.now, ctx.timeZone), colW = Math.floor((W - 6 * 4) / 7), bh = 64;
    const peak = Math.max(...s.days, 1);
    const col = i => { const v = s.days[i] || 0, day = isNaN(first) ? NaN : first + i, now = day === today;
      return VStack({ spacing: 4, width: colW }, t(v > 0 ? mi(v) : " ", 13, "semibold", { privacy: true, fixedSize: true }),
        ZStack({ align: "bottom", width: colW, height: bh }, Capsule({ fill: v > 0 ? ACC : now ? "#FFFFFF" : TRACK, width: 10, height: Math.max(10, v / peak * bh), privacy: true })),
        t(isNaN(day) ? "–" : sayDay(day, ctx.locale, { weekday: "narrow" }), 13, now ? "bold" : "regular", { color: now ? "#FFFFFF" : SOFT })); };
    const week = VStack({ spacing: 8, ...LEFT }, t(weekText, 15, "semibold", { ...LEFT, minScale: 0.85, privacy: true }),
      HStack({ spacing: 4, ...LEFT }, Array.from({ length: 7 }, (_, i) => col(i))));
    return glass(VStack({ ...base, spacing: 12 }, head, rows, Spacer({ minLength: 0 }), week));
  },
};
