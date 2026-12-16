/* options.js */
var C = window.CivitaiCore;
function $(id) { return document.getElementById(id); }
var DEFAULTS = { downloadFolder: "civitai" };

function load() {
  chrome.storage.local.get(DEFAULTS, function (s) {
    $("folder").value = s.downloadFolder || "";
    updatePreview();
  });
  loadHistory();
}
// 输入 -> 实际生效的子目录（逐段清洗；非法字符、"."、".." 会被去掉）
function cleanFolder() {
  return C.sanitizeRelativePath($("folder").value);
}
function updatePreview() {
  var folder = cleanFolder();
  $("preview").textContent = "预览路径：Chrome 下载目录/" + (folder ? folder + "/" : "") + "<作者>/<id>.<ext>";
}
function save() {
  var folder = cleanFolder();
  $("folder").value = folder; // 回写成实际生效的值
  chrome.storage.local.set({ downloadFolder: folder }, function () {
    var el = $("saved"); el.style.display = "inline";
    setTimeout(function () { el.style.display = "none"; }, 1500);
    updatePreview();
  });
}

// 更改 Chrome 下载目录 / 打开下载文件夹：都要经 background（tabs / downloads API 只在后台可用）
function openDownloadSettings() { C.sendBg("OPEN_DOWNLOAD_SETTINGS").catch(function () {}); }
function openDownloadFolder() { C.sendBg("OPEN_DOWNLOAD_FOLDER").catch(function () {}); }

// 下载自检：background 会用扩展自带的小文件走一遍真实下载流程，校验落盘路径后把它删掉
function selfTest() {
  var out = $("selftest-result");
  $("selftest").disabled = true;
  out.className = "result";
  out.textContent = "";
  C.sendBg("SELF_TEST").then(function (r) {
    if (r && r.ok) {
      out.className = "result ok";
      out.textContent = "✓ 自检通过：文件正确落到了 " + r.actual;
    } else if (r && r.conflict) {
      out.className = "result bad";
      out.textContent = "✗ 自检失败：文件应保存到「" + r.expected + "」，实际被存为「" + r.actual + "」" +
        (r.removed ? "（测试文件已删除）" : "（请手动删除该测试文件）") +
        "。说明浏览器里有其他扩展接管了下载文件名。请在扩展管理页停用下载管理器 / 视频嗅探类扩展（如 IDM、迅雷、FDM、Motrix、DownThemAll、Video DownloadHelper）后重新自检。";
    } else {
      out.className = "result bad";
      out.textContent = "自检未能完成：" + ((r && (r.error || r.actual)) || "后台没有响应");
    }
  }).catch(function (e) {
    out.className = "result bad";
    out.textContent = "自检未能完成：" + e.message;
  }).then(function () { $("selftest").disabled = false; });
}

// 已下载记录（去重）：显示数量 + 清除
function loadHistory() {
  chrome.runtime.sendMessage({ type: "QUERY_HISTORY", payload: {} }, function (resp) {
    if (chrome.runtime.lastError || !resp) return;
    $("hist-count").textContent = "已记录 " + (resp.count || 0) + " 项";
  });
}
function clearHistory() {
  if (!confirm("确定清除全部已下载记录吗？清除后已下载过的内容可被再次下载。")) return;
  chrome.runtime.sendMessage({ type: "CLEAR_HISTORY", payload: {} }, function () {
    loadHistory();
  });
}

$("save").addEventListener("click", save);
$("folder").addEventListener("input", updatePreview);
$("folder").addEventListener("keydown", function (e) { if (e.key === "Enter") save(); });
$("open-dl-settings").addEventListener("click", openDownloadSettings);
$("open-dl-folder").addEventListener("click", openDownloadFolder);
$("selftest").addEventListener("click", selfTest);
$("clear-hist").addEventListener("click", clearHistory);
document.addEventListener("DOMContentLoaded", load);
