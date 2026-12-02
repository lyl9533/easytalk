import $ from 'jquery';
import { Modal } from 'bootstrap';
import { EchoTalkApp } from '../app';
import { Recording, Practice, SampleData } from '../types';
import { escapeHtml } from '../utils/html';

/**
 * Service for managing all data-related operations, including fetching
 * sample sentences and interacting with the IndexedDB database.
 */
export class DataService {
    private app: EchoTalkApp;
    public lastKnownStreak: number = -1;

    constructor(app: EchoTalkApp) {
        this.app = app;
    }

    /**
     * Fetches the sample sentences for the current language from a JSON file.
     * @returns A promise that resolves with the sample data.
     */
    public fetchSamples(): Promise<SampleData> {
        return Promise.resolve($.getJSON(`./data/sentences/sentences-${this.app.lang}.json`));
    }

    /**
     * Initializes the IndexedDB database.
     * Creates object stores for 'recordings' and 'practices' if they don't exist.
     * @returns A promise that resolves with the database instance.
     */
    public initDB(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('EchoTalkDB', 4);
            request.onupgradeneeded = (event) => {
                const db = (event.target as IDBOpenDBRequest).result;
                if (!db.objectStoreNames.contains('recordings')) {
                    const store = db.createObjectStore('recordings', { autoIncrement: true });
                    store.createIndex('sentence', 'sentence', { unique: false });
                }
                if (!db.objectStoreNames.contains('practices')) {
                    db.createObjectStore('practices', { keyPath: 'sentence' });
                }
                if (!db.objectStoreNames.contains('collections')) {
                    db.createObjectStore('collections', { keyPath: 'key' });
                }
            };
            // Another tab still holds an older database version open and has not closed it: the upgrade waits
            // (and the app would silently never start). Tell the user what to do; it continues by itself once they do.
            request.onblocked = () => {
                $('#dbBlockedNotice').removeClass('d-none');
            };
            request.onsuccess = (event) => {
                const db = (event.target as IDBOpenDBRequest).result;
                // Let a newer version of the app, opened in another tab, upgrade the database instead of being blocked by this one.
                db.onversionchange = () => {
                    db.close();
                    this.app.i18n.bind($('#dbBlockedNotice').removeClass('d-none')[0], 'app.dbVersion');
                };
                $('#dbBlockedNotice').addClass('d-none');
                resolve(db);
            };
            request.onerror = (event) => {
                console.error("Database error:", (event.target as IDBOpenDBRequest).error);
                reject("Database error");
            };
        });
    }

    /**
     * Saves a user's audio recording (as a Blob) to the 'recordings' object store in IndexedDB.
     * @param blob The audio data Blob to be saved.
     */
    public async saveRecording(blob: Blob): Promise<void> {
        const record: Recording = {
            sentence: this.app.currentPhrase,
            audio: blob,
            timestamp: new Date(),
            lang: this.app.lang
        };
        const transaction = this.app.db.transaction(['recordings'], 'readwrite');
        const store = transaction.objectStore('recordings');
        store.add(record);
    }

    /**
     * Fetches all recordings from IndexedDB, groups them by sentence, sorts them,
     * and renders them into the recordings modal.
     */
    public async displayRecordings(keepOpenSentence?: string): Promise<void> {
        if (!this.app.db) return;
        const transaction = this.app.db.transaction(['recordings'], 'readonly');
        const store = transaction.objectStore('recordings');
        // Keys are needed to delete single recordings (autoIncrement keys are not part of the value).
        // Both requests are issued in the same tick on one transaction, so they see the same snapshot.
        const valuesRequest = store.getAll();
        const keysRequest = typeof store.getAllKeys === 'function' ? store.getAllKeys() : null;
        const asPromise = <T>(request: IDBRequest): Promise<T> => new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result as T);
            request.onerror = err => reject(err);
        });
        const [allRecords, keys] = await Promise.all([
            asPromise<Recording[]>(valuesRequest),
            keysRequest ? asPromise<IDBValidKey[]>(keysRequest) : Promise.resolve<IDBValidKey[]>([]),
        ]);
        if (keys.length === allRecords.length) {
            allRecords.forEach((rec, i) => { rec.id = keys[i]; });
        }
        const grouped: Record<string, Recording[]> = {};
        allRecords.forEach(rec => {
            if (!grouped[rec.sentence]) {
                grouped[rec.sentence] = [];
            }
            grouped[rec.sentence].push(rec);
        });
        window.modalRecordings = grouped;

        const i18n = this.app.i18n;
        const $list = $('#recordingsList');
        $list.empty();

        $('#deleteAllRecordingsBtn, #recordingsFooterNote').toggleClass('d-none', allRecords.length === 0);

        if (Object.keys(grouped).length === 0) {
            $list.html(`<p class="text-center text-muted">${i18n.html('page.noRecordings')}</p>`);
        } else {
            const sortedSentences = Object.keys(grouped).sort((a, b) => {
                const lastA = Math.max(...grouped[a].map(r => r.timestamp?.getTime() || 0));
                const lastB = Math.max(...grouped[b].map(r => r.timestamp?.getTime() || 0));
                return lastB - lastA;
            });

            for (const sentence of sortedSentences) {
                const recordings = grouped[sentence].sort((a, b) => (b.timestamp?.getTime() || 0) - (a.timestamp?.getTime() || 0));
                const truncated = this.app.utilService.truncateSentence(sentence);
                const uniqueId = sentence.hashCode();
                const lastRecTime = recordings[0].timestamp;
                const count = recordings.length;
                const sentenceHtml = `
                <div class="accordion-item">
                    <h2 class="accordion-header" id="heading-${uniqueId}">
                        <button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" data-bs-target="#collapse-${uniqueId}" aria-expanded="false">
                            <div class="w-100 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center">
                               <span class="fw-bold mb-1 mb-sm-0">${escapeHtml(truncated)}</span>
                                <div class="d-flex align-items-center">
                                    <span class="badge bg-secondary me-2">${i18n.html(count === 1 ? 'recordings.countOne' : 'recordings.countMany', { count })}</span>
                                    <small class="text-muted">${i18n.dateHtml(new Date(lastRecTime))}</small>
                                </div>
                            </div>
                     </button>
                    </h2>
                    <div id="collapse-${uniqueId}" class="accordion-collapse collapse" data-bs-parent="#recordingsList" data-sentence="${escapeHtml(sentence)}">
                        <div class="accordion-body">
                            <ul class="list-group">
                               ${recordings.map((rec, index) => `
                                    <li class="list-group-item">
                                        <div class="d-flex justify-content-between align-items-center flex-wrap">
                                            <span class="mb-2 mb-md-0">${i18n.html('recordings.from')} ${i18n.dateHtml(new Date(rec.timestamp))}</span>
                                            <div class="row g-2 justify-content-center">
                                                <div class="col-6 col-md-auto">
                                                    <button class="btn btn-sm btn-success play-bot-audio w-100" data-sentence="${escapeHtml(sentence)}" data-lang="${escapeHtml(rec.lang)}">
                                                        <i class="bi bi-robot"></i> ${i18n.html('recordings.playBot')}
                                                    </button>
                                                </div>
                                                <div class="col-6 col-md-auto">
                                                    <button class="btn btn-sm btn-primary play-user-audio w-100" data-sentence="${escapeHtml(sentence)}" data-index="${index}">
                                                        <i class="bi bi-person-fill"></i> ${i18n.html('recordings.playMine')}
                                                    </button>
                                                </div>
                                                ${rec.id !== undefined ? `
                                                <div class="col-6 col-md-auto">
                                                    <button type="button" class="btn btn-sm btn-outline-danger delete-recording w-100" data-index="${index}" ${i18n.attribute('aria-label', 'recordings.deleteLabel', { count: index + 1 })}>
                                                        <i class="bi bi-trash"></i> ${i18n.html('common.delete')}
                                                    </button>
                                                </div>` : ''}
                                                ${rec.lang === 'en-US' && this.app.spellCheckerIsAvailable ?
                                                `
                                                    <div class="col-6 col-md-auto">
                                                        <button class="btn btn-sm btn-info check-accuracy-btn w-100" data-sentence="${escapeHtml(sentence)}" data-index="${index}" ${i18n.attribute('title', 'recordings.aiTitle')}>
                                                            <i class="bi bi-magic"></i> ${i18n.html('recordings.fastAi')}
                                                        </button>
                                                    </div>
                                                    <div class="col-6 col-md-auto">
                                                        <button class="btn btn-sm btn-warning prepare-for-ai w-100" ${i18n.attribute('title', 'recordings.aiPrepare')} data-sentence="${escapeHtml(sentence)}" data-index="${index}">
                                                            <i class="bi bi-magic"></i> ${i18n.html('recordings.fullAi')}
                                                        </button>
                                                    </div>
                                                ` : 
                                                `
                                                    <div class="col-12 col-md-auto">
                                                        <button class="btn btn-sm btn-warning prepare-for-ai w-100" ${i18n.attribute('title', 'recordings.aiPrepare')} data-sentence="${escapeHtml(sentence)}" data-index="${index}">
                                                            <i class="bi bi-magic"></i> ${i18n.html('recordings.comprehensiveAi')}
                                                        </button>
                                                    </div>
                                                `
                                                }
                                            </div>
                                        </div>
                                        <div class="accuracy-result-container mt-2 border-top pt-2" style="display: none;"></div>
                                    </li>
                                `).join('')}
                            </ul>
                        </div>
                    </div>
                </div>`;
                $list.append(sentenceHtml);
            }
        }

        // After a delete, keep the group the user was in open and put focus back on its header.
        if (keepOpenSentence !== undefined) {
            const $group = $list.find('.accordion-collapse').filter((_i, el) => $(el).attr('data-sentence') === keepOpenSentence);
            if ($group.length) {
                $group.addClass('show');
                const $header = $group.closest('.accordion-item').find('.accordion-button').first();
                $header.removeClass('collapsed').attr('aria-expanded', 'true').trigger('focus');
            } else {
                $list.find('.accordion-button').first().trigger('focus');
            }
        }
        // Nothing left to focus in the list (for example after "Delete all"): keep keyboard focus inside the dialog.
        if (keepOpenSentence !== undefined || allRecords.length === 0) {
            if ($list.find('.accordion-button').length === 0) {
                $('#recordingsModal .btn-close').trigger('focus');
            }
        }

        const recordingsModal = Modal.getOrCreateInstance($('#recordingsModal')[0]);
        recordingsModal.show();
    }

    /** Deletes one recording by its IndexedDB key. Practice history and streaks are untouched. */
    public deleteRecording(id: IDBValidKey): Promise<void> {
        return this.writeRecordings(store => store.delete(id));
    }

    /** Deletes all recordings only (practice history and streaks are kept). */
    public deleteAllRecordings(): Promise<void> {
        return this.writeRecordings(store => store.clear());
    }

    private writeRecordings(op: (store: IDBObjectStore) => IDBRequest): Promise<void> {
        return new Promise((resolve, reject) => {
            try {
                const request = op(this.app.db.transaction(['recordings'], 'readwrite').objectStore('recordings'));
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            } catch (e) {
                reject(e);
            }
        });
    }

    /**
     * Fetches all practice history from IndexedDB, sorts it by the last practiced date,
     * and displays it in the practices modal.
     */
    public async displayPractices(): Promise<void> {
        const i18n = this.app.i18n;
        const transaction = this.app.db.transaction(['practices'], 'readonly');
        const store = transaction.objectStore('practices');
        const request = store.getAll();

        request.onsuccess = () => {
            const practices: Practice[] = request.result;
            const $practicesList = $('#practicesList');
            $practicesList.empty();

            if (practices.length === 0) {
                $practicesList.html(`<p class="text-center text-muted">${i18n.html('history.empty')}</p>`);
            } else {
                const groupedByLang: Record<string, Practice[]> = practices.reduce((acc, p) => {
                    (acc[p.lang] = acc[p.lang] || []).push(p);
                    return acc;
                }, {} as Record<string, Practice[]>);
                const languages = Object.keys(groupedByLang);

                if (languages.length > 1) {
                    const accordionId = 'practicesAccordion';
                    let accordionHtml = `<div class="accordion" id="${accordionId}">`;

                    languages.forEach((lang) => {
                        const langName = this.app.languageMap[lang] || lang;
                        const uniqueId = `lang-${lang.replace(/[^a-zA-Z0-9]/g, '')}`;
                        const practicesForLang = groupedByLang[lang];

                        practicesForLang.sort((a, b) => {
                            const lastA = a.practiceHistory && a.practiceHistory.length > 0 ? a.practiceHistory[a.practiceHistory.length - 1].getTime() : 0;
                            const lastB = b.practiceHistory && b.practiceHistory.length > 0 ? b.practiceHistory[b.practiceHistory.length - 1].getTime() : 0;
                            return lastB - lastA;
                        });

                        accordionHtml += `
                            <div class="accordion-item">
                                <h2 class="accordion-header" id="heading-${uniqueId}">
                                    <button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" data-bs-target="#collapse-${uniqueId}" aria-expanded="false">
                                        ${i18n.nameHtml('language', lang, langName)}${i18n.html('history.languageSuffix')}
                                    </button>
                                </h2>
                                <div id="collapse-${uniqueId}" class="accordion-collapse collapse" data-bs-parent="#${accordionId}">
                                    <div class="accordion-body">`;
                        practicesForLang.forEach(p => {
                            const lastPracticedDate = p.practiceHistory?.at(-1);
                            const formattedDate = lastPracticedDate ? i18n.dateHtml(new Date(lastPracticedDate)) : i18n.html('history.never');
                            const truncatedSentence = this.app.utilService.truncateSentence(p.sentence);
                            const sentenceAttr = escapeHtml(p.sentence);
                            accordionHtml += `
                                <div class="card mb-3">
                                    <div class="card-body">
                                        <div class="d-flex justify-content-between align-items-center">
                                            <div class="flex-grow-1 me-3">
                                                <p class="card-title fw-bold mb-1">"${escapeHtml(truncatedSentence)}"</p>
                                                <p class="card-text mb-1">
                                                    <span class="badge bg-info">${i18n.html('history.count', { count: p.count })}</span>
                                                </p>
                                                <p class="card-text mb-0"><small class="text-muted">${i18n.html('history.last')} ${formattedDate}</small></p>
                                            </div>
                                            <div class="flex-shrink-0">
                                                <button class="btn btn-sm btn-primary practice-this-sentence-btn" data-sentence="${sentenceAttr}" data-lang="${escapeHtml(p.lang)}" ${i18n.attribute('title', 'history.practiceLabel')}>
                                                    <i class="bi bi-play-circle-fill"></i> <span class="d-none d-sm-inline">${i18n.html('page.practice')}</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>`;
                        });

                        accordionHtml += `
                                    </div>
                                </div>
                            </div>`;
                    });

                    accordionHtml += `</div>`;
                    $practicesList.html(accordionHtml);
                } else {
                    practices.sort((a, b) => {
                        const lastA = a.practiceHistory && a.practiceHistory.length > 0 ? a.practiceHistory[a.practiceHistory.length - 1].getTime() : 0;
                        const lastB = b.practiceHistory && b.practiceHistory.length > 0 ? b.practiceHistory[b.practiceHistory.length - 1].getTime() : 0;
                        return lastB - lastA;
                    });
                    practices.forEach(p => {
                        const lastPracticedDate = p.practiceHistory?.at(-1);
                        const formattedDate = lastPracticedDate ? i18n.dateHtml(new Date(lastPracticedDate)) : i18n.html('history.never');
                        const truncatedSentence = this.app.utilService.truncateSentence(p.sentence);
                        const sentenceAttr = escapeHtml(p.sentence);
                        const practiceHTML = `
                            <div class="card mb-3">
                                <div class="card-body">
                                    <div class="d-flex justify-content-between align-items-center">
                                        <div class="flex-grow-1 me-3">
                                            <p class="card-title fw-bold mb-1">"${escapeHtml(truncatedSentence)}"</p>
                                            <p class="card-text mb-1">
                                                <span class="badge bg-info">${i18n.html('history.count', { count: p.count })}</span>
                                            </p>
                                            <p class="card-text mb-0"><small class="text-muted">${i18n.html('history.last')} ${formattedDate}</small></p>
                                        </div>
                                        <div class="flex-shrink-0">
                                            <button class="btn btn-sm btn-primary practice-this-sentence-btn" data-sentence="${sentenceAttr}" data-lang="${escapeHtml(p.lang)}" ${i18n.attribute('title', 'history.practiceLabel')}>
                                                <i class="bi bi-play-circle-fill"></i> <span class="d-none d-sm-inline">${i18n.html('page.practice')}</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>`;
                        $practicesList.append(practiceHTML);
                    });
                }
            }

            const practicesModal = Modal.getOrCreateInstance($('#practicesModal')[0]);
            practicesModal.show();
        };

        request.onerror = (event) => {
            console.error('Error fetching practices:', (event.target as IDBRequest).error);
            $('#practicesList').html(`<p class="text-center text-danger">${i18n.html('history.error')}</p>`);
        };
    }

    private async _calculateStreak(practices: Practice[]): Promise<number> {
        if (!practices || practices.length === 0) {
            return 0;
        }

        // Combine all practice history dates into a single array
        const allPracticeDates = practices.flatMap(p => p.practiceHistory);

        // Collect all unique practice dates as YYYY-MM-DD strings
        const uniquePracticeDates = new Set(
            allPracticeDates.map(timestamp => {
                const date = new Date(timestamp);
                date.setHours(0, 0, 0, 0);
                return date.toISOString().split('T')[0];
            })
        );

        const sortedDates = Array.from(uniquePracticeDates).sort();

        if (sortedDates.length === 0) {
            return 0;
        }

        let currentStreak = 0;
        let dayToCheck = new Date();
        dayToCheck.setHours(0, 0, 0, 0);

        // Check if the most recent practice was today or yesterday
        const mostRecentPracticeDateStr = sortedDates[sortedDates.length - 1];
        const mostRecentPracticeDate = new Date(mostRecentPracticeDateStr);

        const todayStr = dayToCheck.toISOString().split('T')[0];
        const yesterday = new Date(dayToCheck);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = yesterday.toISOString().split('T')[0];

        if (mostRecentPracticeDateStr === todayStr || mostRecentPracticeDateStr === yesterdayStr) {
            currentStreak = 1;
            dayToCheck = new Date(mostRecentPracticeDate);
            dayToCheck.setDate(dayToCheck.getDate() - 1);

            let i = sortedDates.length - 2;
            while (i >= 0) {
                const dayToCheckStr = dayToCheck.toISOString().split('T')[0];
                if (sortedDates[i] === dayToCheckStr) {
                    currentStreak++;
                    dayToCheck.setDate(dayToCheck.getDate() - 1);
                    i--;
                } else {
                    break;
                }
            }
        }
        return currentStreak;
    }

    public async populateStreakModal(): Promise<void> {
        if (!this.app.db) return;
        const transaction = this.app.db.transaction(['practices'], 'readonly');
        const store = transaction.objectStore('practices');
        const request = store.getAll();

        request.onerror = (event) => {
            console.error('Error fetching practices for streak modal:', (event.target as IDBRequest).error);
        };

        request.onsuccess = async () => {
            const practices: Practice[] = request.result;
            const totalSentences = practices.length;
            const totalPractices = practices.reduce((sum, p) => sum + p.count, 0);

            const currentStreak = await this._calculateStreak(practices);

            const allPracticeDates = practices.flatMap(p => p.practiceHistory || []);
            const practiceDates = new Set(allPracticeDates.map(timestamp => {
                const date = new Date(timestamp);
                date.setHours(0, 0, 0, 0);
                return date.toISOString().split('T')[0];
            }));

            $('#streakDays').text(currentStreak);
            $('#streakDaysHeader').text(currentStreak);
            $('#streakSentences').text(totalSentences);
            $('#streakPractices').text(totalPractices);

            const i18n = this.app.i18n;
            const isFirstVisit = totalSentences === 0 && totalPractices === 0;
            const myStreakModalLabel = $('#myStreakModalLabel');
            const motivationalTextEl = $('#streak-motivational-text');
            if (isFirstVisit) {
                i18n.bind(myStreakModalLabel[0], 'streak.welcome');
                i18n.bind(motivationalTextEl[0], 'streak.first');
            } else {
                if(currentStreak > 0){
                    i18n.bind(myStreakModalLabel[0], 'page.congratulations');
                    const messages = [
                        'page.streakMotivation', 'streak.continued', 'streak.anotherDay', 'streak.payingOff',
                    ] as const;
                    const randomMessage = messages[Math.floor(Math.random() * messages.length)];
                    i18n.bind(motivationalTextEl[0], randomMessage);
                } else {
                    i18n.bind(myStreakModalLabel[0], 'streak.welcomeBack');
                    const messages = [
                        'streak.restart', 'streak.opportunity', 'streak.startNow', 'streak.keepGoing',
                    ] as const;
                    const randomMessage = messages[Math.floor(Math.random() * messages.length)];
                    i18n.bind(motivationalTextEl[0], randomMessage);
                }
            }

            const calendarContainer = $('#streakCalendar');
            calendarContainer.empty();
            const todayForCalendar = new Date();
            todayForCalendar.setHours(0, 0, 0, 0);
            const daysToShow = [-2, -1, 0, 1, 2];

            daysToShow.forEach(offset => {
                const date = new Date(todayForCalendar);
                date.setDate(date.getDate() + offset);
                const dateStr = date.toISOString().split('T')[0];

                const dayLabel = offset === 0 ? i18n.html('streak.today')
                    : offset === -1 ? i18n.html('streak.yesterday') : i18n.dateHtml(date, 'weekday');

                let circleClass = 'bg-dark bi bi-hourglass-top';
                let circleContent = '';

                if(offset < 0){
                    circleClass = 'bg-secondary bi bi-x';
                }

                if (offset === 0) {
                    circleClass = 'today';
                }

                if (practiceDates.has(dateStr)) {
                    circleClass = ' bg-success bi bi-check-lg';
                }

                if (offset === 0 && !practiceDates.has(dateStr)) {
                    circleClass = `today bg-warning bi bi-fire`;
                }

                const dayHtml = `
                    <div class="day text-center">
                        <div class="d-inline-flex circle ${circleClass}">${circleContent}</div>
                        <div class="day-label">${dayLabel}</div>
                    </div>
                `;
                calendarContainer.append(dayHtml);
            });
        };
    }

    public async updateStreakCounters(): Promise<{ newStreak: number; oldStreak: number; }> {
        if (!this.app.db) {
            const streak = this.lastKnownStreak > 0 ? this.lastKnownStreak : 0;
            return { newStreak: streak, oldStreak: this.lastKnownStreak };
        }
        try {
            const transaction = this.app.db.transaction(['practices'], 'readonly');
            const store = transaction.objectStore('practices');

            const practices: Practice[] = [];
            const request = store.openCursor();
            return new Promise((resolve, reject) => {
                request.onsuccess = (event) => {
                    const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
                    if (cursor) {
                        practices.push(cursor.value);

                        cursor.continue();
                    } else {
                        this.processStreakCounterUpdate(practices).then(resolve).catch(reject);
                    }

                };

                request.onerror = (event) => {
                    console.error('Error fetching practices for streak counters:', (event.target as IDBRequest).error);
                    reject((event.target as IDBRequest).error);
                };

            });
        } catch (error) {
            console.error('Error in updateStreakCounters:', error);
            const streak = this.lastKnownStreak > 0 ? this.lastKnownStreak : 0;
            return { newStreak: streak, oldStreak: this.lastKnownStreak };
        }
    }

    private async processStreakCounterUpdate(practices: Practice[]): Promise<{ newStreak: number; oldStreak: number; }> {
        const oldStreak = this.lastKnownStreak;
        const currentStreak = await this._calculateStreak(practices);
        const streakNumberEl = $('.day-streak-number');
        const streakParentEl = streakNumberEl.parent();

        streakNumberEl.text(currentStreak).show();

        if (currentStreak > oldStreak && oldStreak !== -1) {
            streakParentEl.addClass('streak-parent-updated');
            setTimeout(() => {
                streakParentEl.removeClass('streak-parent-updated');
            }, 500);
        }

        this.lastKnownStreak = currentStreak;
        return { newStreak: currentStreak, oldStreak: oldStreak };
    }
}
