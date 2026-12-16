<div align="center">

# 🎨 Civitai.red 批量下载助手

**A Chrome extension for batch-selecting and downloading images / videos from [civitai.red](https://civitai.red), organized into `作者/id.格式` folders.**

中文 · [English](README.en.md) · [免责声明](#-免责声明disclaimer)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4.svg)](https://developer.chrome.com/docs/extensions/)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-34A853.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Platform](https://img.shields.io/badge/Platform-Chrome%20%2F%20Edge%20%2F%20Brave-lightgrey.svg)](#)

</div>

> 在 civitai.red 列表页 / post 页**批量勾选图片和视频，一键下载**，文件按「子目录 / 作者 / id.扩展名」自动归类，省去逐个右键另存的麻烦。

---

## ✨ 功能特性

- ✅ **批量勾选下载**：单击切换 / `Shift + 点`区间多选 / 全选 / 仅视频 / 仅图片 / 反选 / 清空
- ✅ **原始画质**：post 页直接读 DOM 原图/原视频地址，不重新转码压缩；列表页自动开详情页取址
- ✅ **自动归类**：按 `子目录 / 作者 / id.ext` 分文件夹保存，子目录支持多级（如 `civitai/视频/收藏`）
- ✅ **作者识别**：优先取卡片和所在页面 URL（`/user/<name>/videos`）里的作者，取不到再读详情页
- ✅ **下载队列**：任务持久化，可重试 / 暂停 / 恢复 / 删除；后台被浏览器回收后自动续上，不重复下载
- ✅ **保存位置校验**：每个文件下载后校验真实落盘路径；被其他扩展改写文件名时会明确报错，不会误报「已完成」
- ✅ **智能去重**：已在下载目录里的媒体自动跳过，避免重复下载
- ✅ **可拖动悬浮面板**：面板可拖到任意位置并记住，双击标题栏恢复默认
- ✅ **右键另存**：在任意图片/视频上点右键即可下载该单张
- ✅ **原生下载**：使用浏览器原生 `chrome.downloads`，无 CORS 限制、自带正确 Referer
- ✅ **SPA 适配**：MutationObserver 自动处理懒加载、路由切换、新增卡片

---

## 📦 安装

由于本扩展未上架 Chrome 应用商店，请以「开发者模式」加载：

1. 下载 / Clone 本仓库到本地。
2. 打开 Chrome，地址栏输入 `chrome://extensions`。
3. 右上角打开 **「开发者模式 / Developer mode」** 开关。
4. 点击 **「加载已解压的扩展程序 / Load unpacked」**，选择仓库根目录（`manifest.json` 所在的目录）。
5. 扩展图标会出现在工具栏。打开 [civitai.red](https://civitai.red) 并登录后即可使用。

> 💡 **Edge / Brave 等 Chromium 内核浏览器**同样适用，安装方式一致（Edge 在 `edge://extensions`）。
>
> ⚠️ **若每个文件都弹出「另存为」窗口**：请到 `chrome://settings/downloads` 关闭「下载前询问每个文件的保存位置 / Ask where to save each file before downloading」。
>
> 💡 **更新扩展代码后**（重新加载扩展之后），已经打开的 civitai.red 标签页需要**刷新**才会用上新的页面脚本。

---

## 🚀 使用方法

### 方式一：勾选 + 批量下载（列表页 / post 页）

1. 打开 civitai.red 的列表页（如 `/images`、`/user/<name>/videos`）或 post 页，页面右侧会出现悬浮面板 **「Civitai 下载」**。
2. 点 **「开启选择模式」**，卡片左上角出现复选框。单击勾选想要的图片/视频；按住 `Shift` 再点另一张可**区间多选**。
3. 面板里可以 **全选 / 仅视频 / 仅图片 / 反选 / 清空**，并查看「已勾选 N 项」。工具栏的扩展图标弹窗也能完成同样的操作。
4. 点 **「下载所选」**。展开面板里的 **「下载列表」** 可以查看每个任务的状态，并重试 / 暂停 / 恢复 / 删除；鼠标悬停在已完成的任务上可以看到文件的实际保存位置。
5. 面板标题栏可以**拖动**到任意位置（会记住），**双击标题栏**恢复默认位置。

文件保存到 `Chrome 下载目录 / 子目录 / 作者 / id.ext`，见下文「保存路径」。

### 方式二：右键另存（任意图片/视频）

在网页上的图片或视频上点 **右键 → 「Civitai：另存此图/视频（原始质量）」**，扩展会读取该元素的原始地址（缺则自动打开详情页获取），下载到与方式一相同的目录结构。

> ⚠️ 必须在**已登录 civitai.red 的标签页**里操作（登录 Cookie 在该页生效）。

---

## 📁 保存路径

```
<Chrome 下载目录> / <子目录> / <作者> / <媒体id>.<扩展名>
```

| 字段       | 说明                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------- |
| **子目录** | 设置页可改，默认 `civitai`，支持多级（如 `civitai/视频/收藏`）；留空则直接 `下载目录 / 作者 / id.ext` |
| **作者**   | 优先取卡片 / 所在页面 URL（`/user/<name>/…`）里的作者，其次取详情页的作者信息；都识别不到时归入 `unknown` |
| **文件名** | `<媒体id>.<扩展名>`，如 `110915488.jpg`、`48496093.mp4`                                         |

> 💡 浏览器规定扩展只能写入 **Chrome 下载目录**及其子文件夹，无法静默写到别的位置。想把文件放到别的磁盘或文件夹，需要在浏览器的下载设置里更改下载目录（对浏览器里所有下载生效）——设置页提供了「更改 Chrome 下载目录」按钮直达。

---

## ⚙️ 设置

点击工具栏图标 → **「打开设置」**，或点悬浮面板标题栏的 ⚙：

- **保存子目录**：可写多级，留空则不建子目录。
- **更改 Chrome 下载目录 / 打开下载文件夹**：见上文「保存路径」。
- **下载自检**：下载一个测试文件并立即删除，用来确认文件能正常落到「子目录/」下（见下文常见问题）。
- **已下载记录（去重）**：查看数量，一键清除。

---

## ❓ 常见问题

<details>
<summary><b>文件没进「作者」目录，而是散落在下载目录根目录？</b></summary>

先看面板「下载列表」里的任务状态：

- 任务显示**失败**并提示「保存位置被其他扩展改写」：这是浏览器里**另一个扩展**接管了下载文件名。Chrome 的规则是：所有监听下载文件名的扩展里，按加载顺序排在最后的那个说了算——哪怕它只是注册了监听、什么都没做。常见的是下载管理器、视频嗅探类扩展（IDM、迅雷、FDM、Motrix、DownThemAll、Video DownloadHelper 等），**同时装了本扩展的另一个副本**也会这样。本扩展抢不到这个顺序，能做的是把问题明确报出来：被改名的文件会被删除、队列自动暂停。

  处理：到 `chrome://extensions` 停用这类扩展（或删掉重复的本扩展副本），在设置页点「开始自检」确认通过，再回面板点「重试全部 / 恢复全部」。

- 任务显示**已完成**：鼠标悬停在任务上可以看到实际保存位置。如果文件确实不在预期目录，请提 Issue 并附上后台（Service Worker）控制台日志。

</details>

<details>
<summary><b>作者显示 unknown？</b></summary>

作者优先取卡片和页面 URL，取不到再读详情页。如果在 `/user/<name>/videos` 这类页面仍显示 unknown，请**刷新 civitai 标签页**让新的页面脚本生效，再重新勾选下载。

</details>

<details>
<summary><b>下载队列中断后要从头来过吗？</b></summary>

不用。下载队列是持久化的：浏览器后台被回收后，正在下载的文件会自动接管、不会重复下载；没下完的任务会自动重新排队。被暂停的任务点「恢复全部」即可继续。

</details>

---

## 🧩 目录结构

```
civitai-downloader-chrome-extension/
├── manifest.json          # MV3：downloads/storage/scripting/tabs/notifications/contextMenus
├── civitai-core.js        # 纯函数共享（页面识别、id 提取、作者名、路径构建）
├── background.js          # service worker：持久化下载队列 + 文件名表决与落盘校验 + 右键菜单 + 消息路由
├── content.js             # 页面注入：可拖动悬浮面板 + 勾选 / 区间多选 + 作者识别 + 下载列表
├── content.css            # 复选框 / 悬浮面板样式
├── popup.html / popup.js  # 工具栏弹窗
├── options.html / options.js  # 设置页（子目录 / 下载目录 / 下载自检 / 去重记录）
├── gen-icons.js           # 生成图标（node gen-icons.js）
└── icons/                 # 16/32/48/128 PNG
```

### 给后续维护者

- `civitai-core.js`：纯函数（页面识别、id 提取、作者名、文件名/扩展名、路径构建），被多页面共享。
- `content.js`：注入可拖动悬浮面板 + 复选框，SPA 路由 & 懒加载（MutationObserver）；Shift 区间多选；作者识别（卡片链接 → 向上找卡片外的作者行 → 页面 URL → 标题）；右键另存；把 `{id, url, author, kind, pageUrl}` 发给 background。
- `background.js`：任务队列持久化在 `chrome.storage.local.queue`，单线程逐个处理；取址（有 url 直用 / 无则开详情页 tab 注入脚本读原址）。下载时用 `onDeterminingFilename` 为自己的下载「表决」文件名，目标路径确定后校验真实落盘位置，被其他扩展改写则按冲突处理（`handleNameConflict`）。service worker 每次启动做恢复（`boot`），接管仍在进行中的下载，避免重复下载。

---

## 🤝 贡献

欢迎提 Issue 和 PR！请先在 Issue 中描述问题或建议，便于讨论方向。

1. Fork 本仓库
2. 新建分支 `git checkout -b feature/your-feature`
3. 提交修改 `git commit -m "feat: ..."`
4. 推送 `git push origin feature/your-feature`
5. 发起 Pull Request

---

## 📜 开源协议

本项目基于 [MIT License](LICENSE) 开源，可自由使用、修改、分发。

---

## ⚖️ 免责声明 / Disclaimer

### 🇨🇳 中文

**使用本扩展即视为您已阅读并同意以下条款：**

1. **本项目与 Civitai 无任何关联。** 本扩展是独立开发的第三方工具，Civitai（civitai.red / civitai.com）及其关联公司未参与开发、未提供赞助、未授权或背书本项目。所有商标、Logo、名称版权归原所有者所有。

2. **仅供个人学习与研究使用。** 本扩展仅用于个人合法的、已获得授权的内容的批量整理与下载，方便用户管理自己有权使用的资源。

3. **用户自行承担使用风险与法律责任。** 本扩展不存储、不中转、不上传任何内容，所有下载行为均发生在用户本人的浏览器与 Civitai 服务器之间。用户须对自己下载、使用、传播的内容及其合法性（包括但不限于**版权 / 著作权、肖像权、隐私权、未成年保护、当地法律法规**）负全部责任。作者不对任何因使用或滥用本扩展造成的直接或间接损失负责。

4. **请遵守目标网站条款与 `robots.txt`。** 使用前请阅读并遵守 [civitai.red](https://civitai.red) 的服务条款（Terms of Service）、内容政策与速率限制。请勿用于商业用途、大规模爬取、突破访问控制、规避付费或其他违反网站规则与法律法规的行为。

5. **内容合规提醒。** 您下载的内容如涉及他人受版权保护的素材，请遵守相应许可证（如 Civitai 模型/图片页标注的许可协议），在许可范围内使用。涉及真人肖像的内容请确认已获得相应授权。**严禁**下载、存储或传播任何违法内容，包括但不限于儿童性虐待材料（CSAM）、非自愿的隐私内容等。

6. **不保证可用性。** 本扩展依赖网站页面结构，Civitai 改版可能导致功能失效，作者无义务持续维护，亦不保证任何版本的可用性与正确性。

7. **侵权请联系移除。** 若您是内容权利人，认为本扩展侵害了您的合法权益，请通过 [Issue](../../issues) 或邮件联系作者，核实后将配合处理。**注意：本项目本身不托管任何受版权保护的媒体文件。**

**继续安装或使用本扩展，即表示您已理解并接受上述全部条款。如不同意，请立即卸载并停止使用。**

### 🇬🇧 English

**By installing or using this extension, you agree to the following:**

1. **No affiliation with Civitai.** This is an independent, third-party tool. Civitai (civitai.red / civitai.com) and its affiliates did not develop, sponsor, authorize, or endorse this project. All trademarks, logos, and brand names are the property of their respective owners.

2. **For personal, lawful use only.** This extension is intended to help individuals organize and download content they are **authorized** to access.

3. **You assume all risk and responsibility.** This extension does not store, proxy, or re-upload any content — all downloads happen directly between your browser and Civitai's servers. **You are solely responsible** for the legality of the content you download, use, or distribute, including but not limited to **copyright, rights of publicity, privacy, protection of minors, and your local laws**. The author is not liable for any direct or indirect damages arising from the use or misuse of this extension.

4. **Respect the target site's Terms.** Please read and comply with civitai.red's Terms of Service, content policies, and rate limits. Do **not** use this tool for commercial scraping, large-scale automation, access-control circumvention, payment bypass, or any activity that violates the website's rules or applicable law.

5. **Content compliance.** If downloaded content involves copyrighted works, follow the corresponding license (e.g., the license stated on the Civitai model/image page). For content involving real persons, ensure you have proper authorization. **It is strictly prohibited** to download, store, or distribute any illegal content, including but not limited to CSAM and non-consensual intimate content.

6. **No warranty.** This extension depends on the website's page structure; site changes may break functionality. The author is under no obligation to maintain it and provides no guarantee of availability or correctness.

7. **Takedown requests.** If you are a rights holder and believe this project affects your legitimate rights, contact the author via [Issues](../../issues) or email. **Note: this project does not host any copyrighted media files itself.**

**By continuing to install or use this extension, you acknowledge that you have read and accepted all of the above terms. If you do not agree, please uninstall and stop using it immediately.**

---

<div align="center">

<sub>Built with ❤️ for the Civitai community. Use responsibly.</sub>

</div>
