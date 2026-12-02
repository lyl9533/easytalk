import $ from 'jquery';
import { Modal } from 'bootstrap';
import { EchoTalkApp } from '../app';
import {
    MySentence, SaveResult, MY_SENTENCES_LIMITS, loadSentences, addSentence, updateSentence, removeSentence,
} from '../utils/my-sentences';
import type { TranslationKey } from '../i18n/i18n';

/**
 * "My Sentences": the user's own sentences, saved on the device and listed in a modal
 * where they can be practiced, edited or deleted. All text is rendered with textContent.
 */
export class MySentencesService {
    private app: EchoTalkApp;
    private editingId: string | null = null;

    constructor(app: EchoTalkApp) {
        this.app = app;
    }

    /** Opens the modal with the current list. */
    public show(): void {
        this.cancelEdit();
        this.setMessage(null, 'info');
        this.render();
        Modal.getOrCreateInstance($('#mySentencesModal')[0]).show();
    }

    /** Saves the text of the main sentence box ("Save to My Sentences" on the setup page). */
    public saveFromInput(): void {
        const text = String($('#sentenceInput').val() ?? '');
        const result = addSentence(text, this.app.lang);
        const $message = $('#saveSentenceMessage');
        this.app.i18n.bind($message[0], result.ok ? 'sentences.saved' : `sentences.${result.error}`, MY_SENTENCES_LIMITS);
        $message.toggleClass('text-success', result.ok).toggleClass('text-warning', !result.ok);
        if (result.ok) this.render();
    }

    /** Add or save-edit from the modal form. */
    public submitForm(): void {
        const text = String($('#mySentenceText').val() ?? '');
        const result: SaveResult = this.editingId
            ? updateSentence(this.editingId, text)
            : addSentence(text, this.app.lang);
        if (!result.ok) {
            this.setMessage(`sentences.${result.error}`, 'warning');
            return;
        }
        const wasEditing = this.editingId !== null;
        this.cancelEdit();
        this.setMessage(wasEditing ? 'sentences.updated' : 'sentences.added', 'success');
        this.render();
        $('#mySentenceText').trigger('focus');
    }

    private startEdit(item: MySentence): void {
        this.editingId = item.id;
        $('#mySentenceText').val(item.text).trigger('focus');
        this.app.i18n.bind($('#mySentenceSubmit')[0], 'sentences.saveChanges');
        $('#mySentenceCancel').removeClass('d-none');
    }

    public cancelEdit(): void {
        this.editingId = null;
        $('#mySentenceText').val('');
        this.app.i18n.bind($('#mySentenceSubmit')[0], 'page.addSentence');
        $('#mySentenceCancel').addClass('d-none');
    }

    private async practice(item: MySentence): Promise<void> {
        // Same path as "Practice this sentence" in My Practices (language switch, then start).
        const started = await this.app.startPracticeFrom(item.text, item.lang || this.app.lang);
        if (!started) return; // keep the list open when the language data failed to load
        const modalEl = $('#mySentencesModal')[0];
        if (modalEl) Modal.getOrCreateInstance(modalEl).hide();
    }

    private remove(item: MySentence): void {
        if (!window.confirm(this.app.i18n.t('sentences.deleteConfirm'))) return;
        if (this.editingId === item.id) this.cancelEdit();
        removeSentence(item.id);
        this.setMessage('sentences.deleted', 'success');
        this.render();
        $('#mySentenceText').trigger('focus');
    }

    /** Rebuilds the list from storage. */
    public render(): void {
        const i18n = this.app.i18n;
        const items = loadSentences();
        const $list = $('#mySentencesList').empty();
        i18n.bind($('#mySentencesCount')[0], items.length === 0 ? null : 'sentences.count', { count: items.length });
        if (items.length === 0) {
            $list.append(`<p class="text-muted mb-0">${i18n.html('sentences.emptyList')}</p>`);
            return;
        }
        items.forEach(item => {
            const $row = $('<li class="list-group-item d-flex flex-wrap align-items-center gap-2"></li>');
            $row.append($('<div class="flex-grow-1" dir="auto" style="white-space: pre-line;"></div>').text(item.text));
            const label = item.text.length > 40 ? item.text.slice(0, 40) + '...' : item.text;
            const params = { sentence: label };
            $row.append($(`<button type="button" class="btn btn-sm btn-primary" ${i18n.attribute('aria-label', 'sentences.practiceLabel', params)}>${i18n.html('page.practice')}</button>`)
                .on('click', () => this.practice(item)));
            $row.append($(`<button type="button" class="btn btn-sm btn-outline-light" ${i18n.attribute('aria-label', 'sentences.editLabel', params)}>${i18n.html('common.edit')}</button>`)
                .on('click', () => this.startEdit(item)));
            $row.append($(`<button type="button" class="btn btn-sm btn-outline-danger" ${i18n.attribute('aria-label', 'sentences.deleteLabel', params)}>${i18n.html('common.delete')}</button>`)
                .on('click', () => this.remove(item)));
            $list.append($row);
        });
    }

    private setMessage(key: TranslationKey | null, kind: 'info' | 'success' | 'warning'): void {
        const $m = $('#mySentencesMessage');
        this.app.i18n.bind($m[0], key, MY_SENTENCES_LIMITS);
        $m.removeClass('text-success text-warning text-muted').addClass(kind === 'success' ? 'text-success' : kind === 'warning' ? 'text-warning' : 'text-muted');
    }
}
