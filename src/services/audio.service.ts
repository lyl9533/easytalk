import $ from 'jquery';
import { EchoTalkApp } from '../app';

const previewSentences: Record<string, string> = {
    'en-US': 'Take a breath, listen closely, and speak at your own pace.',
    'da-DK': 'Træk vejret, lyt godt efter, og tal i dit eget tempo.',
    'nl-NL': 'Haal adem, luister goed en spreek in je eigen tempo.',
    'fr-FR': 'Respirez, écoutez attentivement et parlez à votre rythme.',
    'de-DE': 'Atme tief durch, hör gut zu und sprich in deinem eigenen Tempo.',
    'hi-IN': 'गहरी साँस लें, ध्यान से सुनें और अपनी गति से बोलें।',
    'it-IT': 'Fai un respiro, ascolta con attenzione e parla al tuo ritmo.',
    'pl-PL': 'Weź oddech, słuchaj uważnie i mów we własnym tempie.',
    'pt-BR': 'Respire, escute com atenção e fale no seu próprio ritmo.',
    'ro-RO': 'Respiră, ascultă cu atenție și vorbește în ritmul tău.',
    'ru-RU': 'Вдохните, внимательно послушайте и говорите в своём темпе.',
    'es-ES': 'Respira, escucha con atención y habla a tu ritmo.',
    'sv-SE': 'Ta ett andetag, lyssna noga och tala i din egen takt.',
    'no-NO': 'Pust rolig, lytt nøye og snakk i ditt eget tempo.',
    'tr-TR': 'Derin bir nefes al, dikkatle dinle ve kendi hızında konuş.',
};

const normalizePitch = (pitch: number) =>
    Number.isFinite(pitch) ? Math.min(1.4, Math.max(0.6, Math.round(pitch * 20) / 20)) : 1;

/**
 * Manages all audio-related functionality including Text-to-Speech (TTS),
 * microphone recording, and audio playback.
 */
export class AudioService {
    private app: EchoTalkApp;
    private mediaRecorder: MediaRecorder | undefined;
    private stream: MediaStream | null = null;
    private audioContext: AudioContext | null = null;
    private analyser: AnalyserNode | null = null;
    private visualizerFrameId: number | null = null;
    private voiceByLanguage = new Map<string, string>();
    private speechPitch = 1;

    /** A flag to indicate if the audio visualizer is currently active. */
    private visualizerActive: boolean = false;

    constructor(app: EchoTalkApp) {
        this.app = app;
        try {
            this.speechPitch = normalizePitch(Number(localStorage.getItem(app.STORAGE_KEYS.speechPitch) || '1'));
            const saved: unknown = JSON.parse(localStorage.getItem(app.STORAGE_KEYS.speechVoices) || '{}');
            if (saved && typeof saved === 'object') {
                for (const [language, voice] of Object.entries(saved)) {
                    if (typeof voice === 'string' && voice) this.voiceByLanguage.set(language, voice);
                }
            }
        } catch {
            // In-memory defaults also work when browser storage is unavailable.
        }
    }

    get pitch(): number {
        return this.speechPitch;
    }

    setPitch(pitch: number): void {
        this.speechPitch = normalizePitch(pitch);
        this.saveSpeechPreference(this.app.STORAGE_KEYS.speechPitch, String(this.pitch));
    }

    getVoiceKey(voice: SpeechSynthesisVoice): string {
        return JSON.stringify([voice.voiceURI || voice.name, voice.lang]);
    }

    getVoicePreference(lang = this.app.lang): string {
        return this.voiceByLanguage.get(lang) ?? '';
    }

    listVoices(lang = this.app.lang): SpeechSynthesisVoice[] {
        const tag = lang.toLowerCase();
        const primary = (language: string) => {
            const base = language.toLowerCase().split(/[-_]/)[0];
            return base === 'nb' || base === 'nn' ? 'no' : base;
        };
        const matching = (window.speechSynthesis?.getVoices?.() ?? [])
            .filter(voice => primary(voice.lang) === primary(lang));
        return Array.from(new Map(matching.map(voice => [this.getVoiceKey(voice), voice])).values())
            .sort((a, b) => Number(b.lang.toLowerCase() === tag) - Number(a.lang.toLowerCase() === tag));
    }

    setVoice(key: string, lang = this.app.lang): void {
        if (!key) this.voiceByLanguage.delete(lang);
        else if (this.listVoices(lang).some(voice => this.getVoiceKey(voice) === key)) this.voiceByLanguage.set(lang, key);
        else return;
        this.saveSpeechPreference(this.app.STORAGE_KEYS.speechVoices, JSON.stringify(Object.fromEntries(this.voiceByLanguage)));
    }

    private saveSpeechPreference(key: string, value: string): void {
        try {
            localStorage.setItem(key, value);
        } catch {
            // Keep the setting for this browser session.
        }
    }

    private createUtterance(text: string, lang: string, rate: number): SpeechSynthesisUtterance {
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = this.listVoices(lang);
        const preferred = voices.find(voice => this.getVoiceKey(voice) === this.getVoicePreference(lang));
        const voice = navigator.onLine ? preferred
            : (preferred?.localService ? preferred : voices.find(candidate => candidate.localService));
        utterance.lang = voice?.lang ?? lang;
        if (voice) utterance.voice = voice;
        utterance.rate = rate > 0 ? rate : 1;
        utterance.pitch = this.pitch;
        return utterance;
    }

    public previewVoice(onError: () => void): void {
        const text = previewSentences[this.app.lang];
        if (typeof text !== 'string' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
            onError();
            return;
        }
        this.stopAllPlayback();
        const utterance = this.createUtterance(text, this.app.lang, this.app.speechRate);
        utterance.onerror = ({ error }) => {
            if (error !== 'canceled' && error !== 'interrupted') onError();
        };
        speechSynthesis.speak(utterance);
    }

    /**
     * Checks if a local TTS voice is available for the specified language.
     * Local voices are preferred as they often provide lower latency.
     * @param lang The language code to check (e.g., 'en-US').
     * @returns A promise that resolves to `true` if a local voice is found, otherwise `false`.
     */
    public checkTTSVoice(lang: string): Promise<boolean> {
        return new Promise((resolve) => {
            let timeoutId: number | null = null;

            const findVoice = () => {
                if (timeoutId) {
                    clearTimeout(timeoutId);
                    timeoutId = null;
                }
                const voices = speechSynthesis.getVoices();
                if (voices.length > 0) {
                    const hasLocalVoice = voices.some(voice => voice.lang === lang && voice.localService);
                    resolve(hasLocalVoice);
                    return;
                }
            };
            speechSynthesis.onvoiceschanged = () => findVoice();
            findVoice();
            timeoutId = setTimeout(() => {
                const voices = speechSynthesis.getVoices();
                if (voices.length === 0) {
                    console.warn('TTS voice list did not populate in time, assuming a voice is available.');
                    resolve(true);
                } else {
                    const hasLocalVoice = voices.some(voice => voice.lang === lang && voice.localService);
                    resolve(hasLocalVoice);
                }
            }, 500);
        });
    }

    /**
     * Initializes the microphone stream if recording is enabled.
     * It requests microphone access from the user and sets up the MediaRecorder and AudioContext
     * for recording and visualization.
     */
    public async initializeMicrophoneStream(): Promise<void> {
        if (!this.app.isRecordingEnabled || this.stream) {
            return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            $('#feedback-text').html(`<div class="incorrect">${this.app.i18n.html('practice.audioUnsupported')}</div>`);
            console.error("Audio recording is not supported.");
            return;
        }
        try {
            const constraints: MediaStreamConstraints = {
                audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true }
            };
            this.stream = await navigator.mediaDevices.getUserMedia(constraints);
            this.audioContext = new AudioContext();
            const source = this.audioContext.createMediaStreamSource(this.stream);
            this.analyser = this.audioContext.createAnalyser();
            this.analyser.fftSize = 256;
            source.connect(this.analyser);
            const options = { mimeType: 'audio/ogg; codecs=opus' };
            this.mediaRecorder = MediaRecorder.isTypeSupported(options.mimeType) ?
                new MediaRecorder(this.stream, options) : new MediaRecorder(this.stream);
            let localAudioChunks: Blob[] = [];
            this.mediaRecorder.ondataavailable = event => {
                localAudioChunks.push(event.data);
            };
            this.mediaRecorder.onstop = () => {
                const audioBlob = new Blob(localAudioChunks, { type: this.mediaRecorder?.mimeType });
                if (audioBlob.size > 0) {
                    this.app.dataService.saveRecording(audioBlob);
                }
                localAudioChunks = [];
            };
        } catch (err) {
            console.error('Error accessing microphone:', err);
            $('#feedback-text').html(`<div class="incorrect">${this.app.i18n.html('practice.micDenied')}</div>`);
            this.app.isRecordingEnabled = false;
            $('#recordToggle').prop('checked', false);
        }
    }

    /**
     * Stops all tracks in the microphone stream and releases associated resources.
     * This is crucial for turning off the microphone indicator and conserving battery.
     */
    public terminateMicrophoneStream(): void {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
            this.mediaRecorder = undefined;
            if (this.visualizerFrameId) {
                cancelAnimationFrame(this.visualizerFrameId);
                this.visualizerFrameId = null;
            }
            if (this.audioContext && this.audioContext.state !== 'closed') {
                this.audioContext.close();
                this.audioContext = null;
            }
            console.log("Microphone stream terminated.");
        }
    }

    /**
     * Starts recording audio from the microphone if the MediaRecorder is ready.
     */
    public async startRecording(): Promise<void> {
        if (this.mediaRecorder && this.mediaRecorder.state === 'inactive') {
            this.mediaRecorder.start();
            $('#feedback-text').html(this.app.i18n.html('practice.speak')).addClass('recording-text-indicator');
            this.monitorAudioLevel();
        }
    }

    /** Pauses an active recording without saving it (used by the manual pause button). */
    public pauseRecording(): void {
        if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
            this.mediaRecorder.pause();
        }
    }

    /** Resumes a recording paused with pauseRecording(). */
    public resumeRecording(): void {
        if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
            this.mediaRecorder.resume();
        }
    }

    /**
     * Stops the audio recording and the sound wave visualizer.
     * @returns A promise that resolves once the MediaRecorder has fully stopped.
     */
    public stopRecording(): Promise<void> {
        if (this.visualizerFrameId) {
            cancelAnimationFrame(this.visualizerFrameId);
            this.visualizerFrameId = null;
        }
        const visualizerElement = document.getElementById('soundWaveVisualizer');
        if (visualizerElement) {
            visualizerElement.classList.remove('active');
            visualizerElement.style.height = `0vh`;
        }
        this.visualizerActive = false;
        $('#feedback-text').empty().removeClass('recording-text-indicator');
        return new Promise(resolve => {
            // A recorder paused by the manual pause button must also be stopped (and saved) normally.
            if (this.mediaRecorder && (this.mediaRecorder.state === 'recording' || this.mediaRecorder.state === 'paused')) {
                this.mediaRecorder.addEventListener('stop', () => resolve(), { once: true });
                this.mediaRecorder.stop();
            } else {
                resolve();
            }
        });
    }

    /**
     * Monitors the audio input level from the microphone to drive the sound wave visualizer.
     * Uses `requestAnimationFrame` for efficient rendering.
     */
    private monitorAudioLevel(): void {
        if (!this.analyser) return;
        const visualizerElement = document.getElementById('soundWaveVisualizer');
        if (!visualizerElement) return;
        const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
        const threshold = 20;
        const checkSound = () => {
            if (!this.analyser) return;
            this.analyser.getByteFrequencyData(dataArray);
            const energy = dataArray.reduce((acc, val) => acc + val, 0) / dataArray.length;
            if (energy > threshold) {
                if (!this.visualizerActive) {
                    this.visualizerActive = true;
                    visualizerElement.classList.add('active');
                    const randomHeight = 40 + Math.random() * 10;
                    visualizerElement.style.height = `${randomHeight}vh`;
                }
            } else {
                if (this.visualizerActive) {
                    this.visualizerActive = false;
                    visualizerElement.classList.remove('active');
                    visualizerElement.style.height = `0vh`;
                }
            }
            this.visualizerFrameId = requestAnimationFrame(checkSound);
        };
        checkSound();
    }

    /**
     * A wrapper for the browser's SpeechSynthesis API to speak a given text.
     * @param text The text to be spoken.
     * @param onEnd An optional callback function to execute when speech finishes.
     * @param rate Optional speech rate override.
     * @param lang Optional language code override.
     * @param volume Optional volume override (0.0 to 1.0).
     */
    public speak(text: string, onEnd?: (() => void) | null, rate: number | null = null, lang: string | null = null, volume: number | null = null): void {
        speechSynthesis.cancel();
        const u = this.createUtterance(text, lang || this.app.lang, rate ?? this.app.speechRate);
        if (typeof volume === 'number') {
            u.volume = Math.max(0, Math.min(1, volume));
        }
        if (onEnd) {
            u.onend = onEnd;
        }
        speechSynthesis.speak(u);
    }

    /**
     * Plays a sound effect from a given source file.
     * @param src The path to the audio file.
     * @param speed The playback speed (default is 1).
     * @param volume The playback volume (0.0 to 1.0, default is 1).
     */
    public playSound(src: string, speed: number = 1, volume: number = 1): void {
        const audio = new Audio(src);
        audio.playbackRate = speed;
        audio.volume = Math.max(0, Math.min(volume, 1));
        audio.play();
    }

    /**
     * Speaks a given text while highlighting the words as they are spoken.
     * Uses `onboundary` events on desktop for accurate highlighting and a timer-based
     * estimation on mobile where `onboundary` is less reliable.
     * @param text The text to speak and highlight.
     * @param onEnd An optional callback to run after speech is complete.
     * @param speed The playback speed multiplier.
     * @param rateOverride
     */
    public speakAndHighlight(text: string, onEnd?: (() => void) | null, speed: number = 1, rateOverride: number | null = null): void {
        const container = $('#sentence-container');
        container.empty();
        speechSynthesis.cancel();
        const phraseWords = text.split(' ');
        const wordSpans: HTMLElement[] = phraseWords.map(word => $('<span></span>').text(word).addClass('word')[0]);
        wordSpans.forEach((span, index) => {
            container.append(span);
            if (index < wordSpans.length - 1) container.append(' ');
        });
        const utterance = this.createUtterance(text, this.app.lang, rateOverride ?? (speed * this.app.speechRate));
        let startTime: number;
        utterance.onstart = () => {
            startTime = performance.now();
        };
        utterance.onend = () => {
            const duration = (performance.now() - startTime) / 1000;
            if (this.app.isMobile && duration > 0.1) {
                const currentWPS = phraseWords.length / duration;
                this.app.estimatedWordsPerSecond = (this.app.estimatedWordsPerSecond * this.app.phrasesSpokenCount + currentWPS) / (this.app.phrasesSpokenCount + 1);
                this.app.phrasesSpokenCount++;
            }

            if (this.app.area !== 'Practice') {
                return;
            }

            if (this.app.practiceMode === 'auto-skip') {
                this.app.currentCount++;
                const $checkBtn = $('#checkBtn');
                const waitTime = duration * 1.3;
                const waitTimeMs = (waitTime * 1000) + 50;

                $checkBtn.removeClass('loading');
                void $checkBtn[0].offsetHeight;
                $checkBtn.css('animation-duration', `${waitTime}s`);
                $checkBtn.addClass('loading');

                this.app.autoSkipTimerCallback = () => {
                    if (this.app.area !== 'Practice') return;
                    this.app.autoSkipTimerCallback = null;
                    if (this.app.currentCount >= this.app.reps) {
                        this.app.practiceService.advanceToNextPhrase();
                    } else {
                        this.app.practiceService.practiceStep();
                    }
                };

                this.app.autoSkipWaitTime = waitTimeMs;

                if (this.app.autoSkipIsPaused) {
                    this.app.autoSkipRemainingTime = waitTimeMs;
                } else {
                    this.app.autoSkipStartTime = Date.now();
                    this.app.autoSkipTimer = setTimeout(this.app.autoSkipTimerCallback, this.app.autoSkipWaitTime);
                }
            }

            if (onEnd && this.app.area === 'Practice') {
                onEnd();
            }
        };

        if (this.app.isMobile) {
            const delayPerWord = 900 / (this.app.estimatedWordsPerSecond * speed);
            phraseWords.forEach((_, index) => {
                setTimeout(() => $(wordSpans[index]).addClass('highlighted'), index * delayPerWord);
            });
        } else {
            const wordBoundaries: number[] = [];
            let charCounter = 0;
            phraseWords.forEach(word => {
                wordBoundaries.push(charCounter);
                charCounter += word.length + 1;
            });
            utterance.onboundary = (event: SpeechSynthesisEvent) => {
                if (event.name === 'word') {
                    let wordIndex = wordBoundaries.findIndex(boundary => event.charIndex < boundary) - 1;
                    if (wordIndex === -2) wordIndex = wordBoundaries.length - 1;
                    $('.word.highlighted').removeClass('highlighted');
                    $(wordSpans[wordIndex]).addClass('highlighted');
                }
            };
        }

        speechSynthesis.speak(utterance);
        ($('#userInput') as JQuery<HTMLInputElement>).focus();
    }


    /**
     * Plays a user's recorded audio from a Blob.
     * @param element The element that triggered the playback, containing data attributes.
     */
    public playUserAudio(element: HTMLElement): void {
        this.stopAllPlayback(true);
        const sentence = $(element).data('sentence') as string;
        const index = $(element).data('index') as number;
        const record = window.modalRecordings[sentence]?.[index];
        if (record && record.audio) {
            const audioUrl = URL.createObjectURL(record.audio);
            const audio = new Audio(audioUrl);
            this.app.currentlyPlayingAudioElement = audio;
            audio.onended = () => {
                URL.revokeObjectURL(audioUrl);
                this.app.currentlyPlayingAudioElement = null;
            };
            audio.play().catch(err => {
                console.error("Error playing audio:", err);
                URL.revokeObjectURL(audioUrl);
                this.app.currentlyPlayingAudioElement = null;
            });
        }
    }

    /**
     * Plays the TTS-generated audio for a given sentence.
     * @param element The element that triggered the playback, containing data attributes.
     */
    public playBotAudio(element: HTMLElement): void {
        this.stopAllPlayback(true);
        const sentence = $(element).data('sentence') as string;
        const sentenceLang = $(element).data('lang') as string;
        this.speak(sentence, null, 1, sentenceLang);
    }

    /**
     * Stops any currently playing audio, including user recordings and TTS speech.
     * @param keepTTS If true, only stops Blob-based audio, allowing TTS to continue.
     */
    public stopAllPlayback(keepTTS: boolean = false): void {
        if (this.app.currentlyPlayingAudioElement) {
            this.app.currentlyPlayingAudioElement.pause();
            URL.revokeObjectURL(this.app.currentlyPlayingAudioElement.src);
            this.app.currentlyPlayingAudioElement = null;
        }
        if (!keepTTS) {
            window.speechSynthesis?.cancel();
        }
    }
}
