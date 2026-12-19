// Race countdown: days to the goal race, this week's phase of the plan, and the 10-week block. Glass and HUD, like the dashboard.
const RACE = { short: "Febapple 50", date: "2027-02-20", start: "7:00 AM", place: "South Mountain, NJ", distanceMi: 50 };   // EXAMPLE race (public facts): in setup, replace with the athlete's goal race. Used only until the first data arrives
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o });
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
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
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// Glass, like the dashboard: the East River at dusk, blurred, under a dark tint. Green = good, amber = caution.
const NAVY = "#0B1120", BG = "https://images.unsplash.com/photo-1518391846015-55a9cc003b25?w=700&q=60&auto=format&fit=crop";
const { t, second } = system({ ground: NAVY, well: "#FFFFFF14", ink: "#FFFFFF", gray: "#FFFFFFC2", accent: "#62D28D", muted: "#FFFFFFA6" });
const ACC = "#62D28D", SOFT = "#FFFFFFC2", TRACK = "#FFFFFF24", CAUTION = "#F3BB52", INK = "#FFFFFF", MUTED = "#FFFFFFA6";
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
// The glass shell: photo, tint, then the content with 20 pt margins.
const glass = kid => ZStack({ containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: "#FFFFFF", design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Image(BG, { mode: "fill", ...FULL, blur: 10, label: "East River at dusk" }),
  Rectangle({ fill: { linear: ["#0B1120A6", "#0B1120D9"], from: "top", to: "bottom" }, ...FULL }),
  ZStack({ align: "topLeading", padding: 20, ...FULL }, kid));

const str = v => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = v => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);
const short = (day, locale) => sayDay(day, locale, { month: "short", day: "numeric" });
const longText = l => (!l ? "" : /^\d/.test(l) ? "long " + l.replace(/\s*mi$/, "") : l.length <= 12 ? l : "Race day");

// Everything the views need, worked out on the device from today's date. The current week comes from the start dates, not the order.
const info = ctx => {
  const d = ctx.state.data && typeof ctx.state.data === "object" ? ctx.state.data : {};
  const date = str(d.date) && !isNaN(dayOf(d.date)) ? d.date : RACE.date, raceDay = dayOf(date), today = dayOf(ctx.now, ctx.timeZone), n = raceDay - today;
  const weeks = (Array.isArray(d.weeks) ? d.weeks : []).filter(w => w && typeof w === "object" && !isNaN(dayOf(w.start))).map(w => ({ day: dayOf(w.start), phase: str(w.phase) || "Plan", target: str(w.target) || "", long: str(w.long) || "" })).sort((a, b) => a.day - b.day);
  let cur = -1; weeks.forEach((w, k) => { if (w.day <= today) cur = k; });
  if (n < 0) cur = weeks.length;
  // The week that needs the person comes first; weeks already run go to the end.
  const order = weeks.map((w, k) => ({ ...w, k, now: k === cur, past: k < cur })).sort((a, b) => (a.past - b.past) || (a.day - b.day));
  const at = typeof d.at === "string" ? Date.parse(d.at) : NaN, first = weeks.length ? weeks[0].day : raceDay - 70;
  return { n, raceDay, weeks, cur, order, share: Math.min(1, Math.max(0, (today - first) / Math.max(1, raceDay - first))),
    stale: at > 0 && ctx.now - at > 26 * 3600000 ? short(dayOf(at, ctx.timeZone), ctx.locale) : null,
    short: str(d.short) || RACE.short, start: str(d.start) || RACE.start, place: str(d.place) || RACE.place, focus: str(d.focus), dist: num(d.distanceMi) || RACE.distanceMi, longest: num(d.longestMi) };
};
const listTitle = (i, normal) => (!i.stale ? normal : normal.length <= 11 ? i.stale : "Plan of " + i.stale);
const hot = i => i.n >= 0 && i.n <= 7;   // race week: amber, as the dashboard marks what needs attention

// The motif: a HUD ring. Its arc is how much of the 10-week block is behind you, the tick scale rims it, the days left sit inside.
const ring = (i, d) => {
  const lw = Math.max(5, Math.round(d * 0.08)), r = 0.5 - 0.075 - lw / 2 / d, rad = a => a * Math.PI / 180;
  const arc = (rr, from, to, paint) => Path({ d: [["M", 0.5 + rr * Math.cos(rad(from)), 0.5 + rr * Math.sin(rad(from))], ["A", 0.5, 0.5, rr, from, to]], width: d, height: d, ...paint });
  const ticks = Path({ d: Array.from({ length: 48 }, (_, k) => { const a = rad(k * 7.5), o = 0.495, n = k % 4 ? 0.465 : 0.445; return [["M", 0.5 + o * Math.cos(a), 0.5 + o * Math.sin(a)], ["L", 0.5 + n * Math.cos(a), 0.5 + n * Math.sin(a)]]; }).flat(), stroke: "#FFFFFF4D", lineWidth: 1, width: d, height: d });
  return ZStack({ width: d, height: d },
    ticks,
    arc(r, 0, 359.9, { stroke: TRACK, lineWidth: lw, lineCap: "round" }),
    i.share > 0 ? arc(r, -90, -90 + 359.9 * i.share, { stroke: hot(i) ? CAUTION : ACC, lineWidth: lw, lineCap: "round", label: "Share of the training block done" }) : null,
    VStack({ spacing: 0 },
      Text(i.n > 0 ? String(i.n) : i.n === 0 ? "Go" : "Done", { font: 34, weight: "semibold", color: INK, lineLimit: 1, minScale: 0.6, contentTransition: "numericText", accentable: true }),
      Text(i.n === 1 ? "day" : i.n > 1 ? "days" : i.n === 0 ? "today" : "run", { font: 15, color: SOFT, lineLimit: 1 })));
};

// The HUD tick scale of the 10 weeks: height is the mileage target, green is this week.
const bars = (i, h) => HStack({ align: "bottom", spacing: 4, height: h, maxWidth: "infinity" }, (() => {
  const mid = s => { const m = String(s || "").match(/\d+(\.\d+)?/g); return m ? m.reduce((a, b) => a + +b, 0) / m.length : 0; }, max = Math.max(1, ...i.weeks.map(w => mid(w.target)));
  return i.weeks.map((w, k) => Capsule({ fill: k === i.cur ? ACC : INK, opacity: k === i.cur ? 1 : k < i.cur ? 0.25 : 0.55, maxWidth: "infinity", height: Math.max(4, Math.round(mid(w.target) / max * h)), label: k === i.cur ? "This week" : k < i.cur ? "Past week" : "Week to come" }));
})());

// A week: when, its phase, the mileage target and the long run.
const whenOf = (w, ctx) => (w.now ? "Now" : short(w.day, ctx.locale));
const ink = w => (w.now ? ACC : w.past ? MUTED : INK);
const row2 = (w, ctx, h) => VStack({ align: "leading", spacing: 4, height: h, maxWidth: "infinity", frameAlign: "leading" },
  t(whenOf(w, ctx) + " · " + w.phase, 13, "semibold", { color: ink(w), ...LEFT }),
  second([w.target, /^\d/.test(w.long) ? longText(w.long) : ""].filter(Boolean).join(" · "), 13, { color: w.past ? MUTED : SOFT, ...LEFT }));
// Small: the phase over its target, with a green pin on this week.
const rowS = (w, ctx, h) => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  VStack({ align: "leading", spacing: 4, ...LEFT },
    t(w.phase, 13, "semibold", { color: w.past ? MUTED : INK, ...LEFT }),
    second(w.target, 13, { color: w.past ? MUTED : SOFT, ...LEFT })),
  Circle({ fill: ACC, width: 8, height: 8, hidden: !w.now, label: "This week" }));
const row1 = (w, ctx, h) => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  t(whenOf(w, ctx), 13, "semibold", { color: ink(w), width: 48, frameAlign: "leading" }),
  t(w.phase, 13, w.now ? "semibold" : "regular", { color: ink(w), width: 72, frameAlign: "leading" }),
  second(w.target, 13, { color: w.past ? MUTED : SOFT, width: 64, frameAlign: "leading" }),
  second(longText(w.long), 13, { color: w.past ? MUTED : SOFT, maxWidth: "infinity", frameAlign: "trailing" }));
const weekList = (i, ctx, title, row, h, font = 17, hh = 32) => i.order.length
  ? List({ id: "weeks", spacing: 0 }, hh ? Header({ height: hh }, t(listTitle(i, title), font, "semibold", { minScale: 0.85, ...LEFT, maxHeight: "infinity", frameAlign: "topLeading" })) : null, i.order.map(w => row(w, ctx, h)))
  : VStack({ ...FULL, align: "leading", spacing: 4 }, t(listTitle(i, title), font, "semibold", { minScale: 0.7 }), second("Plan comes each morning", 13, { lineLimit: 3 }));

const head = (i, ctx, h) => HStack({ align: "top", spacing: 16, height: h, maxWidth: "infinity" },
  ring(i, h),
  VStack({ align: "leading", spacing: 6, ...LEFT, maxHeight: "infinity" },
    t(i.short, 15, "semibold"),
    second(short(i.raceDay, ctx.locale) + " · " + i.start, 15),
    Spacer({ minLength: 4 }),
    i.weeks.length ? bars(i, 36) : null));
const focus = (i, h) => second(i.n >= 0 && i.focus ? i.focus : i.n < 0 ? "Race run. Rest and recover." : "", 13, { lineLimit: 2, height: h, ...LEFT, frameAlign: "topLeading" });
const facts = (i, w) => VStack({ align: "leading", spacing: 6, maxWidth: "infinity", height: 54 },
  t(i.place, 15, "semibold", { minScale: 0.9, ...LEFT }),
  HStack({ spacing: 8 }, second("Longest run so far", 13), Spacer({ minLength: 0 }), second(i.longest ? i.longest + " of " + i.dist + " mi" : "Not logged yet", 13)),
  ZStack({ align: "leading", height: 6, maxWidth: "infinity", clip: "capsule" }, Capsule({ fill: TRACK, maxWidth: "infinity", height: 6 }),
    Capsule({ fill: ACC, width: Math.max(6, Math.round(w * Math.min(1, (i.longest || 0) / i.dist))), height: 6, frameAlign: "leading", label: "Longest run against race distance" })));

widget = {
  layout: 2,
  initialState: { data: null },
  refreshMinutes: 60,
  async load(ctx) { const d = storage.get("data", null); if (d && typeof d === "object") ctx.state.data = d; },
  timeline(ctx) { return midnights(ctx.now); },
  relevantNow(ctx) { const n = info(ctx).n; return n >= 0 && n <= 6; },
  render(ctx) {
    const f = ctx.family, i = info(ctx), col = { align: "leading", spacing: 0, ...FULL };
    if (f === "small") return glass(VStack(col,
      second(i.stale ? "Plan of " + i.stale : i.short + " in", 13),
      t(i.n > 0 ? count(i.n, "day") : i.n === 0 ? "Race day" : "Done", 28, "semibold", { color: hot(i) ? CAUTION : INK, minScale: 0.8, contentTransition: "numericText", accentable: true, ...LEFT }),
      Spacer({ minLength: 4, maxHeight: 4 }),
      i.weeks.length ? bars(i, 8) : null,
      Spacer({ minLength: 4, maxHeight: 4 }),
      weekList(i, ctx, "Plan", rowS, 36, 15, 0)));
    if (f === "medium") return glass(HStack({ align: "center", spacing: 16, ...FULL },
      ring(i, 88),
      VStack(col, weekList(i, ctx, i.short, row2, (ctx.height - 40 - 28) / 2, 15, 28))));
    if (f === "extraWide") return glass(HStack({ align: "top", spacing: 32, ...FULL },
      VStack(col, head(i, ctx, 96), Spacer({ minLength: 12, maxHeight: 12 }), focus(i, 38), Spacer({ minLength: 12 }), facts(i, (ctx.width - 72) / 2)),
      VStack(col, weekList(i, ctx, "10-week block", row2, (ctx.height - 40 - 32) / 6 - 0.5))));
    const top = [head(i, ctx, 96), Spacer({ minLength: 12, maxHeight: 12 }), focus(i, 38), Spacer({ minLength: 8, maxHeight: 8 })];
    if (f !== "extraLarge") return glass(VStack(col, ...top, weekList(i, ctx, "10-week block", row1, (ctx.height - 40 - 96 - 12 - 38 - 8 - 32) / 4)));
    return glass(VStack(col, ...top, facts(i, ctx.width - 40), Spacer({ minLength: 16, maxHeight: 16 }), weekList(i, ctx, "10-week block", row1, (ctx.height - 40 - 96 - 12 - 38 - 8 - 70 - 32) / 6 - 0.5)));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const n = info(ctx).n; return VStack({ spacing: 0 }, Text("Race", { font: 13, color: "secondary" }), Text(n > 0 ? String(n) : n === 0 ? "Today" : "Done", { font: 20, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const i = info(ctx), w = i.order.find(x => x.now);
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text(i.short, { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(i.n > 0 ? count(i.n, "day") + " to go" : i.n === 0 ? "Race day" : "Race done", { font: 15, lineLimit: 1, minScale: 0.6 }),
        Text(w ? w.phase + " · " + w.target : "Plan comes each morning", { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => { const i = info(ctx); return Text(i.n > 0 ? i.short + " in " + count(i.n, "day") : i.n === 0 ? i.short + " today" : i.short + " done"); },
  },
};
