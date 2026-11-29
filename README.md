# HTML 标注助手

在浏览器打开 HTML 页面后选中文字、写下修改说明，再把标注和定位信息复制给 Agent，帮助 Agent 找到需要修改的内容。

## 功能

- 选中页面文字并添加修改说明。
- 在页面上查看、编辑、删除标注。
- 复制包含原文、修改说明、CSS 选择器、XPath 和 JSON 的 Agent 任务说明。
- 导出 JSON，或导出可重新打开并保留标注的 HTML 副本。
- 跨多个行内元素的选区按原页面结构标注。

## 安装

### 方式一：下载发布包（推荐）

1. 打开 [Releases](https://github.com/shumiao01/html-annotator-extension/releases/latest) 页面，下载最新的 `html-annotator-extension-v*.zip`。
2. 解压到任意**固定的目录**。解压后该目录内应直接包含 `manifest.json`；请勿删除或移动该目录，否则扩展会失效。
3. 在 Chrome 地址栏打开 `chrome://extensions`。
4. 开启右上角的“开发者模式”。
5. 点击“加载已解压的扩展程序”，选择第 2 步解压出的文件夹。
6. 如果要标注本地 HTML 文件，在扩展详情页开启“允许访问文件 URL”。
7. 打开目标 HTML 页面并刷新。

### 方式二：克隆源码（适合开发者）

```bash
git clone https://github.com/shumiao01/html-annotator-extension.git
```

然后从方式一的第 3 步开始操作，在第 5 步选择克隆下来的仓库目录。

更新扩展代码后，在 `chrome://extensions` 点击扩展的刷新按钮，再刷新已打开的页面。

## 使用

1. 在网页上选中要修改的文字。
2. 点击选区旁的“＋ 标注选中文字”。
3. 输入给 Agent 的修改说明并保存。
4. 点击浏览器工具栏中的扩展图标，再点击“复制给 Agent”。
5. 将复制的内容粘贴给 Agent，并确保 Agent 可以读取待修改的 HTML 源文件。

也可以从扩展弹窗导出 JSON，或下载带标注的 HTML 副本。副本适合保存标注或重新打开查看。

## 数据与文件说明

标注暂存在当前页面的 DOM 中。刷新未导出的原页面或关闭页面后，标注可能消失。导出的 HTML 是一个新副本，不会覆盖原文件。复制给 Agent 的内容包含定位信息和页面地址，但不会自动把本地源文件发送给 Agent。要让 Agent 修改代码，需要在 Agent 可访问的工作区中打开源文件或项目。

扩展在浏览器本地处理标注，不会将页面内容上传到服务器。复制功能会把标注文本写入系统剪贴板，导出功能会通过浏览器下载文件。

## 权限说明

- `activeTab` 用于与当前活动页面交互。
- `downloads` 用于保存 JSON 和带标注的 HTML 文件。
- `clipboardWrite` 用于复制 Agent 任务说明。
- 页面访问权限用于将标注界面注入网页。访问本地文件还需要在 Chrome 扩展详情中单独开启“允许访问文件 URL”。

浏览器内部页面（例如 `chrome://`）和 Chrome 网上应用店页面不允许扩展注入内容脚本。

## 项目文件

- `manifest.json` 扩展配置和权限声明。
- `content.js` 页面标注、状态同步和导出逻辑。
- `content.css` 页面高亮样式。
- `popup.html`、`popup.js`、`popup.css` 扩展弹窗。
- `icons/` 扩展图标。
- `examples/annotator-demo.html` 可用于试用的示例页面。

## 许可证

本项目使用 MIT License，详见 [LICENSE](LICENSE)。
