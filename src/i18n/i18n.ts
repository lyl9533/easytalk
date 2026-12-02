import { APP_NAME, UI_LOCALE_KEY } from '../config';
import { escapeHtml } from '../utils/html';
import { en, type TranslationKey } from './locales/en';
import { zhCN } from './locales/zh-CN';

export type { TranslationKey };
export type UiLocale = 'en' | 'zh-CN';
export type Parameters = Record<string, string | number>;

const messages = { en, 'zh-CN': zhCN };
const translatedAttributes = ['title', 'aria-label', 'placeholder'] as const;
type TranslatedAttribute = typeof translatedAttributes[number];

function isKey(key: string | null): key is TranslationKey {
    return key !== null && Object.hasOwn(en, key);
}

export function resolveLocale(saved: string | null, preferred: readonly string[]): UiLocale {
    if (saved === 'en' || saved === 'zh-CN') return saved;
    for (const language of preferred) {
        const primary = language.toLowerCase().split('-')[0];
        if (primary === 'zh') return 'zh-CN';
        if (primary === 'en') return 'en';
    }
    return 'zh-CN';
}

function readSavedLocale(): string | null {
    try {
        return window.localStorage.getItem(UI_LOCALE_KEY);
    } catch {
        return null;
    }
}

export class I18n {
    private current: UiLocale = resolveLocale(readSavedLocale(), navigator.languages.length ? navigator.languages : [navigator.language]);

    get locale(): UiLocale {
        return this.current;
    }

    setLocale(locale: UiLocale): void {
        this.current = locale;
        try {
            window.localStorage.setItem(UI_LOCALE_KEY, locale);
        } catch {
            // Keep the selected language for this session when storage is unavailable.
        }
        this.apply();
    }

    toggle(): void {
        this.setLocale(this.locale === 'en' ? 'zh-CN' : 'en');
    }

    t(key: TranslationKey, params: Parameters = {}, locale: UiLocale = this.locale): string {
        return messages[locale][key].replace(/\{(\w+)\}/g, (match, name: string) =>
            name === 'appName' ? APP_NAME : String(params[name] ?? match));
    }

    /** Mark dynamic text so changing languages updates it without replacing its parent. */
    html(key: TranslationKey, params?: Parameters): string {
        const attributes = this.binding('data-i18n', key, params);
        return `<span ${attributes}>${escapeHtml(this.t(key, params))}</span>`;
    }

    attribute(name: TranslatedAttribute, key: TranslationKey, params?: Parameters): string {
        return `${name}="${escapeHtml(this.t(key, params))}" ${this.binding(`data-i18n-${name}`, key, params)}`;
    }

    bind(element: Element | undefined, key: TranslationKey | null, params?: Parameters, attribute?: TranslatedAttribute): void {
        if (!element) return;
        const marker = attribute ? `data-i18n-${attribute}` : 'data-i18n';
        if (params) element.setAttribute(`${marker}-params`, JSON.stringify(params));
        else element.removeAttribute(`${marker}-params`);
        if (key) element.setAttribute(marker, key);
        else element.removeAttribute(marker);
        const text = key ? this.t(key, params) : '';
        if (attribute) element.setAttribute(attribute, text);
        else element.textContent = text;
    }

    /** A localized label for built-in sample metadata, with a fallback for custom data. */
    bindName(element: Element, namespace: 'language' | 'sample', value: string, fallback = value, count?: number): void {
        const key = `${namespace}.${value}`;
        if (isKey(key)) {
            this.bind(element, key);
            if (count !== undefined) {
                element.setAttribute('data-i18n-count-suffix', String(count));
                element.textContent += ` (${count})`;
            }
        } else {
            element.removeAttribute('data-i18n');
            element.removeAttribute('data-i18n-count-suffix');
            element.textContent = count === undefined ? fallback : `${fallback} (${count})`;
        }
    }

    nameHtml(namespace: 'language' | 'sample', value: string, fallback = value): string {
        const key = `${namespace}.${value}`;
        return isKey(key) ? this.html(key) : escapeHtml(fallback);
    }

    dateHtml(date: Date, format: 'dateTime' | 'weekday' = 'dateTime'): string {
        if (!Number.isFinite(date.getTime())) return this.html('recordings.unknownDate');
        const iso = date.toISOString();
        return `<time datetime="${iso}" data-i18n-date="${format}">${this.formatDate(date, format)}</time>`;
    }

    apply(): void {
        document.documentElement.lang = this.locale;
        document.title = this.t('app.title');
        const select = document.querySelector<HTMLSelectElement>('#uiLocaleSelect');
        if (select) select.value = this.locale;
        for (const element of document.querySelectorAll('[data-i18n]')) {
            const label = this.readBinding(element, 'data-i18n');
            const count = element.getAttribute('data-i18n-count-suffix');
            if (label !== undefined) element.textContent = count === null ? label : `${label} (${count})`;
        }
        for (const name of translatedAttributes) {
            for (const element of document.querySelectorAll(`[data-i18n-${name}]`)) {
                const label = this.readBinding(element, `data-i18n-${name}`);
                if (label !== undefined) element.setAttribute(name, label);
            }
        }
        for (const element of document.querySelectorAll<HTMLTimeElement>('time[data-i18n-date]')) {
            element.textContent = this.formatDate(new Date(element.dateTime), element.dataset.i18nDate);
        }
    }

    private binding(marker: string, key: TranslationKey, params?: Parameters): string {
        const attributes = `${marker}="${escapeHtml(key)}"`;
        return params ? `${attributes} ${marker}-params="${escapeHtml(JSON.stringify(params))}"` : attributes;
    }

    private readBinding(element: Element, marker: string): string | undefined {
        const key = element.getAttribute(marker);
        if (!isKey(key)) return undefined;
        const raw = element.getAttribute(`${marker}-params`);
        return this.t(key, raw ? JSON.parse(raw) as Parameters : undefined);
    }

    private formatDate(date: Date, format?: string): string {
        if (format === 'weekday') return new Intl.DateTimeFormat(this.locale, { weekday: 'short' }).format(date);
        return date.toLocaleString(this.locale);
    }
}
