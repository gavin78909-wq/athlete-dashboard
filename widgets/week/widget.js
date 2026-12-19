// This week: running miles against the week's target range, a bar per day, lift days, runs, longest run and lifts. Glass, like the dashboard.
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
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
const weekOf = (day, firstWeekday = 0) => daysFrom(day - (partsOf(day).weekday - firstWeekday + 7) % 7, 7);

// Glass, like the dashboard: the East River at dusk, blurred, under a dark tint. Green = good, amber = caution.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" }, LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };
const NAVY = "#0B1120", BG = "https://images.unsplash.com/photo-1518391846015-55a9cc003b25?w=700&q=60&auto=format&fit=crop";
const ACC = "#62D28D", INK = "#FFFFFF", GRAY = "#FFFFFFC2", MUTED = "#FFFFFFA6", TRACK = "#FFFFFF24", CAUTION = "#F3BB52", TICK = "#FFFFFF4D";
const FAINT = { color: ACC, opacity: 0.35 };
const WAIT = DAY, OLD = 2 * WAIT + 3600000;
const glass = kid => ZStack({ containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: INK, design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Image(BG, { mode: "fill", ...FULL, blur: 10, label: "East River at dusk" }),
  Rectangle({ fill: { linear: ["#0B1120A6", "#0B1120D9"], from: "top", to: "bottom" }, ...FULL }),
  ZStack({ align: "topLeading", padding: 20, ...FULL }, kid));

const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const num = v => (typeof v === "number" && isFinite(v) ? v : null);
const NF = new Map(), fmt = (n, locale) => { if (!NF.has(locale)) NF.set(locale, new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })); return NF.get(locale).format(Math.round(n * 10) / 10); };
const rad = a => a * Math.PI / 180;

// the 7 days of the data's week, with today marked by the iPhone's own date
const week = ctx => {
  const s = ctx.state, today = dayOf(ctx.now, ctx.timeZone);
  let start = s.weekStart ? dayOf(s.weekStart) : s.days.length ? dayOf(s.days[0].date) : NaN;
  if (isNaN(start)) start = weekOf(today)[0];
  const cols = daysFrom(start, 7).map(day => { const x = s.days.find(e => dayOf(e.date) === day) || { mi: 0, plan: 0, lift: "" }; return { day, mi: x.mi, plan: x.plan, lift: x.lift, today: day === today, ahead: day >= today }; });
  return { cols, past: today > start + 6 };
};
const inRange = s => s.mi !== null && s.lo !== null && s.hi !== null && s.mi >= s.lo && s.mi <= s.hi;
const verdict = (s, loc) => s.mi === null ? "Due soon" : s.lo === null || s.hi === null ? "No goal this week" : s.mi < s.lo ? fmt(s.lo - s.mi, loc) + " mi to go" : s.mi > s.hi ? "Above goal" : "In goal range";
const goalText = (s, loc) => (s.lo === null || s.hi === null ? "No range set" : "Goal " + fmt(s.lo, loc) + "–" + fmt(s.hi, loc) + " mi");

// the HUD ring: miles fill the arc, 2 white marks are the low and high ends of the goal, ticks and dots ring the rim
const milesRing = (d, s, inner) => {
  const lw = Math.max(5, Math.round(d * 0.09)), r = 0.5 - 0.075 - lw / 2 / d;
  const arc = (rr, from, to, paint) => Path({ d: [["M", 0.5 + rr * Math.cos(rad(from)), 0.5 + rr * Math.sin(rad(from))], ["A", 0.5, 0.5, rr, from, to]], width: d, height: d, ...paint });
  const ticks = Path({ d: Array.from({ length: 48 }, (_, i) => { const a = rad(i * 7.5), o = 0.495, n = i % 4 ? 0.465 : 0.445; return [["M", 0.5 + o * Math.cos(a), 0.5 + o * Math.sin(a)], ["L", 0.5 + n * Math.cos(a), 0.5 + n * Math.sin(a)]]; }).flat(), stroke: TICK, lineWidth: 1, width: d, height: d });
  const top = Math.max((s.hi ?? 0) * 1.25, s.mi ?? 0, 1), mi = s.mi ?? 0, share = Math.min(mi / top, 1);
  const at = v => rad(-90 + (v / top) * 360), a = r - lw / d, b = r + lw / d;
  const marks = s.lo !== null && s.hi !== null ? Path({ d: [s.lo, s.hi].flatMap(v => [["M", 0.5 + a * Math.cos(at(v)), 0.5 + a * Math.sin(at(v))], ["L", 0.5 + b * Math.cos(at(v)), 0.5 + b * Math.sin(at(v))]]), stroke: INK, lineWidth: 2, lineCap: "round", width: d, height: d }) : null;
  return ZStack({ width: d, height: d },
    ticks,
    arc(r, 0, 359.9, { stroke: TRACK, lineWidth: lw, lineCap: "round" }),
    mi > 0 ? arc(r, -90, -90 + Math.min(359.9, Math.max(2, share * 360)), { stroke: inRange(s) ? ACC : CAUTION, lineWidth: lw, lineCap: "round", privacy: true }) : null,
    marks, inner);
};

// a HUD scale under the bars: 35 thin ticks, a long one under each day
const scale = w => Path({ d: Array.from({ length: 35 }, (_, j) => { const x = (j + 0.5) / 35; return [["M", x, 0], ["L", x, j % 5 === 2 ? 1 : 0.45]]; }).flat(), stroke: TICK, lineWidth: 1, width: w, height: 6 });

// the motif's second half: a strip of day bars on 1 base line. Green is run, faint green is planned, a dot is a day with none
const bars = (ctx, cols, { w, barH, vals }) => {
  const colW = w / 7, bw = Math.min(Math.round(colW * 0.5), 20), loc = ctx.locale;
  const max = Math.max(1, ...cols.map(c => Math.max(c.mi, c.ahead ? c.plan : 0)));
  const col = c => {
    const run = c.mi > 0, plan = !run && c.ahead && c.plan > 0, v = run ? c.mi : plan ? c.plan : 0;
    return VStack({ spacing: 4, width: colW },
      vals ? Text(v > 0 ? fmt(v, loc) : " ", { font: 13, color: plan ? MUTED : GRAY, lineLimit: 1, height: 16, privacy: true }) : null,
      Icon("barbell", { font: 17, color: GRAY, label: "Lift day", hidden: !c.lift, height: 20 }),
      ZStack({ align: "bottom", width: colW, height: barH }, Capsule({ fill: run ? ACC : plan ? FAINT : c.today ? INK : TRACK, width: bw, height: Math.max(bw, (v / max) * barH), privacy: true })),
      Text(sayDay(c.day, loc, { weekday: "narrow" }), { font: 13, weight: c.today ? "bold" : "regular", color: c.today ? INK : GRAY, lineLimit: 1, height: 16 }));
  };
  return VStack({ spacing: 0, width: w },
    HStack({ spacing: 0, width: w, label: "Miles by day" }, cols.map(col)));
};
const strip = (ctx, cols, o) => VStack({ spacing: 4, width: o.w }, bars(ctx, cols, o), scale(o.w));

const line = (label, value, priv) => HStack({ spacing: 8, height: 18, maxWidth: "infinity" }, second(label, 15, LEFT), t(value, 15, "semibold", { privacy: priv, fixedSize: true }));
const statLines = (s, loc) => VStack({ align: "leading", spacing: 10, maxWidth: "infinity" },
  line("Runs", s.runs === null ? "–" : String(s.runs), false),
  line("Longest", s.longMi === null ? "–" : fmt(s.longMi, loc) + " mi", true),
  line("Lifts", s.lifts === null ? "–" : s.lifts + (s.liftsTarget === null ? "" : " of " + s.liftsTarget), false));
const stat = (label, value, priv) => VStack({ align: "leading", spacing: 2, ...LEFT }, second(label, 13), t(value, 15, "semibold", { privacy: priv }));
const statRow = (s, loc) => HStack({ spacing: 12, maxWidth: "infinity" },
  stat("Runs", s.runs === null ? "–" : String(s.runs), false),
  stat("Longest", s.longMi === null ? "–" : fmt(s.longMi, loc) + " mi", true),
  stat("Lifts", s.lifts === null ? "–" : s.lifts + (s.liftsTarget === null ? "" : " of " + s.liftsTarget), false));

widget = {
  layout: 2,
  initialState: { at: 0, weekStart: "", mi: null, lo: null, hi: null, runs: null, longMi: null, lifts: null, liftsTarget: null, days: [] },
  refreshMinutes: 60,
  // The morning refresh writes data.json, which the iPhone keeps under "data". A run can write less, so each key is tested.
  async load(ctx) {
    const d = storage.get("data", null), o = d && typeof d === "object" ? d : {}, s = ctx.state, at = typeof o.at === "string" ? Date.parse(o.at) : NaN;
    s.at = isNaN(at) ? 0 : at;
    s.weekStart = typeof o.weekStart === "string" ? o.weekStart : "";
    for (const k of ["mi", "lo", "hi", "runs", "longMi", "lifts", "liftsTarget"]) s[k] = num(o[k]);
    s.days = (Array.isArray(o.days) ? o.days : []).filter(x => x && typeof x.date === "string").slice(0, 7)
      .map(x => ({ date: x.date, mi: Math.max(0, num(x.mi) || 0), plan: Math.max(0, num(x.plannedMi) || 0), lift: typeof x.lift === "string" ? x.lift.trim().slice(0, 12) : "" }));
  },
  timeline(ctx) {
    const s = ctx.state, list = midnights(ctx.now);
    if (s.at) list.push({ at: s.at + Math.max(OLD, DAY), state: {} });
    return list.filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at);
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, loc = ctx.locale, W = ctx.width, H = ctx.height, w = W - 40, h = H - 40;
    const { cols, past } = week(ctx), title = past ? "Last week" : "This week";
    const old = s.at > 0 && ctx.now - s.at >= OLD, has = s.mi !== null;
    const label = (z = 15) => second(title, z, { height: z * 1.2, ...LEFT });
    const goalOrAge = z => old ? HStack({ spacing: 4, height: z * 1.2, maxWidth: "infinity" }, second("From", z, { fixedSize: true }), Text({ date: s.at, style: "relative", font: z, color: GRAY, lineLimit: 1, ...LEFT })) : second(goalText(s, loc), z, LEFT);
    const miText = has ? fmt(s.mi, loc) : "–";
    const tone = inRange(s) ? ACC : has && s.lo !== null ? CAUTION : GRAY;
    const verdictT = z => t(verdict(s, loc), z, "semibold", { color: tone, privacy: has, ...LEFT });
    const inner = z => VStack({ spacing: 6 }, t(miText, z, "semibold", { accentable: true, contentTransition: "numericText", privacy: has }), second("mi", 15));

    if (f === "small") {
      const d = h - 22;
      return glass(VStack({ align: "leading", spacing: 4, ...FULL },
        old ? second("Old · " + title, 13, { height: 18, ...LEFT }) : label(15),
        HStack({ spacing: 0, maxWidth: "infinity", maxHeight: "infinity" }, milesRing(d, s, inner(20)), Spacer({ minLength: 0 }))));
    }
    if (f === "medium") {
      const left = 128, bw = w - left - 16, barH = Math.max(30, h - 74);
      return glass(HStack({ align: "top", spacing: 16, ...FULL },
        VStack({ align: "leading", spacing: 0, width: left, maxHeight: "infinity" },
          label(15),
          t(has ? miText + " mi" : "–", 28, "semibold", { accentable: true, contentTransition: "numericText", privacy: has, height: 34, ...LEFT }),
          Spacer({ minLength: 4 }),
          t(!has || s.lo === null || s.hi === null ? verdict(s, loc) : (s.mi < s.lo ? fmt(s.lo - s.mi, loc) + " mi to " : s.mi > s.hi ? "Above " : "In ") + fmt(s.lo, loc) + "–" + fmt(s.hi, loc) + " mi", 13, "semibold", { color: tone, privacy: has, ...LEFT }),
          Spacer({ minLength: 4, maxHeight: 4 }),
          second(old ? "Data is old" : s.longMi === null ? "No long run yet" : "Long run " + fmt(s.longMi, loc) + " mi", 13, { privacy: !old && s.longMi !== null, ...LEFT }),
          Spacer({ minLength: 4, maxHeight: 4 }),
          second((s.runs ?? 0) + " runs · " + (s.lifts ?? 0) + "/" + (s.liftsTarget ?? 0) + " lifts", 13, LEFT)),
        strip(ctx, cols, { w: bw, barH })));
    }
    if (f === "extraWide") {
      const half = (w - 32) / 2, d = 128, barH = Math.max(60, h - 78);
      return glass(HStack({ align: "top", spacing: 32, ...FULL },
        VStack({ align: "leading", spacing: 0, width: half, maxHeight: "infinity" },
          HStack({ spacing: 16, align: "center" }, milesRing(d, s, inner(28)), VStack({ align: "leading", spacing: 6, maxWidth: "infinity" }, label(15), verdictT(17), goalOrAge(15))),
          Spacer({ minLength: 16 }), statLines(s, loc)),
        VStack({ spacing: 0, width: half, maxHeight: "infinity" }, Spacer({ minLength: 0 }), strip(ctx, cols, { w: half, barH, vals: true }))));
    }
    const xl = f === "extraLarge", d = xl ? 150 : 112, barH = Math.max(50, h - d - 16 - 78 - 16 - (xl ? 70 : 40));
    return glass(VStack({ align: "leading", spacing: 0, ...FULL },
      HStack({ spacing: 16, align: "center" }, milesRing(d, s, inner(28)),
        VStack({ align: "leading", spacing: 6, maxWidth: "infinity" }, label(15), verdictT(17), goalOrAge(15))),
      Spacer({ minLength: 16 }),
      strip(ctx, cols, { w, barH, vals: true }),
      Spacer({ minLength: 16 }),
      xl ? statLines(s, loc) : statRow(s, loc)));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => {
      const s = ctx.state, hi = s.hi ?? 0;
      return hi > 0 && s.mi !== null ? Gauge({ value: Math.min(s.mi, hi), min: 0, max: hi, label: "mi", valueLabel: String(Math.round(s.mi)), style: "circularCapacity", privacy: true })
        : VStack({ spacing: 0 }, Icon("person-simple-run", { font: 17, label: "Running" }), Text(s.mi === null ? "–" : String(Math.round(s.mi)), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: s.mi !== null }));
    },
    rectangular: ctx => {
      const s = ctx.state, loc = ctx.locale;
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text("This week", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(s.mi === null ? "Miles come each morning" : fmt(s.mi, loc) + " mi" + (s.lo === null ? "" : " of " + fmt(s.lo, loc) + "–" + fmt(s.hi, loc)), { font: 15, lineLimit: 1, minScale: 0.6, privacy: s.mi !== null }),
        Text((s.runs ?? 0) + " runs · " + (s.lifts ?? 0) + " lifts", { font: 15, color: "secondary", lineLimit: 1 }));
    },
    inline: ctx => Text(ctx.state.mi === null ? "Week miles soon" : fmt(ctx.state.mi, ctx.locale) + " mi this week", { lineLimit: 1, privacy: ctx.state.mi !== null }),
  },
};
