# EasyTalk

[打开 EasyTalk](https://lyl9533.github.io/easytalk/) · [维护指南](docs/ARCHITECTURE.md)

EasyTalk 是一款中英双语的影子跟读工具。选择内置语种和例句，或输入自己的句子。听一段示范、紧跟着读，再回听自己的录音。首页、练习页和设置页均可切换界面语言。

练习历史、录音和自定义句子保存在当前浏览器。完成首次在线加载之后，可以离线打开已缓存的内容，离线听示范需要设备支持相应语音。使用外部 AI 或翻译功能时，请根据页面引导选择要提交的内容。

## English

EasyTalk is a bilingual shadowing app. Pick a sample or enter a sentence, listen to a model voice, repeat the phrase, then replay your own recording. Switch between English and Simplified Chinese from the home screen, during practice, or in Settings.

Practice history, recordings and saved sentences are stored in your browser. Cached content can be reopened offline after the first online load. Offline speech depends on the device and the selected voice. Translation and AI tools may send the content you choose to submit to an external service.

## Development

Use Node.js 24 LTS.

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

GitHub Actions builds and deploys the production bundle to GitHub Pages.

## License

EasyTalk is based on [EchoTalk by AliSol](https://github.com/alisolphp/EchoTalk). Distributed under the [MIT License](LICENSE).
