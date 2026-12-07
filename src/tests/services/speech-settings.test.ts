import $ from 'jquery';
import { EchoTalkApp } from '../../app';

const english = { voiceURI: 'english-1', name: 'English Local', lang: 'en-US', localService: true, default: true };
const british = { voiceURI: 'english-2', name: 'English Online', lang: 'en-GB', localService: false, default: false };
const french = { voiceURI: 'french-1', name: 'French Local', lang: 'fr-FR', localService: true, default: true };

function lastUtterance() {
    return vi.mocked(speechSynthesis.speak).mock.lastCall?.[0];
}

describe('Read-aloud settings', () => {
    it('refreshes available voices when the browser supplies them and localizes the option labels', () => {
        const synth = Object.assign(new EventTarget(), speechSynthesis);
        Object.defineProperty(window, 'speechSynthesis', { value: synth, writable: true, configurable: true });
        const voices = vi.mocked(speechSynthesis.getVoices);
        voices.mockReturnValue([]);
        const app = new EchoTalkApp();
        app['bindEvents']();
        app.uiService.updateLanguageUI();
        expect($('#speechVoiceSelect').prop('disabled')).toBe(true);

        voices.mockReturnValue([british, french, english]);
        synth.dispatchEvent(new Event('voiceschanged'));
        app.i18n.setLocale('zh-CN');

        expect($('#speechVoiceSelect').prop('disabled')).toBe(false);
        expect($('#speechVoiceSelect option').map((_, option) => option.text).get()).toEqual([
            '自动（浏览器默认）', 'English Local · en-US', 'English Online · en-GB · 联网',
        ]);
    });

    it('remembers separate voices for each practice language and the pitch after reload', () => {
        vi.mocked(speechSynthesis.getVoices).mockReturnValue([english, british, french]);
        const app = new EchoTalkApp();
        app['bindEvents']();
        app.uiService.updateLanguageUI();
        const englishPreference = app.audioService.getVoiceKey(british);
        const frenchPreference = app.audioService.getVoiceKey(french);
        $('#speechVoiceSelect').val(englishPreference).trigger('change');
        $('#speechPitch').val('1.15').trigger('input');
        app.lang = 'fr-FR';
        app.uiService.updateLanguageUI();
        expect($('#speechVoiceSelect').val()).toBe('');
        $('#speechVoiceSelect').val(frenchPreference).trigger('change');

        const reopened = new EchoTalkApp();
        reopened.uiService.showOptionsPage();
        expect($('#speechVoiceSelect').val()).toBe(englishPreference);
        expect($('#speechPitchValue').text()).toBe('1.15');
        expect(reopened.audioService.getVoicePreference('fr-FR')).toBe(frenchPreference);
    });

    it('uses the selected voice and pitch for preview, highlighted practice, and recording comparisons', () => {
        vi.mocked(speechSynthesis.getVoices).mockReturnValue([english, british, french]);
        const app = new EchoTalkApp();
        app['bindEvents']();
        app.audioService.setVoice(app.audioService.getVoiceKey(british));
        app.audioService.setVoice(app.audioService.getVoiceKey(french), 'fr-FR');
        app.audioService.setPitch(0.9);
        app.speechRate = 0.8;
        $('#speechPreviewBtn').trigger('click');
        expect(lastUtterance()).toMatchObject({ voice: british, lang: 'en-GB', pitch: 0.9, rate: 0.8 });
        app.audioService.speakAndHighlight('Hello there', null, 1, 0.75);
        expect(lastUtterance()).toMatchObject({ voice: british, lang: 'en-GB', pitch: 0.9, rate: 0.75 });
        const button = $('<button data-sentence="Bonjour" data-lang="fr-FR"></button>')[0];
        app.audioService.playBotAudio(button);
        expect(lastUtterance()).toMatchObject({ voice: french, lang: 'fr-FR', pitch: 0.9 });
        expect(app.lang).toBe('en-US');
    });

    it('falls back to a device voice offline and automatically restores the preference when available', () => {
        const voices = vi.mocked(speechSynthesis.getVoices);
        voices.mockReturnValue([english, british]);
        const app = new EchoTalkApp();
        app.audioService.setVoice(app.audioService.getVoiceKey(british));
        const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        try {
            app.audioService.speak('Example');
            expect(lastUtterance()?.voice).toBe(english);
            network.mockReturnValue(true);
            voices.mockReturnValue([english]);
            app.audioService.speak('Example');
            expect(lastUtterance()?.voice).toBeUndefined();
            voices.mockReturnValue([english, british]);
            app.audioService.speak('Example');
            expect(lastUtterance()?.voice).toBe(british);
        } finally {
            network.mockRestore();
        }
    });
});
