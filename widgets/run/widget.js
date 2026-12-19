// Last run: the route's loop inside a HUD bezel, with miles, pace, time, heart rate, climb, zones and recent runs. Glass, like the dashboard and Today's plan.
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

// The run on a dark street map, with the words on frosted glass panes that float over it. Green = the route, amber = hard effort.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" }, LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };
const NAVY = "#0B1120";
const ACC = "#62D28D", CAUTION = "#F3BB52", HOT = "#FF8A7A", INK = "#FFFFFF", GRAY = "#FFFFFFC2", MUTED = "#FFFFFFA6", TRACK = "#FFFFFF24", TICK = "#FFFFFF4D";
const OLD = 2 * DAY + 3600000;
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const num = v => (typeof v === "number" && isFinite(v) ? v : null);
const NF = new Map(), fmt = (n, locale, digits = 1) => { const k = locale + digits; if (!NF.has(k)) NF.set(k, new Intl.NumberFormat(locale, { maximumFractionDigits: digits })); return NF.get(k).format(n); };
const rad = a => a * Math.PI / 180;
const dur = m => (m >= 60 ? Math.floor(m / 60) + "h " + String(Math.round(m % 60)).padStart(2, "0") + "m" : Math.round(m) + " min");

// Parts. x, y, w, h are points from the top left of their block.
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);
// A frosted glass pane: white at 22 to 12 %, a rim of white at 40 %, so it floats over the map.
const pane = (w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h },
  RoundedRectangle({ radius: "concentric", fill: { linear: ["#FFFFFF38", "#FFFFFF1F"], from: "topLeading", to: "bottomTrailing" }, width: w, height: h }),
  RoundedRectangle({ radius: "concentric", stroke: "#FFFFFF66", lineWidth: 1.5, width: w - 2, height: h - 2, offset: { x: 1, y: 1 } }),
  VStack({ align: "leading", spacing: 4, padding: 14, width: w, height: h, frameAlign: "topLeading" }, kids));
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
// The map block: tiles, a scrim that darkens toward the panes, the route with a dark casing so it stands off the streets, start and end dots
const mapBlock = (s, W, H, fit, scrim, ...over) => {
  const v = mapView(s.world, W, H, ...fit);
  const line = v ? v.pts.map((p, i) => [i ? "L" : "M", p[0] / W, p[1] / H]) : null;
  const dot = (p, fill, d) => Circle({ fill, width: d, height: d, offset: { x: p[0] - d / 2, y: p[1] - d / 2 } });
  return ZStack({ align: "topLeading", width: W, height: H, cornerRadius: 1 },
    Rectangle({ fill: "#1C1F26", width: W, height: H }),
    v ? ZStack({ align: "topLeading", width: W, height: H, privacy: true, label: "Map of the run" },
      v.tiles.map(tl => Image(tl.url, { mode: "fill", width: v.T, height: v.T, offset: { x: tl.x, y: tl.y } }))) : null,
    Rectangle({ fill: scrim, width: W, height: H }),
    v ? ZStack({ align: "topLeading", width: W, height: H, privacy: true },
      Path({ d: line, stroke: "#0B1120B3", lineWidth: 8, lineCap: "round", width: W, height: H }),
      Path({ d: line, stroke: ACC, lineWidth: 3.5, lineCap: "round", width: W, height: H }),
      dot(v.pts[v.pts.length - 1], ACC, 9), dot(v.pts[0], INK, 9))
      : box(fit[0] + fit[2] / 2 - 28, fit[1] + fit[3] / 2 - 28, 56, 56, Icon("person-simple-run", { font: 40, style: "duotone", color: INK, fill: ACC, width: 56, height: 56, label: s.mi === null ? "No run yet" : "No route for this run" })),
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
const stat = (label, value) => VStack({ align: "leading", spacing: 2, ...LEFT }, second(label, 13, { height: 16 }), t(value, 15, "semibold", { height: 18, privacy: true }));

widget = {
  layout: 2,
  initialState: { at: 0, date: "", name: "", kind: "", mi: null, min: null, pace: "", hr: null, gainFt: null, zones: [], route: [], world: [], recent: [] },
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
    s.recent = (Array.isArray(o.recent) ? o.recent : []).filter(x => x && typeof x.date === "string" && num(x.mi)).slice(0, 12).map(x => ({ date: x.date, mi: x.mi, min: num(x.min) || 0 }));
  },
  timeline(ctx) {
    const s = ctx.state, list = midnights(ctx.now);
    if (s.at) list.push({ at: s.at + OLD, state: {} });
    return list.filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at);
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, loc = ctx.locale, W = ctx.width, H = ctx.height;
    const has = s.mi !== null, old = s.at > 0 && ctx.now - s.at >= OLD, day = dayOf(s.date);
    const when = isNaN(day) ? "" : sayDay(day, loc);
    const title = has && s.kind === "Long" ? "Long run" : "Last run";
    const pace = s.pace ? s.pace + " /mi" : "–", time = s.min ? dur(s.min) : "–";
    const root = (...kids) => ZStack({ align: "topLeading", containerBackground: { linear: [NAVY, NAVY] }, tint: ACC, color: INK, design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL }, kids);
    const credit = (x, y, w) => s.world.length < 2 ? null : box(x, y, w, 16, second(CREDIT, 13, { color: GRAY, width: w, height: 16, textAlign: "trailing", frameAlign: "trailing" }));
    const age = z => HStack({ spacing: 4, height: z * 1.2, maxWidth: "infinity" }, second("From", z, { fixedSize: true }), Text({ date: s.at, style: "relative", font: z, color: GRAY, lineLimit: 1, ...LEFT }));
    // the words on the big pane: label, miles, pace and time, the day
    const words = z => [
      second(title, 15, { height: 18, ...LEFT }),
      t(has ? fmt(s.mi, loc) + " mi" : "No run yet", has ? z : 20, "bold", { accentable: true, contentTransition: "numericText", privacy: has, height: (has ? z : 20) * 1.2, ...LEFT }),
      t(has ? pace + " · " + time : "Runs come daily", 15, "semibold", { height: 18, privacy: has, ...LEFT }),
      old ? age(15) : second(has ? when : " ", 15, { height: 18, ...LEFT })];
    const SIDE = { linear: ["#0B1120CC", "#0B112033"], from: "leading", to: "trailing" };
    const row = rh => r => HStack({ spacing: 8, height: rh, maxWidth: "infinity" },
      second(sayDay(dayOf(r.date), loc), 15, LEFT),
      t(fmt(r.mi, loc) + " mi", 15, "semibold", { fixedSize: true, privacy: true }),
      t(r.min ? dur(r.min) : "", 15, "regular", { color: MUTED, width: 64, textAlign: "trailing", frameAlign: "trailing", privacy: true }));
    const recent = rh => s.recent.length
      ? List({ id: "runs", spacing: 0 }, Header({ height: 32 }, t("Recent runs", 17, "semibold", { maxWidth: "infinity", frameAlign: "leading", minScale: 0.8 })), s.recent.map(row(rh)))
      : VStack({ align: "leading", spacing: 4, ...FULL }, t("Recent runs", 17, "semibold", { height: 22 }), second("Your runs show here after the morning refresh", 15, { lineLimit: 2, ...LEFT }));
    const hrZones = zw => s.zones.length ? zones(s.zones, zw, s.hr ? "Heart rate · avg " + Math.round(s.hr) + " bpm" : "Heart rate zones") : null;

    if (f === "small") {
      const ph = 70;
      return root(mapBlock(s, W, H, [20, 20, W - 40, H - ph - 16 - 26], { linear: ["#0B112000", "#0B1120B3"], from: "top", to: "bottom" },
        box(16, H - ph - 16, W - 32, ph, pane(W - 32, ph,
          t(has ? fmt(s.mi, loc) + " mi" : "–", 20, "bold", { accentable: true, privacy: has, height: 24, ...LEFT }),
          old ? second("Old data", 15, { height: 18, ...LEFT }) : second(has ? pace : "Runs soon", 15, { height: 18, privacy: has, ...LEFT }))),
        credit(W - 20 - 94, 20, 94)));
    }
    if (f === "medium") {
      const pw = 178;
      return root(mapBlock(s, W, H, [pw + 32, 20, W - pw - 52, H - 56], SIDE,
        box(16, 16, pw, H - 32, pane(pw, H - 32, ...words(28))),
        credit(W - 20 - 110, H - 16 - 16, 110)));
    }
    if (f === "extraWide") {
      const mw = Math.round(W * 0.54), pw = 178, n = Math.max(1, Math.min(6, s.recent.length));
      return root(HStack({ align: "top", spacing: 0, ...FULL },
        mapBlock(s, mw, H, [pw + 32, 20, mw - pw - 52, H - 56], SIDE,
          box(16, 16, pw, 148, pane(pw, 148, ...words(28))),
          s.zones.length ? box(16, 180, mw - 32, 110, pane(mw - 32, 110, hrZones(mw - 60))) : null,
          credit(mw - 20 - 110, H - 16 - 16, 110)),
        VStack({ padding: 20, ...FULL }, recent(Math.floor((H - 40 - 36) / n)))));
    }
    const xl = f === "extraLarge", MH = xl ? 250 : 170, pw = 178;
    const below = H - MH - 12 - 16 - (xl && s.zones.length ? 96 : 0), n = Math.max(1, Math.min(s.recent.length || 1, xl ? 6 : 4));
    return root(VStack({ align: "leading", spacing: 0, ...FULL },
      mapBlock(s, W, MH, [pw + 32, 20, W - pw - 52, MH - 56], SIDE,
        box(16, 16, pw, xl ? 148 : MH - 32, pane(pw, xl ? 148 : MH - 32, ...words(28))),
        credit(W - 20 - 110, MH - 16 - 16, 110)),
      VStack({ align: "leading", spacing: 16, padding: { leading: 20, trailing: 20, top: 12, bottom: 16 }, ...FULL },
        xl && s.zones.length ? hrZones(W - 40) : null,
        VStack({ ...FULL }, recent(Math.max(32, Math.min(44, Math.floor((below - 36) / n))))))));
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
