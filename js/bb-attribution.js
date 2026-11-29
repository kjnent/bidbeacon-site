/* BidBeacon ad attribution (first-party, no cookies).
 * 1. On landing, saves gclid / gbraid / wbraid and utm_* from the URL to localStorage (90 days, last click wins).
 * 2. Adds them to every Stripe Payment Link on the page:
 *    - client_reference_id = "g_<gclid>" | "wb_<wbraid>" | "gb_<gbraid>"  (lands on the Checkout Session; the
 *      pipeline's export_ads_conversions.py turns completed sessions into a Google Ads offline-import CSV)
 *    - utm_source / utm_medium / utm_campaign / utm_content / utm_term  (Stripe passes these to the redirect URL)
 *    Stripe silently drops values that are not [A-Za-z0-9_-] (UTMs max 150, client_reference_id max 200 chars),
 *    so values are cleaned first. With no stored params the links are left exactly as they are.
 * 3. Optional Google tag. Leave GOOGLE_TAG_ID empty until the conversion action exists in Google Ads.
 *    When set, gtag.js loads and a CTA click sends the "checkout started" conversion (secondary only).
 *    The primary "trial started" conversion is NOT fired here; it comes from completed Stripe sessions.
 */
(function () {
  var CONFIG = {
    GOOGLE_TAG_ID: "",                 // e.g. "AW-1234567890" (from Google Ads > Goals > Conversions > tag setup)
    CHECKOUT_STARTED_LABEL: "",        // e.g. "AbCdEfGhIjk" for the secondary "BidBeacon Checkout Started" action
    STORAGE_KEY: "bb_attr",
    TTL_DAYS: 90
  };
  var UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  var CLICK = [["gclid", "g_"], ["wbraid", "wb_"], ["gbraid", "gb_"]];

  function clean(v, max) {
    if (!v) return "";
    v = String(v).trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
    return v.slice(0, max);
  }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEY) || "null");
      if (d && d.ts && Date.now() - d.ts < CONFIG.TTL_DAYS * 864e5) return d;
    } catch (e) {}
    return null;
  }
  function save(d) { try { localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(d)); } catch (e) {} }

  var q;
  try { q = new URLSearchParams(window.location.search); } catch (e) { return; }
  var fresh = {}, any = false;
  CLICK.forEach(function (c) { var v = q.get(c[0]); if (v) { fresh[c[0]] = v; any = true; } });
  UTM.forEach(function (k) { var v = q.get(k); if (v) { fresh[k] = v; any = true; } });
  var attr = load();
  if (any) { fresh.ts = Date.now(); fresh.landing = window.location.pathname; attr = fresh; save(attr); }
  if (!attr) return;

  var ref = "";
  for (var i = 0; i < CLICK.length && !ref; i++) {
    var id = attr[CLICK[i][0]];
    if (id && /^[A-Za-z0-9_-]+$/.test(id) && id.length <= 190) ref = CLICK[i][1] + id;
  }
  function decorate(a) {
    try {
      var u = new URL(a.href);
      if (u.hostname !== "buy.stripe.com") return;
      if (ref && !u.searchParams.has("client_reference_id")) u.searchParams.set("client_reference_id", ref);
      UTM.forEach(function (k) { var v = clean(attr[k], 150); if (v && !u.searchParams.has(k)) u.searchParams.set(k, v); });
      a.href = u.toString();
    } catch (e) {}
  }
  function run() {
    var links = document.querySelectorAll('a[href^="https://buy.stripe.com/"]');
    for (var j = 0; j < links.length; j++) decorate(links[j]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();

  if (CONFIG.GOOGLE_TAG_ID) {
    var s = document.createElement("script"); s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(CONFIG.GOOGLE_TAG_ID);
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date()); window.gtag("config", CONFIG.GOOGLE_TAG_ID);
    if (CONFIG.CHECKOUT_STARTED_LABEL) {
      document.addEventListener("click", function (ev) {
        var a = ev.target && ev.target.closest && ev.target.closest('a[href^="https://buy.stripe.com/"]');
        if (a) window.gtag("event", "conversion", { send_to: CONFIG.GOOGLE_TAG_ID + "/" + CONFIG.CHECKOUT_STARTED_LABEL });
      }, true);
    }
  }
})();
