// Today's plan: the day's workout beside a HUD ring of the day's checklist, and a daily checklist that starts fresh each morning.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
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
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// Glass, like the dashboard: the East River at dusk, blurred, under a dark tint. Green = done, amber = needs attention.
const NAVY = "#0B1120", BG = "https://images.unsplash.com/photo-1518391846015-55a9cc003b25?w=700&q=60&auto=format&fit=crop";
const ACC = "#62D28D", CAUTION = "#F3BB52", TRACK = "#FFFFFF24";
const INK = "#FFFFFF", GRAY = "#FFFFFFC2", MUTED = "#FFFFFFA6";
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
// The glass shell: photo, tint, then the content with 20 pt margins.
const glass = kid => ZStack({ containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: INK, design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Image(BG, { mode: "fill", ...FULL, blur: 10, label: "East River at dusk" }),
  Rectangle({ fill: { linear: ["#0B1120A6", "#0B1120D9"], from: "top", to: "bottom" }, ...FULL }),
  ZStack({ align: "topLeading", padding: 20, ...FULL }, kid));
// The HUD ring: 1 segment per checklist item, green when done, on a track, with a tick scale and a dotted inner ring.
const ring = (d, items, got, inner) => {
  const lw = Math.max(5, Math.round(d * 0.1)), r = 0.5 - 0.075 - lw / 2 / d, gap = 8 + lw * 40 / d, rad = a => a * Math.PI / 180;
  const arc = (rr, from, to, paint) => Path({ d: [["M", 0.5 + rr * Math.cos(rad(from)), 0.5 + rr * Math.sin(rad(from))], ["A", 0.5, 0.5, rr, from, to]], width: d, height: d, ...paint });
  const scale = d >= 60 ? Path({ d: Array.from({ length: 48 }, (_, i) => { const a = rad(i * 7.5), o = 0.495, n = i % 4 ? 0.465 : 0.445; return [["M", 0.5 + o * Math.cos(a), 0.5 + o * Math.sin(a)], ["L", 0.5 + n * Math.cos(a), 0.5 + n * Math.sin(a)]]; }).flat(), stroke: "#FFFFFF4D", lineWidth: 1, width: d, height: d }) : null;
  const dots = d >= 60 ? arc(r - lw / d - 0.04, 0, 359.9, { stroke: "#FFFFFF40", lineWidth: 1.5, dash: [1, 5], lineCap: "round" }) : null;
  const step = 360 / items.length;
  return ZStack({ width: d, height: d },
    scale, dots,
    ZStack({ width: d, height: d, label: "Checklist progress" },
      items.map((it, i) => { const from = -90 + i * step + gap / 2; return arc(r, from, from + step - gap, { stroke: got.includes(it.id) ? ACC : TRACK, lineWidth: lw, lineCap: "round" }); })),
    inner);
};

const num = (n, locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
const fits = (s, font, w) => s.length * font * 0.62 <= w;
// The extra work as a short list that fits the room: "abs, sauna +3".
const shortList = (text, font, w) => {
  const parts = String(text).replace(/\.$/, "").split(/,\s*/);
  for (let n = parts.length; n > 1; n--) { const s = parts.slice(0, n).join(", ") + (n < parts.length ? " +" + (parts.length - n) : ""); if (fits(s, font, w)) return s; }
  return parts[0];
};

const todayOf = ctx => dayOf(ctx.now, ctx.timeZone);
const plan = ctx => ctx.state.plan || null;
// The checklist of the day, from the data. Each item: id, title, line, private.
const itemsOf = (ctx, font, w, named = false) => {
  const p = plan(ctx) || {}, rest = p.kind === "rest";
  const items = [];
  const detail = p.detail ? String(p.detail).replace(/\.$/, "") : "";
  const shortDetail = detail.split(" (")[0];
  items.push({ id: "workout", title: rest ? "Rest day" : named && p.title ? String(p.title) : "Today's workout", short: rest ? "Rest day" : "Workout", line: p.title ? (fits(detail, font, w) ? detail : shortDetail || (rest ? "Take it easy" : "")) : "Comes about 8:40" });
  if (p.extra) {
    const m = String(p.extra).match(/^([^:]{1,24}):\s*(.+)$/);
    items.push({ id: "extra", title: m ? m[1] : "Extra work", short: m && m[1].length <= 9 ? m[1] : "Extra", line: shortList(m ? m[2] : p.extra, font, w) });
  }
  const goalH = p.sleepGoalH ?? 7;
  items.push({ id: "sleep", title: "Sleep " + goalH + " h or more", short: "Sleep", line: p.sleepH != null ? "Last night " + (Math.round(p.sleepH * 10) / 10).toLocaleString(ctx.locale) + " h" : "Last night –", private: true, warn: p.sleepH != null && p.sleepH < goalH });
  const goal = p.stepsGoal != null ? "Goal " + num(p.stepsGoal, ctx.locale) : "Goal –";
  const full = goal + (p.stepsYesterday != null ? " · yesterday " + num(p.stepsYesterday, ctx.locale) : "");
  items.push({ id: "steps", title: "Hit your step goal", short: "Steps", line: fits(full, font, w) ? full : goal, private: true });
  return items;
};
const ticks = ctx => (ctx.state.log || {})[todayOf(ctx)] || [];

widget = {
  layout: 2,
  initialState: { log: {}, plan: null },
  refreshMinutes: 60,
  async load(ctx) {
    const d = storage.get("data", null);
    ctx.state.plan = d && typeof d === "object" ? d : null;
  },
  timeline(ctx) { return midnights(ctx.now); },
  actions: {
    toggle(ctx, a) {
      const day = todayOf(ctx), log = { ...(ctx.state.log || {}) }, got = log[day] || [];
      log[day] = got.includes(a.id) ? got.filter(x => x !== a.id) : [...got, a.id];
      for (const k of Object.keys(log)) if (+k < day - 27) delete log[k];
      ctx.state.log = log;
    },
    reset(ctx) { const log = { ...(ctx.state.log || {}) }; log[todayOf(ctx)] = []; ctx.state.log = log; },
  },
  render(ctx) {
    const f = ctx.family, W = ctx.width, H = ctx.height, today = todayOf(ctx), p = plan(ctx);
    const wide = f === "extraWide", big = f === "large" || f === "extraLarge" || wide;
    const rowFont = big ? 15 : 13, listW = f === "medium" ? W - 40 - 96 - 16 - 32 : (wide ? (W - 40 - 32) / 2 : W - 40) - 32;
    const items = itemsOf(ctx, rowFont, listW, f === "medium"), got = ticks(ctx).filter(id => items.some(i => i.id === id));
    const left = items.filter(i => !got.includes(i.id)), done = !left.length;
    // The plan's day: its date, or the day of its "at" when the refresh is late.
    const atMs = p ? Date.parse(p.at) : NaN, atDay = isNaN(atMs) ? NaN : dayOf(atMs, ctx.timeZone), dDay = p ? dayOf(p.date, ctx.timeZone) : NaN;
    const pDay = isNaN(dDay) ? atDay : isNaN(atDay) ? dDay : Math.min(dDay, atDay), stale = !!p && (pDay < today || ctx.now - atMs > 30 * 3600000);
    const title = p && p.title ? (p.kind === "rest" ? "Rest day" : p.title) : "Plan comes at 8:40";
    // A refresh that is over a day late shows when its data was written; else an old date shows the plan's day.
    const narrow = f === "medium" || f === "small", late = !!p && ctx.now - atMs > 26 * 3600000;
    const md = { month: "short", day: "numeric" }, shown = late ? atDay : pDay;
    const atTime = o => formatOf(ctx.locale, { timeZone: ctx.timeZone, ...o, hour: "numeric", minute: "2-digit" }).format(new Date(atMs));
    const fromText = f === "small" ? (late ? atTime({}) : stale ? sayDay(shown, ctx.locale, md) : done ? "Done" : "to do")
      : f === "medium" ? (late ? atTime({ weekday: "short" }) : stale ? "From " + sayDay(shown, ctx.locale, md) : "")
      : late ? "From " + formatOf(ctx.locale, { timeZone: ctx.timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(atMs))
      : stale ? "From " + sayDay(pDay, ctx.locale) : "Today's plan";
    const countText = done ? "All done" : left.length + " to do", fromColor = late || stale ? CAUTION : GRAY;

    const tick = on => Icon(on ? "check-circle" : "circle", { style: on ? "fill" : "regular", label: on ? "Done" : "Not done", font: 20, color: on ? ACC : GRAY });
    const row = h => it => { const on = got.includes(it.id);
      return Button({ action: "toggle", args: { id: it.id } }, HStack({ spacing: 12, height: h, maxWidth: "infinity" }, tick(on),
        VStack({ align: "leading", spacing: rowFont > 13 ? 4 : 2, ...LEFT },
          t(it.title, rowFont, "semibold", { color: on ? MUTED : INK, ...LEFT }),
          second(it.line, rowFont, { color: on ? MUTED : it.warn ? CAUTION : GRAY, privacy: !!it.private, ...LEFT })))); };
    const resetIcon = Icon("arrow-counter-clockwise", { label: "Clear ticks", font: 17, color: GRAY, width: 32, height: 32 });
    const clear = Button({ action: "reset", hidden: !done }, resetIcon);
    const header = (text, font = 17, withClear = true) => Header({ height: 32, align: "top" }, t(text, font, "semibold", { minScale: 0.7, ...LEFT }), withClear ? clear : null);
    const list = (h, text = countText, font = 17, withClear = true) => List({ id: "plan", spacing: 0 }, header(text, font, withClear), items.map(row(h)));
    const mark = d => done ? Icon("check", { font: Math.max(28, Math.round(d * 0.28)), weight: "bold", color: ACC, label: "All done" })
      : Icon(p && p.kind === "rest" ? "moon" : "person-simple-run", { font: Math.max(28, Math.round(d * 0.28)), style: "fill", color: INK, label: p && p.kind === "rest" ? "Rest day" : "Running" });
    // The hero: the ring of the day's items, the workout title beside it.
    const top = d => HStack({ spacing: 16, maxWidth: "infinity", height: d },
      ring(d, items, got, mark(d)),
      VStack({ align: "leading", spacing: 4, ...LEFT },
        t(fromText, 15, "regular", { color: fromColor, minScale: 0.8, ...LEFT }),
        t(title, 28, "semibold", { lineLimit: 2, minScale: 0.7, accentable: true, ...LEFT })));

    if (f === "small") {
      const next = left[0], btn = { height: 36, padding: { horizontal: 12 }, cornerRadius: 12, maxWidth: "infinity", margin: { horizontal: -4, bottom: -4 } };
      return glass(VStack({ align: "leading", spacing: 6, ...FULL },
        HStack({ spacing: 10, maxWidth: "infinity" },
          ring(40, items, got, done ? Icon("check", { font: 15, weight: "bold", color: ACC, label: "All done" }) : t(left.length, 15, "semibold", { contentTransition: "numericText" })),
          t(fromText, 15, "regular", { color: fromColor, minScale: 0.8, ...LEFT })),
        t(title, 17, "semibold", { minScale: 0.7, accentable: true, ...LEFT }),
        Spacer({ minLength: 0 }),
        next ? Button({ action: "toggle", args: { id: next.id } }, HStack({ spacing: 8, background: { color: INK, opacity: 0.16 }, ...btn }, tick(false), t(next.short, 15, "semibold", { minScale: 0.87, ...LEFT })))
          : Button({ action: "reset" }, HStack({ spacing: 6, background: INK, ...btn }, Icon("arrow-counter-clockwise", { font: 17, color: NAVY }), t("Reset", 15, "semibold", { color: NAVY })))));
    }

    if (f === "medium") return glass(HStack({ spacing: 16, ...FULL },
      ring(96, items, got, done ? Button({ action: "reset" }, resetIcon) : t(left.length, 34, "semibold", { contentTransition: "numericText", accentable: true })),
      VStack({ ...FULL, margin: { vertical: -4 } }, list((H - 64) / 2, late || stale ? fromText : countText, 15, false))));

    const D = 96, h = Math.min(56, (H - 36 - D - 12 - 32) / items.length);
    if (f === "large") return glass(VStack({ align: "leading", spacing: 12, ...FULL }, top(D), VStack({ ...FULL, margin: { bottom: -4 } }, list(h))));
    if (wide) return glass(HStack({ align: "top", spacing: 32, ...FULL },
      VStack({ align: "leading", spacing: 16, ...FULL }, top(D), week(ctx, today, items.length, true, 3)),
      VStack({ ...FULL, margin: { vertical: -4 } }, list(Math.min(76, (H - 32 - 32) / items.length)))));
    const lh = 52;
    return glass(VStack({ align: "leading", spacing: 12, ...FULL }, top(D), VStack({ maxWidth: "infinity", height: 32 + lh * items.length }, list(lh)), Spacer({ minLength: 0 }), week(ctx, today, items.length, false, items.length < 4 ? 3 : 2)));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const n = itemsOf(ctx, 13, 140).length, d = Math.min(ticks(ctx).length, n); return Gauge({ value: d, min: 0, max: n, valueLabel: d + "/" + n, label: "Plan", style: "circularCapacity" }); },
    rectangular: ctx => { const p = plan(ctx), n = itemsOf(ctx, 13, 140).length, d = Math.min(ticks(ctx).length, n);
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text("Today's plan", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(p && p.title ? (p.kind === "rest" ? "Rest day" : p.title) : "Plan at 8:40", { font: 15, lineLimit: 1, minScale: 0.6 }),
        Text(d + " of " + n + " done", { font: 15, lineLimit: 1, color: "secondary" })); },
    inline: ctx => { const n = itemsOf(ctx, 13, 140).length, d = Math.min(ticks(ctx).length, n); return Text("Plan: " + d + " of " + n + " done"); },
  },
};

// The last 7 days of the checklist: a dot per day, fuller when more was ticked.
function week(ctx, today, n, fill, weeks = 1) {
  const log = ctx.state.log || {}, days = daysFrom(today - 7 * weeks + 1, 7 * weeks);
  const data = days.map(d => Math.min(1, (log[d] || []).length / n));
  const w = (fill ? (ctx.width - 40 - 32) / 2 : ctx.width - 40);
  return VStack({ align: "leading", spacing: 8, maxWidth: "infinity", frameAlign: "topLeading" },
    t(weeks === 1 ? "Last 7 days" : "Last " + 7 * weeks + " days", 15, "semibold"),
    HStack({ spacing: 0, width: w }, days.slice(-7).map(d => t(sayDay(d, ctx.locale, { weekday: "narrow" }), 13, "regular", { color: d === today ? INK : MUTED, maxWidth: "infinity" }))),
    Dots({ data, columns: 7, gap: 0.5, color: ACC, today: 7 * weeks - 1, width: w, height: weeks * w / 7, label: "Ticks of recent days" }));
}
