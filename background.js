/* background.js — MV3 service worker
 * 统一基于「打开详情页 tab」取址再下载，对 list / post / 右键 都适用。
 * 流程：content 发来 ids → 逐个 chrome.tabs.create 打开 /images/<id> →
 *   chrome.scripting.executeScript 读出 <video>/<img> 的 original=true 原址与作者 →
 *   chrome.downloads.download 保存到 <子目录>/<作者>/<id>.<ext> → 关闭 tab。
 * 用原生下载：无 CORS、带 civitai.red Referer、filename 支持子目录。
 */
importScripts("civitai-core.js");
var C = self.CivitaiCore;

var DEFAULTS = { downloadFolder: "civitai", downloadedIds: {} };

// 版本信标：worker 每次启动在 service worker 控制台打一行，方便核对是否刷新到最新代码。
// chrome://extensions 的「Service Worker」链接打开的 DevTools 能看到。
console.log("[civitai-dl] background service worker booted v1.1.0 @", new Date().toISOString());

// ---------- 已下载记录（去重用，持久化到 chrome.storage.local.downloadedIds） ----------
// { "<id>": "<filename>" }。成功下载后写入。
// 实际跳过判断走的是 Chrome 下载历史（见 existsInHistory），能覆盖所有经 Chrome 下载的文件。
function readHistory() {
  return chrome.storage.local.get({ downloadedIds: {} }).then(function (s) {
    return s.downloadedIds || {};
  });
}
function recordDownloaded(id, filename) {
  return readHistory().then(function (hist) {
    hist[id] = filename || true;
    return chrome.storage.local.set({ downloadedIds: hist });
  });
}
function clearHistory() {
  return chrome.storage.local.set({ downloadedIds: {} });
}

// ---------- 去重：查 Chrome 下载历史 ----------
// chrome.downloads.search 的 DownloadItem 有 filename(绝对路径) 和 exists(文件是否还在磁盘)。
// 按下载历史建「作者/id -> 文件是否还在磁盘」表（不含扩展名、忽略重名后缀 " (1)"）：
// Chrome 会按实际类型修正扩展名，重名时会追加序号，所以不能拿完整文件名精确比对。
var _existCache = null; // { "作者/id": boolean } 缓存，单轮 runner 内复用（队列跑空后清空）
function stemKey(rel) {
  return String(rel || "").toLowerCase()
    .replace(/ \(\d+\)(\.[^/]*)?$/, "$1") // "id (1).mp4" -> "id.mp4"
    .replace(/\.[^/]*$/, "");              // "id.mp4" -> "id"
}
function buildExistCache(top) {
  top = C.sanitizeRelativePath(top || "");
  return chrome.downloads.search({}).then(function (items) {
    var map = {};
    (items || []).forEach(function (it) {
      if (!it.filename) return;
      // filename 是绝对路径，如 C:\Users\x\Downloads\civitai\prush\123.jpg
      var rel = it.filename.replace(/\\/g, "/");
      var idx = top ? rel.toLowerCase().indexOf("/" + top.toLowerCase() + "/") : -1;
      if (idx >= 0) rel = rel.slice(idx + top.length + 2); // 去掉「/子目录/」，剩「作者/id.ext」
      else rel = rel.split("/").slice(-2).join("/");        // 不在子目录下：退而取最后两段
      var key = stemKey(rel);
      if (key) map[key] = map[key] || !!it.exists; // 同一键任一次 exists=true 即算存在
    });
    return map;
  });
}
// 判断「作者/id」是否已在下载历史且文件仍在磁盘
function existsInHistory(id, author) {
  if (!_existCache) return false;
  return !!_existCache[(C.safeSegment(author || "") || "unknown").toLowerCase() + "/" + id];
}

// ---------- 右键菜单 + 安装 ----------
chrome.runtime.onInstalled.addListener(function () {
  try {
    chrome.contextMenus.create({
      id: "civitai-save-media",
      title: "Civitai：另存此图/视频（原始质量）",
      contexts: ["image", "video", "link", "page"]
    });
  } catch (e) { /* 已存在 */ }
  chrome.storage.local.get(DEFAULTS, function (cur) {
    var patch = {};
    Object.keys(DEFAULTS).forEach(function (k) { if (cur[k] === undefined) patch[k] = DEFAULTS[k]; });
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
  });
});

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId !== "civitai-save-media" || !tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, C.msg("CONTEXT_SAVE", {
    srcUrl: info.srcUrl || null,
    linkUrl: info.linkUrl || null,
    pageUrl: info.pageUrl || (tab.url || null)
  }), function () { void chrome.runtime.lastError; });
});

// ---------- 详情页取址（打开真实 tab，注入脚本读取） ----------
// 注入函数体：自包含，不能访问外部闭包。参数：媒体 id。
// 轮询直到读到 original=true 的媒体；读到后如果作者还没识别出来，再留一小段时间
// （作者区往往比媒体晚渲染）。作者识别不到就带 null 返回，由 background 继续兜底。
var EXTRACT_FUNC = function (mediaId) {
  var HOST = /image\.civitai\.com/i;
  var ORIG = /original=true/i;
  var MEDIA = { mp4: 1, webm: 1, mov: 1, m4v: 1, png: 1, webp: 1, gif: 1, jpg: 1, jpeg: 1, avif: 1 };

  function inferExt(u, kind, mime) {
    var p = String(u || "").split("?")[0].split("#")[0];
    var i = p.indexOf("://"); if (i >= 0) p = p.slice(i + 3);
    i = p.indexOf("/"); if (i >= 0) p = p.slice(i);
    var m = p.match(/\.([a-zA-Z0-9]{2,4})(?:$|\/)/);
    var ext = m ? m[1].toLowerCase() : null;
    if (ext && !MEDIA[ext]) ext = null;
    // 视频地址没有扩展名时按容器兜底（以前会一律当成 jpg）
    if (!ext && kind === "video") ext = String(mime || "").toLowerCase().indexOf("webm") >= 0 ? "webm" : "mp4";
    if (!ext) ext = "jpg";
    return ext === "jpeg" ? "jpg" : ext;
  }

  // "/user/<name>"、"/user/<name>/posts"、带域名/查询参数的形态 -> "<name>"；其他形态返回 null
  function slug(href) {
    var m = String(href || "").trim().match(/^(?:https?:\/\/[^/]+)?\/user\/([^/?#]+)(?:\/(?:images|videos|posts))?\/?(?:[?#].*)?$/i);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function cleanName(s) {
    s = String(s || "").replace(/\s+/g, " ").trim()
      .replace(/\s+[-–—|·]\s+.*$/, "")   // 去掉 " - Civitai" / " | Civitai" 之类站点后缀（分隔符两侧须有空白）
      .replace(/\s+on\s+civitai\b.*$/i, "")
      .replace(/[.\s]+$/, "");
    return s || null;
  }
  function fromTitle(text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    var m = t.match(/\b(?:post|creat|upload|shar)(?:e[ds]|ing|s)?\s+(?:by|from)\s+(.+)$/i);
    if (!m) m = t.match(/^(.+?)['’]s\s+(?:image|video|post|photo|pic)\b/i);
    if (!m || !m[1]) return null;
    return cleanName(m[1]);
  }
  // og:title 是服务端渲染的，比前端稍后才更新的 document.title 更早可用
  function fromMeta() {
    try {
      var m = document.querySelector('meta[property="og:title"]');
      var a = m && fromTitle(m.getAttribute("content") || "");
      if (a) return a;
    } catch (e) {}
    return fromTitle(document.title);
  }
  // 页面内离媒体最近的作者链接：排除导航栏（那里是当前登录用户的入口）；有多个时取
  // 「同时包含媒体与该链接的最小公共祖先」面积最小者（评论区的作者离媒体更远）。
  function fromLinks(media) {
    var links;
    try { links = document.querySelectorAll('a[href*="/user/"]'); } catch (e) { return null; }
    var best = null, bestArea = Infinity;
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var name = slug(a.getAttribute("href"));
      if (!name) continue;
      try { if (a.closest("header, nav")) continue; } catch (e) {}
      if (!media) return name;
      var c = a.parentElement, area = Infinity;
      while (c && !c.contains(media) && c !== document.body) c = c.parentElement;
      if (c && c !== document.body) {
        var r = c.getBoundingClientRect();
        area = r.width * r.height;
      }
      if (area < bestArea) { bestArea = area; best = name; }
    }
    return best;
  }
  // 兜底：站内接口（详情页自己加载时也会请求同一个）。拿不到、形态对不上都返回 null，不影响主流程。
  function fromApi() {
    try {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 6000);
      var q = encodeURIComponent(JSON.stringify({ json: { id: Number(mediaId) } }));
      return fetch("/api/trpc/image.get?input=" + q, { credentials: "include", signal: ctrl.signal })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          clearTimeout(timer);
          var d = j && j.result && j.result.data && j.result.data.json;
          var u = (d && d.user) || (j && j.user) || null;
          var n = u && (u.username || u.name);
          return typeof n === "string" && n.trim() ? n.trim() : null;
        })
        .catch(function () { clearTimeout(timer); return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function findMedia() {
    try {
      // 视频：必须 original=true（transcode 缩略版不算原画质）
      var vs = document.querySelectorAll("video source");
      for (var i = 0; i < vs.length; i++) {
        var s = vs[i].src;
        if (s && HOST.test(s) && ORIG.test(s)) return { url: s, kind: "video", mime: vs[i].type || "", el: vs[i] };
      }
      var vid = document.querySelector("video");
      if (vid && vid.currentSrc && HOST.test(vid.currentSrc) && ORIG.test(vid.currentSrc)) {
        return { url: vid.currentSrc, kind: "video", mime: "", el: vid };
      }
      // 图片：必须 original=true（width=N / original=false 缩略图不算原画质）
      var imgs = Array.prototype.slice.call(document.querySelectorAll('img[src*="image.civitai.com"]'));
      var cands = imgs.filter(function (im) { return im.naturalWidth > 100 && im.naturalHeight > 100 && ORIG.test(im.src); });
      if (cands.length) {
        cands.sort(function (a, b) { return (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight); });
        return { url: cands[0].src, kind: "image", mime: "", el: cands[0] };
      }
    } catch (e) {}
    return null;
  }

  return new Promise(function (resolve) {
    var deadline = Date.now() + 45000;
    var media = null, author = null, authorAt = 0, apiSettled = true;
    function finish() {
      resolve({ url: media.url, author: author, kind: media.kind, ext: inferExt(media.url, media.kind, media.mime) });
    }
    function tick() {
      try {
        if (!media) {
          media = findMedia();
          if (media) {
            authorAt = Date.now();
            apiSettled = false;
            fromApi().then(function (n) { apiSettled = true; if (n && !author) author = n; });
          }
        }
        if (media) {
          if (!author) author = fromMeta();
          var waited = Date.now() - authorAt;
          // 链接启发式放后面：等作者区渲染稳定，避免误取评论区的人
          if (!author && waited >= 1200) author = fromLinks(media.el);
          if (author) { finish(); return; }
          // 作者一直没出来：接口也返回了就不再等，带 null 返回（background 还有 URL 兜底）
          if (waited >= 2500 && apiSettled) { finish(); return; }
        } else if (Date.now() >= deadline) {
          resolve(null); return;
        }
      } catch (e) {}
      setTimeout(tick, media ? 250 : 400);
    }
    tick();
  });
};

// 打开 /images/<id> tab，注入取址脚本，返回 {url, author, kind, ext}，完成后关 tab
function getDetailMedia(id) {
  return new Promise(function (resolve) {
    var url = C.CIVITAI_ORIGIN + "/images/" + id;
    var tabId = null, settled = false, injectTries = 0;
    var safety = setTimeout(function () { finish(null); }, 70000);
    function finish(val) {
      if (settled) return; settled = true;
      clearTimeout(safety);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      if (tabId != null) { try { chrome.tabs.remove(tabId); } catch (e) {} }
      resolve(val);
    }
    function tryInject() {
      injectTries++;
      chrome.scripting.executeScript({ target: { tabId: tabId }, func: EXTRACT_FUNC, args: [id] }).then(function (res) {
        var r = res && res[0] && res[0].result;
        if (r && r.url) finish(r);
        else if (injectTries < 6) setTimeout(tryInject, 1500);
        else finish(null);
      }).catch(function () {
        if (injectTries < 6) setTimeout(tryInject, 1500); else finish(null);
      });
    }
    function onUpdated(tid, info) {
      if (tid !== tabId || info.status !== "complete") return;
      tryInject();
    }
    chrome.tabs.create({ url: url, active: false }, function (tab) {
      if (!tab) { finish(null); return; }
      tabId = tab.id;
      chrome.tabs.onUpdated.addListener(onUpdated);
      setTimeout(function () { if (!settled) tryInject(); }, 1500);
    });
  });
}

// ---------- 持久化任务队列 ----------
// MV3 service worker 会被随时回收，内存里的下载循环不可靠。这里把任务持久化到
// chrome.storage.local.queue，runner 单线程逐个处理，SW 重启后能从断点恢复。
// 任务状态机：queued → downloading → completed / failed / skipped；用户可置 paused。
//   queued      排队等待
//   downloading 正在取址/下载（同一时刻仅一个）
//   completed   成功（savedPath 记录 Chrome 实际落盘的绝对路径）
//   failed      失败（可重试）；code 为 "name_conflict" 表示保存位置被其他扩展改写
//   skipped     去重命中（已下载过）
//   paused      用户暂停（不参与调度，恢复后重排队）
var RUNNER_LOCK = false;   // 内存级单例：防止 pump 重入
var ACTIVE_DL = new Map(); // taskId -> chrome.downloads 的 id，用于暂停/删除时取消
var ORPHAN = null;         // SW 重启时仍在进行的下载 {taskId, downloadId, filename}（已接管等待）
var NOTICE = null;         // 面板常驻提示，目前只有 { type: "name_conflict" }，持久化在 storage.notice
var QTAIL = Promise.resolve(); // 队列「读-改-写」的串行链

function readQueue() {
  return chrome.storage.local.get({ queue: [] }).then(function (s) { return s.queue || []; });
}
function writeQueue(q) {
  return chrome.storage.local.set({ queue: q });
}
function findTask(q, id) {
  for (var i = 0; i < q.length; i++) if (q[i].id === id) return q[i];
  return null;
}
// 所有对队列的「读-改-写」都排到同一条链上，避免并发时互相覆盖
// （如 SW 启动恢复撞上新任务入队、用户暂停撞上下载收尾）。
// fn 收到队列，返回 persistAndBroadcast(q) 的 promise；返回 undefined 表示不改。
function withQueue(fn) {
  var op = QTAIL.then(function () {
    return readQueue().then(function (q) { return fn(q); });
  });
  QTAIL = op.catch(function () {});
  return op;
}

function queueStats(q) {
  var s = { total: q.length, done: 0, failed: 0, skipped: 0, active: 0, queued: 0, paused: 0, notice: NOTICE };
  q.forEach(function (t) {
    if (t.status === "completed") s.done++;
    else if (t.status === "failed") s.failed++;
    else if (t.status === "skipped") s.skipped++;
    else if (t.status === "downloading") s.active++;
    else if (t.status === "queued") s.queued++;
    else if (t.status === "paused") s.paused++;
  });
  return s;
}

// 向所有 civitai.red 标签页广播（列表/进度是全局的，不限发起页）
function broadcast(message) {
  try {
    chrome.tabs.query({ url: "*://civitai.red/*" }, function (tabs) {
      (tabs || []).forEach(function (t) {
        try { chrome.tabs.sendMessage(t.id, message, function () { void chrome.runtime.lastError; }); } catch (e) {}
      });
    });
  } catch (e) {}
}
function broadcastAll(q) {
  var s = queueStats(q);
  broadcast(C.msg("TASKS_UPDATED", { tasks: q, stats: s }));
  // 复用 PROGRESS：有进行中/排队时显示进度，否则发送 finish 让 UI 收尾
  var stage = (s.active || s.queued) ? "downloading" : (s.total ? "finish" : "idle");
  broadcast(C.msg("PROGRESS", { stage: stage, done: s.done, total: s.total, failed: s.failed, skipped: s.skipped }));
}
function persistAndBroadcast(q) {
  return writeQueue(q).then(function () { broadcastAll(q); });
}

// 设置/清除面板常驻提示（持久化 + 广播）
function setNotice(notice) {
  NOTICE = notice || null;
  return chrome.storage.local.set({ notice: NOTICE }).then(readQueue).then(broadcastAll);
}

// 单线程泵：取第一个 queued，置 downloading，处理，再泵下一个，直到没有 queued
function startRunner() {
  if (RUNNER_LOCK) return;
  RUNNER_LOCK = true;
  pump();
}
function pump() {
  var next = null;
  return withQueue(function (q) {
    for (var i = 0; i < q.length; i++) { if (q[i].status === "queued") { next = q[i]; break; } }
    if (!next) { RUNNER_LOCK = false; _existCache = null; return; } // 队列空，清去重缓存
    next.status = "downloading"; next.error = null;
    return persistAndBroadcast(q);
  }).then(function () {
    if (!next) return;
    return processTask(next).then(function () { pump(); })
      .catch(function (e) { console.warn("[civitai-dl] pump error", e); pump(); });
  });
}

// 处理单个任务：取址（有 url 直用，无则开详情页 tab）→ 去重 → 下载 → 收尾
function processTask(task) {
  return chrome.storage.local.get(DEFAULTS).then(function (s) {
    var top = C.sanitizeRelativePath(s.downloadFolder || "");
    var prep = _existCache ? Promise.resolve(_existCache) : buildExistCache(top);
    return prep.then(function (cache) { _existCache = cache; return doTask(task, top); });
  });
}
function doTask(task, top) {
  var infoP = task.url
    ? Promise.resolve({ url: task.url, kind: task.kind, ext: C.inferExtension(task.url, null, task.kind) })
    : getDetailMedia(task.id);
  return infoP.then(function (info) {
    if (!info || !info.url) return finalizeTask(task.id, { ok: false, error: "未取到媒体地址" });
    var author = resolveAuthor(task, info);
    var ext = info.ext || C.inferExtension(info.url, null, info.kind);
    var filename = joinRel(top, author, task.id + "." + ext);
    return updateTask(task.id, { url: info.url, author: author, ext: ext, filename: filename }).then(function () {
      if (existsInHistory(task.id, author)) return markSkipped(task.id);
      // 取址期间用户可能已暂停/删除：不再发起下载
      return isActive(task.id).then(function (active) {
        if (!active) return;
        console.log("[civitai-dl] task", task.id, "->", filename);
        return downloadOne(info.url, filename, task.id)
          .then(function (item) { return completeTask(task.id, filename, item); })
          .catch(function (e) {
            if (e && e.conflict) return handleNameConflict(task.id, filename, e.item);
            return finalizeTask(task.id, { ok: false, error: (e && e.message) || String(e) });
          });
      });
    });
  }).catch(function (e) { return finalizeTask(task.id, { ok: false, error: (e && e.message) || String(e) }); });
}

// 作者来源优先级：页面卡片 / 所在页 URL 得到的作者（任务自带，最可靠）→ 详情页读到的作者
// → 任务来源页 URL（/user/<name>/videos 这类页面自带作者）→ unknown
function resolveAuthor(task, info) {
  var name = (task && task.author) || (info && info.author) || C.extractUserSegment((task && task.pageUrl) || "") || "";
  return C.safeSegment(name) || "unknown";
}
function joinRel() {
  return Array.prototype.filter.call(arguments, Boolean).join("/");
}
// 任务此刻是否仍在下载中
function isActive(taskId) {
  return readQueue().then(function (q) {
    var t = findTask(q, taskId);
    return !!(t && t.status === "downloading");
  });
}

// 下载结束后的统一收尾：再校验一次真实落盘路径 → 记录实际保存位置 / 被改名则按冲突处理
function completeTask(id, filename, item) {
  if (!item || item.state !== "complete") {
    var why = item && item.error ? String(item.error) : "";
    return finalizeTask(id, { ok: false, error: "下载中断或失败" + (why ? "（" + why + "）" : "") });
  }
  if (!pathMatches(item.filename, filename)) return handleNameConflict(id, filename, item);
  var rel = actualRel(item.filename, filename);
  console.log("[civitai-dl] saved", id, "->", item.filename);
  return finalizeTask(id, { ok: true, filename: rel, savedRel: rel, savedPath: item.filename })
    .then(function () { return recordDownloaded(id, rel); })
    .then(function () { return NOTICE ? setNotice(null) : null; });
}

// 保存位置被其他扩展改写。Chrome 的规则是：所有监听 onDeterminingFilename 的扩展里，
// 按加载顺序排在最后的那个决定最终文件名——哪怕它只是注册了监听、什么都没做
// （此时退回 URL/响应头推导的默认名，落到下载目录根）。本扩展排不到最后时无法改变这个
// 结果，所以只能：1) 取消并删除这条被改名的下载（否则每下一条都会变成「下载」「下载 (1)」
// 这样的垃圾文件）；2) 任务标记失败并说明原因；3) 暂停其余排队任务，避免继续产生垃圾。
function handleNameConflict(id, filename, item) {
  var actual = item && item.filename ? baseName(item.filename) : "未知文件名";
  return discardDownload(item && item.id).then(function (gone) {
    return finalizeTask(id, { ok: false, code: "name_conflict",
      error: "保存位置被其他扩展改写（实际：「" + actual + "」" + (gone ? "，已删除" : "，请手动清理") + "），队列已暂停" });
  }).then(pauseQueueForConflict)
    .then(function () { return setNotice({ type: "name_conflict", at: Date.now() }); });
}
// 文件名冲突是全局性的（后续每个任务都会撞上）：把其余排队任务置为暂停，等用户处理后再恢复
function pauseQueueForConflict() {
  return withQueue(function (q) {
    var changed = false;
    q.forEach(function (t) { if (t.status === "queued") { t.status = "paused"; changed = true; } });
    return changed ? persistAndBroadcast(q) : undefined;
  });
}

// 终结任务：只在仍处于 downloading 时才改状态（用户若已暂停/删除则保留其意图）
function finalizeTask(id, outcome) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t) return;                         // 已被删除
    if (t.status !== "downloading") return; // 用户已暂停/删除
    delete t.code;
    if (outcome.ok) { t.status = "completed"; t.error = null; }
    else { t.status = "failed"; t.error = outcome.error || "下载失败"; if (outcome.code) t.code = outcome.code; }
    if (outcome.filename) t.filename = outcome.filename;
    if (outcome.savedPath) { t.savedPath = outcome.savedPath; t.savedRel = outcome.savedRel; }
    return persistAndBroadcast(q);
  });
}
function markSkipped(id) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t || t.status !== "downloading") return;
    t.status = "skipped"; t.error = "已下载过";
    return persistAndBroadcast(q);
  });
}
function updateTask(id, patch) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t) return;
    Object.assign(t, patch);
    return persistAndBroadcast(q);
  });
}

// ---------- 用户操作：重试 / 暂停 / 恢复 / 删除 / 批量 ----------
function taskSetStatus(id, status, extra) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t) return;
    t.status = status; if (extra) Object.assign(t, extra);
    return persistAndBroadcast(q);
  });
}
// 取消某个任务对应的原生下载。downloadId 优先取内存，SW 重启过则从持久化的在途记录里找。
function cancelNative(taskId) {
  return downloadIdOf(taskId).then(function (did) {
    if (did == null) return;
    try { chrome.downloads.cancel(did, function () { void chrome.runtime.lastError; }); } catch (e) {}
  });
}
function downloadIdOf(taskId) {
  if (ACTIVE_DL.has(taskId)) return Promise.resolve(ACTIVE_DL.get(taskId));
  return chrome.storage.local.get({ inflight: null }).then(function (s) {
    return s.inflight && s.inflight.taskId === taskId ? s.inflight.downloadId : null;
  });
}
// 先把状态落成 paused 再取消下载：收尾逻辑看到「已暂停」就不会再把任务改成失败
function taskPause(id) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t) return;
    if (t.status === "downloading" || t.status === "queued" || t.status === "failed") t.status = "paused";
    return persistAndBroadcast(q).then(function () { return cancelNative(id); });
  });
}
function taskDelete(id) {
  return withQueue(function (q) {
    var t = findTask(q, id);
    if (!t) return;
    return persistAndBroadcast(q.filter(function (x) { return x.id !== id; }))
      .then(function () { return cancelNative(id); });
  });
}
function taskRetryAll() {
  return withQueue(function (q) {
    var changed = false;
    q.forEach(function (t) {
      if (t.status === "failed" || t.status === "skipped" || t.status === "paused") { t.status = "queued"; t.error = null; changed = true; }
    });
    return changed ? persistAndBroadcast(q) : broadcastAll(q);
  });
}
function taskClearCompleted() {
  return withQueue(function (q) {
    return persistAndBroadcast(q.filter(function (t) { return t.status !== "completed" && t.status !== "skipped"; }));
  });
}
function taskClearAll() {
  return withQueue(function (q) {
    return persistAndBroadcast([]).then(function () {
      return Promise.all(q.filter(function (t) { return t.status === "downloading"; })
        .map(function (t) { return cancelNative(t.id); }));
    });
  });
}
function taskResumeAll() {
  return withQueue(function (q) {
    var changed = false;
    q.forEach(function (t) { if (t.status === "paused") { t.status = "queued"; t.error = null; changed = true; } });
    return changed ? persistAndBroadcast(q) : broadcastAll(q);
  });
}

// ---------- 启动恢复（service worker 每次启动都会执行） ----------
// Chrome 里的下载不受 SW 回收影响。启动时分两种情况：
//   a) 有「已发起但没收尾」的下载（storage.inflight）：仍在进行 → 接管等它结束；已经下完 →
//      直接收尾。都不会重复下载。
//   b) 任务卡在 downloading 但没有对应的下载记录（取址阶段被回收）→ 重新排队。
function boot() {
  return chrome.storage.local.get({ queue: [], inflight: null, notice: null }).then(function (s) {
    NOTICE = s.notice || null;
    var inf = s.inflight;
    var task = inf ? findTask(s.queue || [], inf.taskId) : null;
    if (!(inf && inf.downloadId != null && task && task.status === "downloading")) {
      if (inf) chrome.storage.local.remove("inflight");
      return requeueStuck();
    }
    return getItem(inf.downloadId).then(function (it) {
      if (!it || it.state === "interrupted") return;   // 已不存在/已中断 → 下面重新排队
      if (it.state === "complete") {                   // 已下完但没来得及收尾
        return completeTask(inf.taskId, inf.filename, it).then(function () { return clearInflight(inf.taskId); });
      }
      // 仍在下载：占住 runner 等它结束，期间不调度新任务（保持同一时刻只有一个下载）
      ORPHAN = { taskId: inf.taskId, downloadId: inf.downloadId, filename: inf.filename };
      ACTIVE_DL.set(inf.taskId, inf.downloadId);
      RUNNER_LOCK = true;
      console.log("[civitai-dl] resume in-flight download", inf.downloadId, "for task", inf.taskId);
    }).then(requeueStuck);
  }).then(function () {
    setTimeout(function () { // 略延迟，等 content script 重新连上接收广播
      readQueue().then(function (qq) {
        broadcastAll(qq);
        if (!ORPHAN && qq.some(function (t) { return t.status === "queued"; })) startRunner();
      });
    }, 800);
  }).catch(function (e) { console.warn("[civitai-dl] boot error", e); });
}
// 卡在 downloading 的任务重新排队
function requeueStuck() {
  return withQueue(function (q) {
    var dirty = false;
    q.forEach(function (t) {
      if (t.status === "downloading" && !(ORPHAN && ORPHAN.taskId === t.id)) { t.status = "queued"; t.error = "恢复中…"; dirty = true; }
    });
    return dirty ? persistAndBroadcast(q) : undefined;
  });
}
// 接管的下载结束：按正常流程收尾，然后继续跑队列
function resumeOrphan(downloadId) {
  var o = ORPHAN; ORPHAN = null;
  return getFinalItem(downloadId).then(function (it) {
    return completeTask(o.taskId, o.filename, it);
  }).catch(function (e) {
    console.warn("[civitai-dl] resume orphan error", e);
    return finalizeTask(o.taskId, { ok: false, error: (e && e.message) || String(e) });
  }).then(function () { return clearInflight(o.taskId); })
    .then(function () { RUNNER_LOCK = false; startRunner(); });
}

// ---------- 下载原语 + 文件名表决 ----------
// 关键背景（实测）：只要浏览器里有「任何一个」扩展注册了 onDeterminingFilename，
// chrome.downloads.download 的 filename 参数就不再被直接采用，而是由各监听器分别表态
// （suggest）；多个扩展同时监听时，按加载顺序「排在最后的那个」说了算——哪怕它只是注册了
// 监听却什么都没做（此时退回 URL/响应头推导出的默认文件名，落到下载目录根）。
// 应对：
//   1) 本扩展必须注册监听器，并对自己发起的每个下载都表态（不表态 = filename 被丢弃）；
//   2) 表态要稳：先按规范化 URL 匹配；对不上时只要是本扩展发起的就用在途记录；
//   3) 排在本扩展之后的扩展仍可能改写 → 目标路径确定后校验真实落盘路径，不符就按冲突处理
//      （handleNameConflict），任务不会再显示成「已完成」。
// 注意监听器必须同步表态、且不能「return true 却不调用 suggest」：实测那样会让这条下载
// 永远停在没有目标路径的状态（in_progress + 临时 .tmp 文件），既不下完也不报错。
var PENDING = new Map(); // normUrl -> 在途记录：download() 回调返回前的窗口期靠它匹配
var IN_FLIGHT = null;    // 当前在途下载的记录（同一时刻只有一个下载）
var WAITERS = new Map(); // downloadId -> resolve()，到终态（complete / interrupted）时回调
var ENDED = new Set();   // 已到终态但还没人等待的 downloadId（极小的文件会在注册等待前就完成）

function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function normUrl(u) {
  try { return new URL(String(u)).href; } catch (e) { return String(u); }
}
function baseName(p) {
  var s = String(p || "").replace(/\\/g, "/");
  return s.slice(s.lastIndexOf("/") + 1);
}
// Chrome 实际落盘路径是否就是我们要的「.../<作者>/<id>.<ext>」所在的目录。
// 只比对目录：文件名由 Chrome 最终确定（可能修正扩展名 .jpg→.mp4、重名追加 " (1)"、超长时截断），
// 这些都不算「被别的扩展改写」——别的扩展不可能碰巧把文件放进同一个「子目录/作者」目录。
// absPath 是绝对路径、rel 是相对下载目录的路径：要求 absPath 的目录部分以 "/子目录/作者" 结尾。
function pathMatches(absPath, rel) {
  var p = String(absPath || "").replace(/\\/g, "/").replace(/\/+$/, "");
  var r = String(rel || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  var pi = p.lastIndexOf("/"), ri = r.lastIndexOf("/");
  if (pi < 0 || ri < 0 || !p.slice(pi + 1)) return false;
  var dir = "/" + r.slice(0, ri).toLowerCase(); // "/子目录/作者"
  return p.slice(0, pi).toLowerCase().slice(-dir.length) === dir;
}
// 实际落盘路径里对应目标相对路径的那一段（"…/civitai/作者/id (1).mp4" -> "civitai/作者/id (1).mp4"）
function actualRel(absPath, rel) {
  var p = String(absPath || "").replace(/\\/g, "/").split("/");
  var n = String(rel || "").split("/").filter(Boolean).length;
  return p.slice(-n).join("/");
}
function getItem(id) {
  return chrome.downloads.search({ id: id }).then(function (r) { return r && r[0]; });
}
// 读终态条目：终态事件的派发与查询之间可能有极短延迟，最多再等 2s 确保读到的是终态
function getFinalItem(id, tries) {
  return getItem(id).then(function (it) {
    if (it && it.state !== "complete" && it.state !== "interrupted" && (tries || 0) < 10) {
      return new Promise(function (r) { setTimeout(r, 200); }).then(function () { return getFinalItem(id, (tries || 0) + 1); });
    }
    return it;
  });
}
function eraseDownload(id) {
  return new Promise(function (resolve) {
    chrome.downloads.erase({ id: id }, function () { void chrome.runtime.lastError; resolve(); });
  });
}
// 等下载到终态。轮询兜底：条目被移除（如用户在浏览器下载页里删除）时不会有终态事件。
// maxMs：最多等多久（用于取消后的等待，避免异常情况下卡死队列）。
function waitTerminal(id, maxMs) {
  return new Promise(function (resolve) {
    var timer = null, cap = null;
    function done() { if (timer) clearInterval(timer); if (cap) clearTimeout(cap); WAITERS.delete(id); resolve(); }
    if (ENDED.has(id)) { ENDED.delete(id); done(); return; }
    WAITERS.set(id, done);
    if (maxMs) cap = setTimeout(done, maxMs);
    timer = setInterval(function () {
      getItem(id).then(function (it) {
        if (!it || it.state === "complete" || it.state === "interrupted") done();
      });
    }, 5000);
  });
}
chrome.downloads.onChanged.addListener(function (delta) {
  if (!delta.state) return;
  var st = delta.state.current;
  if (st !== "complete" && st !== "interrupted") return;
  var w = WAITERS.get(delta.id);
  if (w) { w(); return; }
  if (IN_FLIGHT && IN_FLIGHT.downloadId === delta.id) ENDED.add(delta.id);
  if (ORPHAN && ORPHAN.downloadId === delta.id) resumeOrphan(delta.id);
});

chrome.downloads.onDeterminingFilename.addListener(function (item, suggest) {
  var rec = PENDING.get(normUrl(item.url));
  if (!rec && item.byExtensionId === chrome.runtime.id) rec = IN_FLIGHT; // 本扩展发起：URL 对不上也用在途记录
  if (rec) suggest({ filename: rec.filename, conflictAction: "uniquify" });
  // 其余情况（不是本扩展发起的下载）不表态，走浏览器默认行为
});

// 发起一次原生下载，返回 chrome.downloads 的 id。
// 先登记再发起：onDeterminingFilename 在 download() 回调拿到 id 之前就会触发，届时必须已经能查到
// 目标文件名；记录同时持久化，SW 被回收重启后仍可接管。
function startDownload(url, filename, taskId) {
  var key = normUrl(url);
  var rec = { taskId: taskId == null ? null : taskId, url: url, filename: filename, downloadId: null, startedAt: Date.now() };
  PENDING.set(key, rec);
  IN_FLIGHT = rec;
  return chrome.storage.local.set({ inflight: rec }).then(function () {
    return new Promise(function (resolve, reject) {
      try {
        chrome.downloads.download({ url: url, filename: filename, conflictAction: "uniquify", saveAs: false }, function (id) {
          var err = chrome.runtime.lastError;
          PENDING.delete(key);
          if (err || id === undefined) { reject(new Error((err && err.message) || "下载发起失败")); return; }
          rec.downloadId = id;
          console.log("[civitai-dl] queued", id, "->", filename);
          if (rec.taskId != null) ACTIVE_DL.set(rec.taskId, id);
          chrome.storage.local.set({ inflight: rec });
          resolve(id);
        });
      } catch (e) { PENDING.delete(key); reject(e); }
    });
  });
}
// 等下载的目标路径确定下来再校验。download() 刚回调时 Chrome 还没确定目标路径（filename 为空，
// 数据先落到 <guid>.tmp 临时文件），要等文件名表决结束后才有最终路径。被改名则 reject { conflict: true, item }
function verifyTarget(id, filename) {
  var tries = 0;
  function attempt() {
    return getItem(id).then(function (it) {
      if (!it) throw new Error("下载未能创建");
      var tmp = /\.tmp$/i.test(baseName(it.filename)); // 还在临时文件上 = 目标路径未确定
      if ((!it.filename || tmp) && it.state === "in_progress" && tries < 100) { tries++; return delay(100).then(attempt); }
      if (!it.filename || tmp) throw new Error("未能确定保存路径");
      if (!pathMatches(it.filename, filename)) {
        var e = new Error("name conflict");
        e.conflict = true; e.item = it;
        throw e;
      }
    });
  }
  return attempt();
}
// 清掉在途记录：只清属于自己的那条（自检与正式任务共用同一个记录位）
function clearInflight(taskId) {
  PENDING.clear(); IN_FLIGHT = null;
  if (taskId != null) ACTIVE_DL.delete(taskId);
  return chrome.storage.local.get({ inflight: null }).then(function (s) {
    if (s.inflight && s.inflight.taskId === taskId) return chrome.storage.local.remove("inflight");
  });
}
// 触发一次原生下载并等到结束，返回最终的 DownloadItem。保存位置被改写则 reject { conflict: true, item }
function downloadOne(url, filename, taskId) {
  var id = null;
  return startDownload(url, filename, taskId)
    .then(function (did) {
      id = did;
      return verifyTarget(id, filename); // 刚确定目标路径就校验：被改名就别浪费流量等它下完
    })
    .then(function () { return waitTerminal(id); })
    .then(function () { return getFinalItem(id); })
    .then(function (item) {
      // 用户在下载途中暂停/删除了任务：把这条已取消的下载从浏览器历史里清掉
      return isActive(taskId).then(function (active) {
        if (!active && item && item.state !== "complete") return eraseDownload(id).then(function () { return item; });
        return item;
      });
    }, function (e) {
      // 下载已发起但后续出错（被改名的情况由 handleNameConflict 负责清理）：别把这条下载丢在浏览器里
      if (id == null || (e && e.conflict)) throw e;
      return cancelDownload(id).then(function () { return eraseDownload(id); }).then(function () { throw e; });
    })
    .finally(function () { return clearInflight(taskId); });
}
function cancelDownload(id) {
  return new Promise(function (resolve) {
    chrome.downloads.cancel(id, function () { void chrome.runtime.lastError; resolve(); });
  }).then(function () { return waitTerminal(id, 8000); });
}
// 丢弃一条由本扩展发起的下载：还在下的先取消，再删文件、从浏览器下载历史移除。返回文件是否已清理。
// 实测注意：被取消的下载，Chrome 自己会删掉未下完的临时文件，但 DownloadItem.exists 不会及时更新，
// 不能拿 exists 判断；已下完的用 removeFile 删（只有 complete 状态允许删）。
function discardDownload(id) {
  if (id == null) return Promise.resolve(true);
  return getItem(id).then(function (it) {
    if (!it) return true;
    return (it.state === "in_progress" ? cancelDownload(id) : Promise.resolve())
      .then(function () { return getItem(id); })
      .then(function (cur) {
        if (!cur) return true;
        var p = cur.state === "complete"
          ? new Promise(function (resolve) { chrome.downloads.removeFile(id, function () { resolve(!chrome.runtime.lastError); }); })
          : Promise.resolve(cur.state === "interrupted"); // 取消后临时文件由 Chrome 清掉
        return p.then(function (gone) { return eraseDownload(id).then(function () { return gone; }); });
      });
  });
}

// ---------- 下载自检 ----------
// 用一个内嵌的 1x1 PNG（data URL，不依赖网络）走一遍与正式下载完全相同的管线
// （登记 → 发起 → 文件名表决 → 校验落盘路径），然后把测试文件删掉。
// 用来确认当前浏览器里没有别的扩展在改写下载文件名。
// 注意不能用扩展自带的图标：chrome.downloads 下载 chrome-extension:// 资源会 NETWORK_FAILED。
var SELF_TEST_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
function selfTest() {
  if (RUNNER_LOCK || ORPHAN) return Promise.resolve({ ok: false, error: "下载进行中，请等队列空闲后再自检" });
  var id = null, filename = "";
  return chrome.storage.local.get(DEFAULTS).then(function (s) {
    filename = joinRel(C.sanitizeRelativePath(s.downloadFolder || ""), "_cvdl_selftest.png");
    return startDownload(SELF_TEST_PNG, filename, null);
  }).then(function (did) {
    id = did;
    return waitTerminal(id).then(function () { return getFinalItem(id); });
  }).then(function (item) {
    var complete = !!item && item.state === "complete";
    var mismatch = complete && !pathMatches(item.filename, filename);
    var result = {
      ok: complete && !mismatch, conflict: mismatch, expected: filename,
      actual: item && item.filename ? item.filename : "（下载未完成）",
      error: (item && item.error) || null,
      removed: false
    };
    return discardDownload(id).then(function (gone) {
      result.removed = gone;
      return setNotice(result.conflict ? { type: "name_conflict", at: Date.now() } : null);
    }).then(function () { return result; });
  }).catch(function (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }).then(function (r) { return clearInflight(null).then(function () { return r; }); });
}

// 打开浏览器的「下载设置」页。浏览器规定扩展只能写入 Chrome 下载目录及其子文件夹，
// 要换根目录只能在这里改（扩展无法静默写到下载目录之外）。
function openDownloadSettings(cb) {
  chrome.tabs.create({ url: "chrome://settings/downloads" }, function () {
    if (chrome.runtime.lastError) {
      chrome.tabs.create({ url: "chrome://settings" }, function () { cb(!chrome.runtime.lastError); });
    } else cb(true);
  });
}

boot();

// ---------- 消息路由 ----------
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.type) return;

  if (msg.type === "PING") { sendResponse({ ok: true, pong: Date.now() }); return; }
  if (msg.type === "PAGE_INFO") { sendResponse({ ok: true }); return; }

  // content 发来要下载的任务（id 列表，或 {id,url,author} 列表）→ 入队
  if (msg.type === "DOWNLOAD_IDS") {
    var raw = (msg.payload && (msg.payload.tasks || msg.payload.ids)) || [];
    // 统一成 {id, url?, author?, kind?, pageUrl?}
    var incoming = raw.map(function (x) {
      if (typeof x === "string") return { id: x };
      return { id: x.id, url: x.url || null, author: x.author || null, kind: x.kind || null, pageUrl: x.pageUrl || null };
    }).filter(function (x) { return !!x.id; });
    if (!incoming.length) { sendResponse({ ok: false, error: "no ids" }); return; }
    withQueue(function (q) {
      var existing = {};
      q.forEach(function (t) { existing[t.id] = 1; });
      var now = Date.now();
      incoming.forEach(function (x, i) {
        if (existing[x.id]) return; // 同 id 不重复入队
        q.push({ id: x.id, url: x.url || null, author: x.author || null, kind: x.kind || null, pageUrl: x.pageUrl || null,
          status: "queued", addedAt: now + i, error: null });
      });
      return persistAndBroadcast(q);
    }).then(function () {
      startRunner();
      sendResponse({ ok: true, count: incoming.length });
    }).catch(function (e) { sendResponse({ ok: false, error: e.message }); });
    return true; // async
  }

  // 查询当前任务列表（弹窗/设置页用）
  if (msg.type === "QUERY_TASKS") {
    readQueue().then(function (q) {
      sendResponse({ ok: true, tasks: q, stats: queueStats(q) });
    });
    return true;
  }

  // 单个任务操作
  if (msg.type === "TASK_RETRY") { taskSetStatus(msg.payload.id, "queued", { error: null }).then(function () { startRunner(); }).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_PAUSE") { taskPause(msg.payload.id).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_RESUME") { taskSetStatus(msg.payload.id, "queued", { error: null }).then(function () { startRunner(); }).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_DELETE") { taskDelete(msg.payload.id).then(function () { sendResponse({ ok: true }); }); return true; }

  // 批量操作
  if (msg.type === "TASK_RETRY_ALL") { taskRetryAll().then(function () { startRunner(); }).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_RESUME_ALL") { taskResumeAll().then(function () { startRunner(); }).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_CLEAR_COMPLETED") { taskClearCompleted().then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "TASK_CLEAR_ALL") { taskClearAll().then(function () { sendResponse({ ok: true }); }); return true; }

  // 设置页：查询/清除已下载记录
  if (msg.type === "QUERY_HISTORY") {
    readHistory().then(function (hist) {
      sendResponse({ ok: true, count: Object.keys(hist).length });
    });
    return true;
  }
  if (msg.type === "CLEAR_HISTORY") {
    clearHistory().then(function () { sendResponse({ ok: true, count: 0 }); });
    return true;
  }

  // 设置页：下载自检 / 更改 Chrome 下载目录 / 打开下载文件夹 / 打开设置页 / 关闭面板提示
  if (msg.type === "SELF_TEST") { selfTest().then(function (r) { sendResponse(r); }); return true; }
  if (msg.type === "DISMISS_NOTICE") { setNotice(null).then(function () { sendResponse({ ok: true }); }); return true; }
  if (msg.type === "OPEN_OPTIONS") {
    try { chrome.runtime.openOptionsPage(function () { sendResponse({ ok: !chrome.runtime.lastError }); }); }
    catch (e) { sendResponse({ ok: false, error: e.message }); }
    return true;
  }
  if (msg.type === "OPEN_DOWNLOAD_SETTINGS") { openDownloadSettings(function (ok) { sendResponse({ ok: ok }); }); return true; }
  if (msg.type === "OPEN_DOWNLOAD_FOLDER") {
    try { chrome.downloads.showDefaultFolder(); } catch (e) {}
    sendResponse({ ok: true }); return;
  }

  if (msg.type === "NOTIFY") {
    try {
      chrome.notifications.create("civitai_" + Date.now(), {
        type: "basic", iconUrl: "icons/icon-128.png",
        title: (msg.payload && msg.payload.title) || "Civitai 下载",
        message: (msg.payload && msg.payload.message) || ""
      });
    } catch (e) {}
    sendResponse({ ok: true }); return;
  }

  function forwardToActiveTab(message) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tid = tabs[0] && tabs[0].id;
      if (tid == null) { sendResponse({ ok: false }); return; }
      chrome.tabs.sendMessage(tid, message, function (resp) { void chrome.runtime.lastError; sendResponse(resp || { ok: false }); });
    });
  }

  if (msg.type === "QUERY_SELECTION") { forwardToActiveTab(msg); return true; }
  if (msg.type === "QUERY_PAGE_TYPE") {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = tabs[0] && tabs[0].url;
      sendResponse({ ok: true, type: C.detectPageType(url), url: url });
    });
    return true;
  }
  if (msg.type === "ACTION_TOGGLE_SELECT" || msg.type === "ACTION_SELECT_ALL"
      || msg.type === "ACTION_SELECT_VIDEOS" || msg.type === "ACTION_SELECT_IMAGES"
      || msg.type === "ACTION_INVERT" || msg.type === "ACTION_CLEAR"
      || msg.type === "ACTION_DOWNLOAD") {
    forwardToActiveTab(msg);
    return true;
  }
});
