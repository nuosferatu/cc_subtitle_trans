# CC 字幕翻译

一款 Chrome 扩展，使用 DeepSeek 将 YouTube 英文 CC 字幕翻译成简体中文，在播放器中同步显示双语字幕。

## 功能

- **双语字幕**：分别调整原文和译文的字体、字号与颜色，预览排版，设置字幕位置和背景透明度。
- **渐进式翻译**：优先翻译当前字幕，按播放进度提前翻译后续内容。也可以点击闪电按钮，提前翻译整段视频。
- **翻译记录**：按视频保存原文和译文，支持搜索、点击时间戳跳转、查看 Token 用量、批量补译和删除。

## 架构

- **播放器脚本**获取 YouTube 字幕和时间轴，跟随播放进度显示双语字幕。
- **后台服务（Service Worker）**调度翻译任务。后台批次串行执行，当前播放的字幕可以优先请求。
- **Pi Durable 和 Pi AI** 管理会话、模型调用与工具执行。两份 Skill 指导 DeepSeek 连贯翻译并按时间轴断句。
- **Chrome 本地存储和 IndexedDB** 保存设置、API Key、字幕与翻译记录。已保存的译文会直接复用。

## 截图

| 字幕样式 | 字幕布局 | AI 设置 |
| :---: | :---: | :---: |
| ![字幕样式与双语预览](./docs/screenshots/style.jpg) | ![字幕布局](./docs/screenshots/layout.jpg) | ![AI 设置](./docs/screenshots/ai.jpg) |

![翻译记录与字幕时间轴](./docs/screenshots/history.jpg)

## 安装与使用

1. 下载并解压项目。在 Chrome 打开 `chrome://extensions/`，开启「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的 `extension` 文件夹。
3. 打开扩展，在「AI」中填写自己的 [DeepSeek API Key](https://platform.deepseek.com/)，打开「开启翻译」。
4. 在 YouTube 播放视频并开启英文 CC 字幕。默认使用全部原文作为上下文，局部预翻译后续字幕。

翻译时，扩展会将待译字幕和相关上下文发送给 DeepSeek，使用你的 API 额度。

**升级时**请在原目录更新文件，然后在扩展管理页点击「重新加载」。请保留该目录，卸载扩展会删除本地记录。
