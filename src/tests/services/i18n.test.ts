import $ from 'jquery';
import { EchoTalkApp } from '../../app';
import { I18n, resolveLocale } from '../../i18n/i18n';
import { en, type TranslationKey } from '../../i18n/locales/en';
import { zhCN } from '../../i18n/locales/zh-CN';
import { getTranslatePrompt } from '../../services/prompts.service';

describe('EasyTalk interface languages', () => {
    it('uses the saved choice, then a supported browser language, then simplified Chinese', () => {
        expect(resolveLocale('en', ['zh-TW'])).toBe('en');
        expect(resolveLocale('bad value', ['fr-FR', 'zh-HK'])).toBe('zh-CN');
        expect(resolveLocale(null, ['en-GB', 'zh-CN'])).toBe('en');
        expect(resolveLocale(null, ['es-ES'])).toBe('zh-CN');
    });

    it('has both translations, matching parameters, and valid HTML bindings', () => {
        expect(Object.keys(zhCN).sort()).toEqual(Object.keys(en).sort());
        const placeholders = (message: string) =>
            [...new Set(message.match(/\{\w+\}/g) ?? [])].sort();
        for (const key of Object.keys(en) as TranslationKey[]) {
            expect(en[key].trim(), key).toBeTruthy();
            expect(zhCN[key].trim(), key).toBeTruthy();
            expect(placeholders(zhCN[key]), key).toEqual(placeholders(en[key]));
        }
        for (const name of ['data-i18n', 'data-i18n-placeholder', 'data-i18n-aria-label', 'data-i18n-title']) {
            for (const element of document.querySelectorAll(`[${name}]`)) {
                const key = element.getAttribute(name);
                expect(Object.hasOwn(en, key ?? ''), key ?? '').toBe(true);
            }
        }
    });

    it('switches during paused practice without resetting a sentence or rerendering its controls', () => {
        const app = new EchoTalkApp();
        app['bindLocaleControls']();
        app.i18n.setLocale('en');
        app.area = 'Practice';
        app.lang = 'de-DE';
        app.sentence = 'Ich lerne heute.';
        app.currentIndex = 2;
        app.currentCount = 3;
        app.isRecordingEnabled = true;
        app.autoSkipUserPaused = true;
        app.uiService.updatePauseButton();
        const pause = document.getElementById('pauseResumeBtn');
        const stopRecording = vi.spyOn(app.audioService, 'stopRecording');
        const resetPractice = vi.spyOn(app, 'resetWithoutReload');

        $('#practiceArea [data-ui-locale-toggle]').trigger('click');

        expect(document.documentElement.lang).toBe('zh-CN');
        expect(document.title).toContain('离线影子跟读');
        expect($('#startBtn').attr('aria-label')).toBe('开始跟读');
        expect($('#sentenceInput').attr('placeholder')).toBe('输入句子，或随机选一句');
        expect($('#uiLocaleSelect').val()).toBe('zh-CN');
        expect($('#pauseResumeBtn').text()).toContain('继续');
        expect(document.getElementById('pauseResumeBtn')).toBe(pause);
        expect([app.lang, app.sentence, app.currentIndex, app.currentCount, app.autoSkipUserPaused, app.isRecordingEnabled])
            .toEqual(['de-DE', 'Ich lerne heute.', 2, 3, true, true]);
        expect(stopRecording).not.toHaveBeenCalled();
        expect(resetPractice).not.toHaveBeenCalled();
        expect(new I18n().locale).toBe('zh-CN');

        $('#uiLocaleSelect').val('en').trigger('change');
        expect(document.documentElement.lang).toBe('en');
        expect($('#pauseStatus').text()).toBe('Paused');
    });

    it('refreshes rendered attributes and parameters as text without interpreting markup', () => {
        const locale = new I18n();
        const word = '<img src=x>';
        $('#wordActionsModalLabel').html(locale.html('practice.word', { word }));
        locale.setLocale('zh-CN');
        expect($('#wordActionsModalLabel').text()).toContain(word);
        expect($('#wordActionsModalLabel img')).toHaveLength(0);
        expect($('#wordActionsModal [data-bs-dismiss]').first().attr('aria-label')).toBe('关闭');
    });

    it('asks for Chinese AI explanations while preserving the practice sentence', () => {
        const prompt = getTranslatePrompt('This is the practice sentence.', 'English (US)', 'zh-CN');
        expect(prompt).toContain('Simplified Chinese (简体中文)');
        expect(prompt).toContain('This is the practice sentence.');
    });
});
