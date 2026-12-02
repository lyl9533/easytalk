# EasyTalk 维护指南

## 应用职责

| 文件 | 职责 |
| --- | --- |
| `src/app.ts` | 初始化、导航与各服务之间的协调。 |
| `src/config.ts` | 网站名称、仓库、部署网址和推广开关。 |
| `src/i18n/` | 简体中文和英文字典、插值、界面语言选择和文案更新。 |
| `src/services/practice.service.ts` | 练习进度、重复和完成流程。 |
| `src/services/audio.service.ts` | 合成语音、麦克风和回放。 |
| `src/services/data.service.ts` | 题库、历史、录音、IndexedDB 和连续练习统计。 |
| `src/services/collection.service.ts`、`my-sentences.service.ts` | 问答集和自定义句子的各自流程。 |

界面语言写入 `easytalk_ui_locale`。练习语种沿用 `shadow_language`，控制题库与声音。跟读中的完成语音延续英文播报，完成页按界面语言显示。例句、用户输入、录音和问答集的原始内容保留其语言。

新增文案时，在英文和中文词典中添加同一个键。静态元素绑定 `data-i18n`，属性使用 `data-i18n-placeholder`、`data-i18n-title` 或 `data-i18n-aria-label`。动态文案用 `I18n.bind`，HTML 模板中的文案用 `I18n.html`。两者都能在切换时更新原节点，插值内容按纯文本处理。题库分类可按原名匹配，未知分类显示题库中的名称。

练习记录沿用 IndexedDB 的 `EchoTalkDB` 第 4 版，自定义句子沿用 `shadow_my_sentences`。未来修改格式时，在同一个改动里加入迁移和旧数据测试。数据按浏览器来源隔离。重置操作只删除本应用的设置和数据库内容。

新增功能通常放到对应的服务，由 `app.ts` 接入具体的用户操作。改动练习、录音或数据时，在拉取请求里说明复现路径。优先验证原来可用的操作及旧数据。

## 检查和部署

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run preview
```

Node.js 24 LTS 用于本地和 CI。类型检查覆盖发往浏览器的应用源码，Vitest 执行测试与覆盖率检查。生产预览使用 `/easytalk/`，开发服务器使用根路径。

GitHub 仓库在 **Settings → Pages → Source** 选择 **GitHub Actions**。拉取请求运行检查。主分支通过检查后上传 `dist`，由部署作业发布。站点路径由 `src/config.ts` 中的 URL 导出，根域名等部署可用构建环境变量 `VITE_BASE_PATH` 覆盖路径。更换正式站点地址时同步更新配置里的 `SITE_URL`，以更新分享信息。

上线后从独立浏览器验证中英切换、题库、录音和回放。首次在线加载并等 Service Worker 激活后，再断网刷新验证缓存。使用设备自带语音时，离线语音可用性取决于该设备。

回退时还原引入问题的主分支提交，等 Actions 重新发布，再用已有数据的浏览器验证。若新版升级过数据库，先确认回退版本能读取升级后的数据。
