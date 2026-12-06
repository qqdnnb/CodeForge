/* CodeForge 更新检查 —— 自包含，无依赖 */
(function () {
  "use strict";
  var REPO = "qqdnnb/CodeForge";
  var CURRENT = window.CF_VERSION || "v3.4-fix";
  var DISMISS_KEY = "cf_update_dismissed_" + CURRENT;

  function parseVer(s) {
    var m = String(s || "").replace(/^v/i, "").match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!m) return [0, 0, 0];
    return [+m[1] || 0, +m[2] || 0, +m[3] || 0];
  }
  function isNewer(a, b) {
    var x = parseVer(a), y = parseVer(b);
    for (var i = 0; i < 3; i++) {
      if (x[i] > y[i]) return true;
      if (x[i] < y[i]) return false;
    }
    return false;
  }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  function pickApkUrl(rel) {
    var assets = rel.assets || [];
    for (var i = 0; i < assets.length; i++) {
      if (/\.apk$/i.test(assets[i].name)) return assets[i].browser_download_url;
    }
    return rel.html_url || ("https://github.com/" + REPO + "/releases");
  }

  function showModal(rel) {
    if (document.getElementById("cf-update-mask")) return;

    var mask = document.createElement("div");
    mask.id = "cf-update-mask";
    mask.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.66);z-index:99999;" +
                         "display:flex;align-items:center;justify-content:center;padding:18px;";

    var card = document.createElement("div");
    card.style.cssText = "background:#141b23;color:#e6edf3;border:1px solid #22303d;border-radius:14px;" +
                         "width:100%;max-width:420px;max-height:80vh;display:flex;flex-direction:column;" +
                         "box-shadow:0 18px 50px rgba(0,0,0,.6);font:15px/1.6 system-ui,sans-serif;";

    var head = document.createElement("div");
    head.style.cssText = "padding:16px 18px 10px;font-size:17px;font-weight:700;";
    head.textContent = "发现新版本 " + rel.tag_name;

    var meta = document.createElement("div");
    meta.style.cssText = "padding:0 18px 10px;color:#8b98a5;font-size:13px;";
    meta.textContent = "当前版本 " + CURRENT;

    var bodyWrap = document.createElement("div");
    bodyWrap.style.cssText = "padding:0 18px;overflow:auto;flex:1;";
    var notes = document.createElement("div");
    notes.style.cssText = "white-space:pre-wrap;word-break:break-word;color:#c6d2de;font-size:14px;" +
                          "background:#0b131a;border:1px solid #22303d;border-radius:8px;padding:12px;";
    notes.textContent = (rel.name ? rel.name + "\n\n" : "") + (rel.body || "（无更新说明）");
    bodyWrap.appendChild(notes);

    var foot = document.createElement("div");
    foot.style.cssText = "padding:14px 18px 18px;display:flex;gap:10px;";

    var later = document.createElement("button");
    later.textContent = "稍后";
    later.style.cssText = "flex:1;padding:12px;border-radius:10px;border:1px solid #22303d;" +
                          "background:#1b2530;color:#c6d2de;font-size:15px;";
    later.onclick = function () { store(DISMISS_KEY, rel.tag_name); mask.remove(); };

    var go = document.createElement("a");
    go.textContent = "去下载";
    go.href = pickApkUrl(rel);
    go.style.cssText = "flex:1;padding:12px;border-radius:10px;background:#3fb950;color:#05230d;" +
                       "font-weight:700;text-align:center;text-decoration:none;font-size:15px;";

    foot.appendChild(later); foot.appendChild(go);
    card.appendChild(head); card.appendChild(meta); card.appendChild(bodyWrap); card.appendChild(foot);
    mask.appendChild(card);
    document.body.appendChild(mask);
  }

  function check() {
    var mock = window.CF_MOCK_RELEASE;
    if (mock) { if (isNewer(mock.tag_name, CURRENT)) showModal(mock); return; }
    try {
      fetch("https://api.github.com/repos/" + REPO + "/releases/latest", {
        headers: { Accept: "application/vnd.github+json" }
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (rel) {
          if (!rel || !rel.tag_name) return;
          if (!isNewer(rel.tag_name, CURRENT)) return;
          if (load(DISMISS_KEY) === rel.tag_name) return;
          showModal(rel);
        }).catch(function () {});
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(check, 1200); });
  } else {
    setTimeout(check, 1200);
  }
})();
