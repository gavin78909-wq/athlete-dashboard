// Lifting: the latest strength session and lifts this week, from the daily dashboard refresh (data.json).
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o });
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
// Glass, like the dashboard: the East River at dusk, blurred, under a dark tint. Green = done, amber = needs a look.
const NAVY = "#0B1120", BG = "https://images.unsplash.com/photo-1518391846015-55a9cc003b25?w=700&q=60&auto=format&fit=crop";
const { t, second } = system({ ground: NAVY, well: "#FFFFFF14", ink: "#FFFFFF", gray: "#FFFFFFC2", accent: "#62D28D", muted: "#FFFFFFA6" });
const ACC = "#62D28D", SOFT = "#FFFFFFC2", TRACK = "#FFFFFF24", CAUTION = "#F3BB52", Y = ACC, EMPTY = TRACK;
// The glass shell: photo, tint, then the content with 20 pt margins.
const glass = kid => ZStack({ containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: "#FFFFFF", design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Image(BG, { mode: "fill", ...FULL, blur: 10, label: "East River at dusk" }),
  Rectangle({ fill: { linear: ["#0B1120A6", "#0B1120D9"], from: "top", to: "bottom" }, ...FULL }),
  ZStack({ align: "topLeading", padding: 20, ...FULL }, kid));
// The HUD ring of the dashboard: a tick scale, a dotted inner ring, and 1 segment per lift of the target, green when lifted.
const ring = (d, marks, inner) => {
  const lw = Math.max(5, Math.round(d * 0.1)), r = 0.5 - 0.075 - lw / 2 / d, gap = 8 + lw * 40 / d, rad = a => a * Math.PI / 180;
  const arc = (rr, from, to, paint) => Path({ d: [["M", 0.5 + rr * Math.cos(rad(from)), 0.5 + rr * Math.sin(rad(from))], ["A", 0.5, 0.5, rr, from, to]], width: d, height: d, ...paint });
  const ticks = d >= 60 ? Path({ d: Array.from({ length: 48 }, (_, i) => { const a = rad(i * 7.5), o = 0.495, n = i % 4 ? 0.465 : 0.445; return [["M", 0.5 + o * Math.cos(a), 0.5 + o * Math.sin(a)], ["L", 0.5 + n * Math.cos(a), 0.5 + n * Math.sin(a)]]; }).flat(), stroke: "#FFFFFF4D", lineWidth: 1, width: d, height: d }) : null;
  const dots = d >= 60 ? arc(r - lw / d - 0.04, 0, 359.9, { stroke: "#FFFFFF40", lineWidth: 1.5, dash: [1, 5], lineCap: "round" }) : null;
  return ZStack({ width: d, height: d },
    ticks, dots,
    arc(r, 0, 359.9, { stroke: TRACK, lineWidth: lw, lineCap: "round" }),
    marks.length ? ZStack({ width: d, height: d, label: "Lifts this week" }, marks.map((x, i) => { const step = 360 / marks.length, from = -90 + i * step + gap / 2; return x ? arc(r, from, from + step - gap, { stroke: ACC, lineWidth: lw, lineCap: "round" }) : null; })) : null,
    inner);
};
// a HUD scale under the bar: a short tick every 6 pt, every 4th longer, as 1 Path
const ruler = w => { const n = Math.min(60, Math.floor(w / 6)); return Path({ d: Array.from({ length: n }, (_, i) => { const x = 0.002 + i * 0.996 / (n - 1); return [["M", x, 0], ["L", x, i % 4 ? 0.5 : 1]]; }).flat(), stroke: "#FFFFFF4D", lineWidth: 1, width: w, height: 8 }); };

const DAY = 86400000, WAIT = DAY, OLD = 2 * WAIT + 3600000, LEFT = { maxWidth: "infinity", frameAlign: "leading" };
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
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysUntil = (when, now, zone) => dayOf(when, zone) - dayOf(now, zone);
const sayIn = n => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? "in " + n + " days" : -n + " days ago");
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

const text = v => (typeof v === "string" ? v.trim() : "");
const num = v => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);
const arr = v => (Array.isArray(v) ? v : []);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// how long ago the session was, worked out on the device
const ago = ctx => { const s = ctx.state; if (!s.date) return ""; const n = daysUntil(s.date, ctx.now, ctx.timeZone); return isNaN(n) ? "" : cap(sayIn(Math.min(n, 0))); };
const stats = ctx => { const s = ctx.state, f = new Intl.NumberFormat(ctx.locale); return [s.sets != null && count(s.sets, "set"), s.reps != null && count(s.reps, "rep"), s.vol != null && f.format(s.vol) + " lb"].filter(Boolean).join(" · "); };
const weekMid = s => (s.target ? s.week + " of " + s.target + " this week" : count(s.week, "lift") + " this week");
const weekLong = s => (s.target ? s.week + " of " + s.target + " lifts this week" : count(s.week, "lift") + " this week");
const shortDate = (ctx, d) => { const day = dayOf(d, ctx.timeZone); if (isNaN(day)) return ""; const same = partsOf(day).year === partsOf(dayOf(ctx.now, ctx.timeZone)).year; return sayDay(day, ctx.locale, same ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }); };

// the motif: a bar loaded with 1 plate per lift of the weekly target, yellow when lifted
const barbell = (s, h, w) => { const n = Math.min(Math.max(s.target || 0, s.week, 1), 8), pw = Math.round(h * 0.4), gap = Math.max(3, Math.round(h / 8));
  const bw = w || 18 + n * (pw + gap);
  return ZStack({ align: "leading", width: bw, height: h, label: s.target && s.week >= s.target ? "Weekly target met" : "Plates for lifts this week" },
    Capsule({ fill: EMPTY, height: Math.max(4, Math.round(h / 6)), width: bw }),
    HStack({ spacing: gap, padding: { leading: 8 } }, Array.from({ length: n }, (_, i) => Capsule({ fill: i < s.week ? Y : EMPTY, width: pw, height: i % 2 ? h * 0.8 : h })))); };

widget = {
  layout: 2,
  initialState: { at: 0, date: "", name: "", sets: null, reps: null, vol: null, ex: [], week: 0, target: 0, top: [] },
  refreshMinutes: 60,
  async load(ctx) {
    const d = storage.get("data", null), o = d && typeof d === "object" ? d : {}, s = ctx.state, at = typeof o.at === "string" ? Date.parse(o.at) : NaN;
    s.at = isNaN(at) ? 0 : at; s.date = text(o.date); s.name = text(o.name);
    s.sets = num(o.sets); s.reps = num(o.reps); s.vol = num(o.volumeLb);
    s.week = num(o.weekLifts) || 0; s.target = num(o.weekTarget) || 0;
    s.ex = arr(o.exercises).filter(e => e && text(e.name)).slice(0, 8).map(e => ({ name: text(e.name), best: text(e.best) }));
    s.top = arr(o.top).filter(e => e && text(e.name)).slice(0, 8).map(e => ({ name: text(e.name), e1rm: num(e.e1rm), best: text(e.best), date: text(e.date) }));
  },
  timeline(ctx) { const s = ctx.state; return [...midnights(ctx.now), ...(s.at ? [{ at: s.at + Math.max(OLD, DAY), state: {} }] : [])].filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at); },
  render(ctx) { return glass(widget.body(ctx)); },
  body(ctx) {
    const s = ctx.state, f = ctx.family, H = ctx.height;
    const base = { spacing: 0, align: "leading", ...FULL };
    const old = s.at > 0 && ctx.now - s.at >= OLD;
    const name = s.name || "No lift yet", when = ago(ctx) || "Soon";
    const age = z => second("Data of " + shortDate(ctx, s.at), z, { ...LEFT, height: z * 1.2, color: CAUTION });
    const statLine = z => (old ? age(z) : second(stats(ctx) || "Sets and volume come with it", z, { ...LEFT, height: z * 1.2 }));
    const items = [...s.ex.map(e => ({ k: "ex", ...e })), ...s.top.map(e => ({ k: "top", ...e }))];
    const val = e => (e.e1rm != null ? e.e1rm + " lb" : "–");
    const sub = (e, small) => [e.best, small ? "" : shortDate(ctx, e.date)].filter(Boolean).join(" · ");

    // a row of 2 lines: an exercise of the session with its best set, or a best lift with its est. 1RM
    const lines = (a, b, z) => VStack({ align: "leading", spacing: z > 13 ? 6 : 4, ...LEFT }, a, b);
    const row = (e, h, z) => HStack({ spacing: 12, height: h, ...LEFT },
      e.k === "sum" ? lines(t(name + " · " + when, z, "semibold", LEFT), old ? age(z) : second(stats(ctx) || "Sets and volume come with it", z, LEFT), z)
      : e.k === "ex" ? [lines(t(e.name, z, "semibold", LEFT), second("Best set", z, LEFT), z), t(e.best || "–", z, "semibold", { color: Y, fixedSize: true, monospacedDigit: true })]
      : [lines(t(e.name, z, "semibold", LEFT), second("est. 1RM · " + sub(e), z, LEFT), z), t(val(e), z, "semibold", { color: Y, fixedSize: true, monospacedDigit: true })]);
    const none = VStack({ spacing: 8, ...FULL }, Icon("barbell", { font: 34, style: "duotone", color: SOFT, fill: Y }), second("No lifts yet", 15));
    const list = (head, rows, h, z) => (rows.length ? List({ id: "lifts", spacing: 0 }, head, rows.map(e => row(e, h, z))) : none);

    if (f === "small") {
      // 1 card a page: the session first, then each exercise, then each best lift
      const card = e => VStack({ align: "leading", spacing: 0, height: 88, ...LEFT },
        e.k === "sum" ? [t(name, 28, "semibold", { minScale: 0.6, accentable: true, ...LEFT }), old ? age(13) : second(when, 13, LEFT), Spacer({ minLength: 6 }),
            HStack({ spacing: 8, ...LEFT }, barbell(s, 18), t(s.target ? s.week + " of " + s.target : String(s.week), 15, "semibold", LEFT)), second("lifts this week", 13, { ...LEFT, padding: { top: 4 } })]
        : e.k === "ex" ? [t(e.name, 13, "semibold", { lineLimit: 2, ...LEFT }), Spacer({ minLength: 4 }), second("Best set", 13, LEFT), t(e.best || "–", 13, "semibold", { color: Y, ...LEFT })]
        : [t(e.name, 13, "semibold", { lineLimit: 2, ...LEFT }), Spacer({ minLength: 4 }), HStack({ spacing: 4, ...LEFT }, t(val(e), 13, "semibold", { color: Y, fixedSize: true }), second("est. 1RM", 13, LEFT)), second(sub(e, true) || "–", 13, LEFT)]);
      return VStack({ ...base },
        List({ id: "lifts", spacing: 0 }, Header({ height: 32 }, t("Lifting", 15, "semibold", { minScale: 0.9, ...LEFT })), [{ k: "sum" }, ...items].map(card)));
    }

    if (f === "medium") return VStack({ ...base },
      list(Header({ height: 32, spacing: 8 }, barbell(s, 18), t(weekMid(s), 13, "semibold", { minScale: 0.9, ...LEFT })), [{ k: "sum" }, ...items], Math.floor((H - 72) / 2), 13));

    const hero = VStack({ align: "leading", spacing: 2, ...LEFT },
      HStack({ align: "top", spacing: 12, ...LEFT },
        VStack({ align: "leading", spacing: 2, ...LEFT }, second(when, 15, { ...LEFT, height: 18 }), t(name, 34, "semibold", { minScale: 0.7, accentable: true, ...LEFT, height: 41 })),
        f === "large" ? VStack({ align: "trailing", spacing: 6 }, barbell(s, 22), t(weekMid(s), 13, "semibold", { fixedSize: true })) : null),
      statLine(15));
    // this week: the HUD ring holds the count, the loaded bar and its tick scale beside it
    const plates = Math.min(Math.max(s.target || 0, s.week, 1), 8);
    const weekBlock = (d, w) => HStack({ spacing: 16, ...LEFT },
      ring(d, Array.from({ length: plates }, (_, i) => i < s.week), t(String(s.week), 28, "semibold", { contentTransition: "numericText" })),
      VStack({ align: "leading", spacing: 6, ...LEFT }, t(weekLong(s), 17, "semibold", { ...LEFT, height: 21 }), barbell(s, 26, w), ruler(w)));
    const head = Header({ height: 32 }, t("Best sets & lifts", 17, "semibold", { minScale: 0.8, ...LEFT }));

    if (f === "large") { const room = H - 40 - 79 - 8 - 32, n = Math.max(1, Math.floor(room / 48));
      return VStack({ ...base }, hero, Spacer({ minLength: 8, maxHeight: 8 }), list(head, items, Math.floor(room / n), 13)); }

    if (f === "extraWide") { const room = H - 40 - 32, n = Math.max(1, Math.floor(room / 60));
      return HStack({ ...base, align: "top", spacing: 32 },
        VStack({ align: "leading", spacing: 0, ...FULL }, hero, Spacer(), weekBlock(96, Math.floor((ctx.width - 72) / 2) - 112)),
        VStack({ spacing: 0, ...FULL }, list(head, items, Math.floor(room / n), 15))); }

    // extraLarge: the session, then this week's bar from edge to edge, then the rows
    const room = H - 40 - 79 - 16 - 88 - 16 - 32, n = Math.max(1, Math.floor(room / 56));
    return VStack({ ...base }, hero, Spacer({ minLength: 16, maxHeight: 16 }), weekBlock(88, ctx.width - 40 - 104), Spacer({ minLength: 16, maxHeight: 16 }),
      list(head, items, Math.floor(room / n), 15));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const s = ctx.state, g = Math.max(s.target || 1, 1); return Gauge({ value: Math.min(s.week, g), min: 0, max: g, valueLabel: String(s.week), label: "Lifts", style: "circularCapacity" }); },
    rectangular: ctx => { const s = ctx.state; return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text("Lifting", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(s.name ? s.name + " · " + (ago(ctx) || "") : "No lift yet", { font: 15, lineLimit: 1, minScale: 0.6 }),
      Text(weekLong(s), { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => Text(ctx.state.name ? "Lifted " + (ago(ctx) || "").toLowerCase() : "Lifting: no lift yet", { lineLimit: 1 }),
  },
};
