// Font: the nearest to Barlow that widgets have: the standard face, condensed for the big miles.
// Last run, night broadcast: the run on a dark street map with a glowing green route and mile markers, the miles in big embossed type, the stats on floating glass chips.
// A switch on the widget picks what counts: runs only, runs and lifts, or all workouts.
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

const FULL = { maxWidth: "infinity", maxHeight: "infinity" }, LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };
const NAVY = "#0B1120";
const ACC = "#62D28D", CAUTION = "#F3BB52", HOT = "#FF8A7A", INK = "#FFFFFF", GRAY = "#FFFFFFC2", MUTED = "#FFFFFFA6";
const OLD = 2 * DAY + 3600000;
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const num = v => (typeof v === "number" && isFinite(v) ? v : null);
const NF = new Map(), fmt = (n, locale, digits = 1) => { const k = locale + digits; if (!NF.has(k)) NF.set(k, new Intl.NumberFormat(locale, { maximumFractionDigits: digits })); return NF.get(k).format(n); };
const dur = m => (m >= 60 ? Math.floor(m / 60) + "h " + String(Math.round(m % 60)).padStart(2, "0") + "m" : Math.round(m) + " min");

// What the widget counts. "extra" holds the lifts and other workouts of the data.
const MODES = [
  { word: "Runs", icon: "person-simple-run", w: 56, on: "Runs only, on", off: "Runs only" },
  { word: "+ Lifts", icon: "barbell", w: 74, on: "Runs and lifts, on", off: "Runs and lifts" },
  { word: "All", icon: "list-bullets", w: 44, on: "All workouts, on", off: "All workouts" }];
const isLift = x => x.sport === "Strength";
const modeOf = s => (MODES[s.show] ? s.show : 0);
const extraOf = s => (modeOf(s) === 0 ? [] : (s.extra || []).filter(x => modeOf(s) === 2 || isLift(x)));
const ICONS = { Run: "person-simple-run", Strength: "barbell", Ride: "bicycle", Swim: "person-simple-swim", Hike: "person-simple-hike", Walk: "person-simple-walk" };
const iconOf = sport => ICONS[sport] || "heartbeat";
const SAY = { Run: "Run", Strength: "Lift", Ride: "Ride", Swim: "Swim", Hike: "Hike", Walk: "Walk" }, sayOf = sport => SAY[sport] || "Workout";

// Parts. x, y, w, h are points from the top left of their block.
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);
// raised: embossed type, 3 Texts: a light edge up and left, a dark edge down and right, the white face. The 3D of the hero.
const raised = (text, size, props = {}) => { const e = Math.min(1, Math.max(0.6, size * 0.025)), one = (color, x, y, more) => Text(String(text), { font: size, weight: "bold", fontWidth: "condensed", lineLimit: 1, fixedSize: true, ...props, color, offset: { x, y }, ...more });
  return ZStack({ align: "topLeading" }, one("#000000", e, e * 1.3, { opacity: 0.5 }), one("#FFFFFF", -e * 0.7, -e * 0.7, { opacity: 0.5 }), one(INK, 0, 0, { accentable: true })); };
// A glass chip that floats over the map: frosted white, a white rim, an icon and a value.
const CH = 32, chipW = s => Math.round(44 + String(s).length * 6.8);
const chip = (icon, label, value) => HStack({ spacing: 5, height: CH, padding: { leading: 10, trailing: 12 }, background: { linear: ["#FFFFFF40", "#FFFFFF24"], from: "top", to: "bottom" }, cornerRadius: 10, border: { color: "#FFFFFF66", width: 1 } },
  Icon(icon, { font: 17, weight: "bold", color: ACC, label }), t(value, 13, "semibold", { privacy: true, fixedSize: true }));
// As many chips as fit in w, in their order.
const chips = (list, w) => { const out = []; let used = 0; for (const c of list) { const cw = chipW(c[2]) + (out.length ? 8 : 0); if (used + cw > w) break; used += cw; out.push(c); }
  return HStack({ spacing: 8, align: "top" }, out.map(c => chip(...c))); };
const CREDIT = "© Esri · OSM";
const TILE = (z, x, y) => "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/" + z + "/" + y + "/" + x;

// The map: the closest zoom at which the route fits its room (fx, fy, fw, fh) in a block of W x H, with at most 8 tiles. Tiles of Esri's dark gray map.
const mapView = (world, W, H, fx, fy, fw, fh) => {
  if (world.length < 2) return null;
  const xs = world.map(p => p[0]), ys = world.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const kmax = Math.min(W, H) / 256, ks = [0.5, 0.55, 0.6, 0.7, 0.8, 0.9].filter(k => k <= kmax);
  for (let z = 17; z >= 9; z--) for (const k of ks) {
    const ppw = 256 * 2 ** z * k;
    if ((x1 - x0) * ppw > fw || (y1 - y0) * ppw > fh) continue;
    const left = cx - (fx + fw / 2) / ppw, top = cy - (fy + fh / 2) / ppw, n = 2 ** z;
    const tx0 = Math.floor(left * n), tx1 = Math.floor((left + W / ppw) * n), ty0 = Math.floor(top * n), ty1 = Math.floor((top + H / ppw) * n);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 8) continue;
    const tiles = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) tiles.push({ url: TILE(z, tx, ty), x: (tx / n - left) * ppw, y: (ty / n - top) * ppw });
    return { tiles, T: 256 * k, pts: world.map(p => [(p[0] - left) * ppw, (p[1] - top) * ppw]) };
  }
  return null;
};
// Mile markers: where each mile (each 2nd past 6 mi) falls along the route. The route lacks its first and last 500 m (0.31 mi), so each mile is placed on the part that is left.
const TRIM = 0.31;
const markers = (pts, mi) => {
  if (!mi || mi < 1.5 || pts.length < 2) return [];
  const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = len[len.length - 1], step = mi > 6 ? 2 : 1, out = [];
  for (let m = step; m < mi - 0.2; m += step) {
    const f = (m - TRIM) / (mi - 2 * TRIM); if (f <= 0.02 || f >= 0.98) continue;
    const at = f * L; let i = 1; while (i < len.length - 1 && len[i] < at) i++;
    const k = (at - len[i - 1]) / ((len[i] - len[i - 1]) || 1), p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
    if (out.every(o => Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) > 24)) out.push({ m, p });
  }
  return out;
};
// The map block: tiles, a scrim, the route as a glowing green line on a dark casing, start and finish dots, mile markers.
// The tiles are smaller than the block, so their layer needs frameAlign: without it the iPhone centers them.
const mapBlock = (world, pic, mi, W, H, fit, scrim, marks, ...over) => {
  const v = mapView(world, W, H, ...fit), P = H >= 200 ? 88 : 56;
  const line = v ? v.pts.map((p, i) => [i ? "L" : "M", p[0] / W, p[1] / H]) : null;
  const dot = (p, fill, d) => Circle({ fill, width: d, height: d, offset: { x: p[0] - d / 2, y: p[1] - d / 2 } });
  const path = (o) => Path({ d: line, lineCap: "round", lineJoin: "round", width: W, height: H, ...o });
  const disc = m => ZStack({ width: 22, height: 22, offset: { x: m.p[0] - 11, y: m.p[1] - 11 } },
    Circle({ fill: NAVY, width: 22, height: 22 }), Circle({ stroke: ACC, lineWidth: 2, width: 20, height: 20 }), t(m.m, 13, "bold", { fixedSize: true }));
  return ZStack({ align: "topLeading", width: W, height: H, frameAlign: "topLeading", cornerRadius: 1 },
    Rectangle({ fill: "#1C1F26", width: W, height: H }),
    v ? ZStack({ align: "topLeading", width: W, height: H, frameAlign: "topLeading", privacy: true, label: "Map of the run" },
      Rectangle({ fill: "#1C1F26", width: W, height: H }), // as large as the block, so the layer starts at its corner
      v.tiles.map(tl => Image(tl.url, { mode: "fill", width: v.T, height: v.T, offset: { x: tl.x, y: tl.y } }))) : null,
    Rectangle({ fill: scrim, width: W, height: H }),
    v ? ZStack({ align: "topLeading", width: W, height: H, frameAlign: "topLeading", privacy: true },
      path({ stroke: ACC, opacity: 0.2, lineWidth: 13 }),
      path({ stroke: "#0B1120", opacity: 0.8, lineWidth: 7 }),
      path({ stroke: ACC, lineWidth: 3.5 }),
      dot(v.pts[0], INK, 10), dot(v.pts[v.pts.length - 1], ACC, 10),
      marks ? markers(v.pts, mi).map(disc) : null)
      : box(fit[0] + fit[2] / 2 - P / 2, fit[1] + fit[3] / 2 - P / 2, P, P, Icon(pic.icon, { font: P * 0.72, style: "duotone", color: INK, fill: ACC, width: P, height: P, label: pic.say })),
    over);
};

// Heart-rate zones as 1 bar of 5 parts, with their minutes under it
const ZC = ["#FFFFFF59", "#8FB8FF", ACC, CAUTION, HOT];
const zones = (z, w, label) => {
  const tot = z.reduce((a, b) => a + b, 0) || 1, gap = 3, room = w - gap * 4;
  return VStack({ align: "leading", spacing: 8, width: w },
    second(label, 15, { height: 18, privacy: true, ...LEFT }),
    HStack({ spacing: gap, width: w, height: 10 }, z.map((m, i) => Capsule({ fill: ZC[i], width: Math.max(6, (m / tot) * room), height: 10, privacy: true }))),
    HStack({ spacing: 0, width: w }, z.map((m, i) => VStack({ align: "leading", spacing: 6, width: w / 5 }, t("Z" + (i + 1), 13, "semibold", { color: ZC[i] === ZC[0] ? GRAY : ZC[i] }), second(Math.round(m) + " min", 13, { privacy: true })))));
};

widget = {
  layout: 2,
  initialState: { at: 0, date: "", name: "", kind: "", mi: null, min: null, pace: "", hr: null, gainFt: null, zones: [], route: [], world: [], recent: [], extra: [], show: 0 },
  refreshMinutes: 60,
  // The morning refresh writes data.json, which the iPhone keeps under "data". Each key is tested: a run can lack GPS or heart rate.
  async load(ctx) {
    const d = storage.get("data", null), o = d && typeof d === "object" ? d : {}, s = ctx.state, at = typeof o.at === "string" ? Date.parse(o.at) : NaN;
    s.at = isNaN(at) ? 0 : at;
    for (const k of ["date", "name", "kind", "pace"]) s[k] = typeof o[k] === "string" ? o[k].slice(0, 28) : "";
    s.mi = num(o.mi) || null; s.min = num(o.min) || null; s.hr = num(o.hr) || null; s.gainFt = num(o.gainFt);
    s.zones = Array.isArray(o.zones) && o.zones.length === 5 && o.zones.every(z => num(z) !== null) && o.zones.some(z => z > 0) ? o.zones : [];
    const pts = k => (Array.isArray(o[k]) ? o[k] : []).filter(p => Array.isArray(p) && num(p[0]) !== null && num(p[1]) !== null).slice(0, 120).map(p => [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))]);
    s.route = pts("route"); s.world = pts("world");
    for (const k of ["tiles", "view", "mapPath"]) delete s[k];
    const newest = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    s.recent = (Array.isArray(o.recent) ? o.recent : []).filter(x => x && typeof x.date === "string" && num(x.mi)).slice(0, 12).map(x => ({ date: x.date, mi: x.mi, min: num(x.min) || 0 }));
    // A run of the refresh that sends no "extra" keeps the lifts of the last one that did.
    if (Array.isArray(o.extra)) s.extra = o.extra.filter(x => x && typeof x.date === "string" && !isNaN(dayOf(x.date)) && typeof x.sport === "string").sort(newest).slice(0, 16)
      .map(x => ({ date: x.date, sport: x.sport.slice(0, 16), name: String(x.name || x.sport).slice(0, 20), mi: num(x.mi) || 0, min: num(x.min) || 0, sets: num(x.sets) || 0, lb: num(x.lb) || 0 }));
  },
  timeline(ctx) {
    const s = ctx.state, list = midnights(ctx.now);
    if (s.at) list.push({ at: s.at + OLD, state: {} });
    return list.filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at);
  },
  actions: {
    show(ctx, a) { ctx.state.show = MODES[a?.to] ? a.to : 0; },
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, loc = ctx.locale, W = ctx.width, H = ctx.height, mode = modeOf(s);
    const has = s.mi !== null, old = s.at > 0 && ctx.now - s.at >= OLD;
    // The hero is the newest workout that counts: the last run, or a later lift or other workout.
    const extra = extraOf(s), x = extra.length && extra[0].date > s.date ? extra[0] : null, lift = x && isLift(x);
    const day = dayOf(x ? x.date : s.date), when = isNaN(day) ? "" : sayDay(day, loc, { month: "short", day: "numeric" });
    const setsOf = r => (r.sets ? r.sets + (r.sets === 1 ? " set" : " sets") : r.min ? dur(r.min) : "");
    const title = x ? (lift ? "Last lift" : "Last " + sayOf(x.sport).toLowerCase()) : has && s.kind === "Long" ? "Long run" : "Last run";
    const big = x ? (lift ? x.name : x.mi ? fmt(x.mi, loc) + " mi" : x.name) : has ? fmt(s.mi, loc) + " mi" : "No run yet";
    const wordy = !!x && big === x.name;
    // the stats as chips: [icon, label, value]
    const stats = x ? (lift ? [["stack", "Sets", setsOf(x)], ["barbell", "Pounds", x.lb ? fmt(x.lb, loc, 0) + " lb" : ""]] : [["timer", "Time", x.min ? dur(x.min) : ""]]).filter(c => c[2])
      : has ? [["gauge", "Pace", s.pace ? s.pace + " /mi" : ""], ["timer", "Time", s.min ? dur(s.min) : ""], ["heart", "Heart rate", s.hr ? Math.round(s.hr) + " bpm" : ""], ["mountains", "Climb", s.gainFt ? fmt(s.gainFt, loc, 0) + " ft" : ""]].filter(c => c[2]) : [];
    const real = has || !!x, world = x ? [] : s.world, mi = x ? 0 : s.mi;
    const pic = x ? { icon: iconOf(x.sport), say: sayOf(x.sport) } : { icon: "person-simple-run", say: has ? "No route for this run" : "No run yet" };
    const root = (...kids) => ZStack({ align: "topLeading", containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: INK, lineGap: 3, fullBleed: true, padding: 0, ...FULL }, kids);
    const credit = (cx, y, w) => world.length < 2 ? null : box(cx, y, w, 16, second(CREDIT, 13, { color: GRAY, width: w, height: 16, textAlign: "trailing", frameAlign: "trailing" }));
    const age = z => HStack({ spacing: 4, height: z * 1.2, maxWidth: "infinity" }, second("From", z, { fixedSize: true }), Text({ date: s.at, style: "relative", font: z, color: GRAY, lineLimit: 1, ...LEFT }));
    // The label line, then the embossed hero
    const label = w => old ? age(15) : second(real ? title + " · " + when : title, 15, { height: 18, width: w, frameAlign: "leading" });
    const hero = (z, w) => real && !wordy ? box(0, 0, w, z * 1.2 + 2, raised(big, z, { privacy: true, contentTransition: "numericText" }))
      : t(big, wordy ? 20 : 20, "bold", { accentable: true, privacy: real, height: 26, width: w, frameAlign: "leading", minScale: 0.8 });
    const heroH = z => (real && !wordy ? z * 1.2 + 2 : 26);
    // Darkens the map behind the words: from the left, and to the navy at the bottom where rows follow.
    const SIDE = { linear: ["#0B1120D9", "#0B112040", "#0B112014"], from: "leading", to: "trailing" };
    const FADE = { linear: ["#0B112066", "#0B112026", "#0B1120F2"], from: "top", to: "bottom" };

    // The switch: 3 parts side by side where there is room, else 1 button that goes to the next choice.
    const choices = (cx, y) => box(cx, y, 190, 32, HStack({ spacing: 8, width: 190, height: 32 }, MODES.map((m, i) =>
      Button({ action: "show", args: { to: i }, label: i === mode ? m.on : m.off }, t(m.word, 13, "semibold", { color: i === mode ? NAVY : INK, width: m.w, height: 32, background: i === mode ? INK : "#FFFFFF38", clip: "capsule", border: i === mode ? { color: INK, width: 2 } : undefined })))));
    const next = { action: "show", args: { to: (mode + 1) % 3 } }, M = MODES[mode];
    const knob = cx => box(cx, 16, 32, 32, Button(next, Icon(M.icon, { font: 17, color: INK, width: 32, height: 32, background: "#3A4152", clip: "circle", label: mode === 0 ? "Shows runs only" : mode === 1 ? "Shows runs and lifts" : "Shows all workouts" })));
    const pill = (cx, y) => box(cx, y, 100, 32, Button(next, HStack({ spacing: 6, width: 100, height: 32, background: "#3A4152", clip: "capsule" }, Icon(M.icon, { font: 17, color: INK }), t(M.word, 13, "semibold", { padding: { trailing: 4 } }))));

    // Rows: runs alone as before, else each row leads with the icon of its kind.
    const end = text => t(text, 15, "regular", { color: MUTED, width: 64, textAlign: "trailing", frameAlign: "trailing", privacy: true });
    const runRow = rh => r => HStack({ spacing: 8, height: rh, maxWidth: "infinity" },
      second(sayDay(dayOf(r.date), loc), 15, LEFT),
      t(fmt(r.mi, loc) + " mi", 15, "semibold", { fixedSize: true, privacy: true }),
      end(r.min ? dur(r.min) : ""));
    const mixRow = rh => r => HStack({ spacing: 8, height: rh, maxWidth: "infinity" },
      Icon(iconOf(r.sport), { font: 17, width: 20, color: r.sport === "Run" ? ACC : GRAY, label: sayOf(r.sport) }),
      second(sayDay(dayOf(r.date), loc, { month: "short", day: "numeric" }), 15, { width: 52, frameAlign: "leading" }),
      t(r.mi ? (r.sport === "Run" ? "" : r.sport + " ") + fmt(r.mi, loc) + " mi" : r.name, 15, "semibold", { maxWidth: "infinity", frameAlign: "trailing", textAlign: "trailing", privacy: true }),
      end(isLift(r) ? setsOf(r) : r.min ? dur(r.min) : ""));
    const rows = mode === 0 ? s.recent : [...s.recent.map(r => ({ ...r, sport: "Run" })), ...extra].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const heading = mode === 0 ? "Recent runs" : mode === 1 ? "Runs and lifts" : "All workouts";
    const recent = rh => rows.length
      ? List({ id: "runs" + mode, spacing: 0 }, Header({ height: 32 }, t(heading, 17, "semibold", { maxWidth: "infinity", frameAlign: "leading", minScale: 0.8 })), rows.map(mode === 0 ? runRow(rh) : mixRow(rh)))
      : VStack({ align: "leading", spacing: 4, ...FULL }, t(heading, 17, "semibold", { height: 22 }), second("Your workouts show here after the morning refresh", 15, { lineLimit: 2, ...LEFT }));
    const zoned = !x && s.zones.length > 0;
    const hrZones = zw => zoned ? zones(s.zones, zw, s.hr ? "Heart rate · avg " + Math.round(s.hr) + " bpm" : "Heart rate zones") : null;

    if (f === "small") {
      const line = x ? (wordy ? sayOf(x.sport) : stats.length ? stats[0][2] : " ") : has ? (s.pace ? s.pace + " /mi" : stats.length ? stats[0][2] : " ") : "Runs come daily";
      return root(mapBlock(world, pic, mi, W, H, [20, 52, W - 40, H - 52 - 74], { linear: ["#0B112033", "#0B112000", "#0B1120E6"], from: "top", to: "bottom" }, false,
        box(20, H - 20 - 18 - 36, W - 40, 36, real && !wordy ? t(big, 28, "bold", { fontWidth: "condensed", accentable: true, privacy: true, minScale: 0.8, height: 36, width: W - 40, frameAlign: "bottomLeading", contentTransition: "numericText" })
          : t(big, 17, "bold", { accentable: true, privacy: real, lineLimit: 2, lineGap: 0, height: 36, width: W - 40, frameAlign: "bottomLeading" })),
        box(20, H - 20 - 18, W - 40, 18, old ? second("Old data", 15, { height: 18, ...LEFT }) : second(line, 15, { height: 18, privacy: real, ...LEFT })),
        knob(16),
        credit(W - 20 - 94, 20, 94)));
    }
    if (f === "medium") {
      const col = 186, one = stats.length ? [[stats[0][0], "Stats", stats.slice(0, 2).map(c => c[2]).join(" · ")]] : [];
      return root(mapBlock(world, pic, mi, W, H, [col + 14, 20, W - col - 14 - 56, H - 60], SIDE, false,
        box(20, 20, col, 18, label(col)),
        box(20, 44, col + 40, heroH(34), hero(34, col + 40)),
        one.length ? box(20, H - 20 - CH - 3 + 3, W - 40, CH + 3, chips(one, col + 40)) : null,
        knob(W - 48),
        credit(W - 20 - 110, H - 20 - 16, 110)));
    }
    if (f === "extraWide") {
      const mw = Math.round(W * 0.54), n = Math.max(1, Math.min(6, rows.length));
      return root(HStack({ align: "top", spacing: 0, ...FULL },
        mapBlock(world, pic, mi, mw, H, [20, 100, mw - 40, H - 100 - 108], SIDE, true,
          box(20, 20, mw - 140, 18, label(mw - 140)),
          box(20, 44, mw - 40, heroH(34), hero(34, mw - 40)),
          box(20, H - 16 - 32 - 16 - CH - 3, mw - 40, CH + 3, chips(stats, mw - 40)),
          choices(16, H - 48),
          credit(mw - 20 - 110, H - 16 - 16, 110)),
        VStack({ align: "leading", spacing: 16, padding: 20, ...FULL },
          zoned ? hrZones(W - mw - 40) : null,
          VStack({ ...FULL }, recent(Math.floor((H - 40 - 36 - (zoned ? 96 : 0)) / n))))));
    }
    // large and extraLarge: the map on top fades into the navy, rows under it. Both have the hero of large; extraLarge adds more rows and the heart-rate zones.
    const xl = f === "extraLarge", MH = 160, hz = xl && zoned, chipY = MH - 8 - CH - 3;
    const below = H - MH - 12 - 16 - (hz ? 82 + 16 : 0), n = Math.max(1, Math.min(rows.length || 1, Math.floor((below - 40) / 32))), rh = Math.min(44, Math.floor((below - 40) / n));
    const two = chips(stats, W - 40 - 92);
    return root(VStack({ align: "leading", spacing: 0, ...FULL },
      mapBlock(world, pic, mi, W, MH, [196, 20, W - 196 - 56, chipY - 28], FADE, true,
        box(20, 20, W - 140, 18, label(W - 140)),
        box(20, 44, W - 40, heroH(34), hero(34, W - 40)),
        box(20, chipY, W - 40 - 92, CH, two),
        knob(W - 48),
        credit(W - 20 - 88, chipY + 8, 88)),
      VStack({ align: "leading", spacing: 16, padding: { leading: 20, trailing: 20, top: 12, bottom: 16 }, ...FULL },
        hz ? hrZones(W - 40) : null,
        VStack({ ...FULL }, recent(rh)))));
  },
  extraWide: ctx => widget.render(ctx),
  leftOut: {},
  lockScreen: {
    circular: ctx => VStack({ spacing: 0 }, Icon("person-simple-run", { font: 17, label: "Last run" }), Text(ctx.state.mi === null ? "–" : fmt(ctx.state.mi, ctx.locale), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: ctx.state.mi !== null })),
    rectangular: ctx => {
      const s = ctx.state, loc = ctx.locale, day = dayOf(s.date);
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
        Text("Last run", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(s.mi === null ? "Runs come each morning" : fmt(s.mi, loc) + " mi" + (s.pace ? " · " + s.pace + " /mi" : ""), { font: 15, lineLimit: 1, minScale: 0.6, privacy: s.mi !== null }),
        Text(isNaN(day) ? " " : sayDay(day, loc), { font: 15, color: "secondary", lineLimit: 1 }));
    },
    inline: ctx => Text(ctx.state.mi === null ? "Last run soon" : "Last run " + fmt(ctx.state.mi, ctx.locale) + " mi", { lineLimit: 1, privacy: ctx.state.mi !== null }),
  },
};
