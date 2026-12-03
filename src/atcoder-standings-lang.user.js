// ==UserScript==
// @name         atcoder-standings-lang
// @namespace    https://github.com/hal-mat/atcoder-standings-lang
// @version      2026.12.3.3
// @description  AtCoder の順位表で、ユーザー名の横によく使う言語（AC した問題数の多い順）を表示します。このコンテストに提出のないユーザーには、最後に参加したコンテストの日付を表示します。uesugi6111 さん作、iilj さん改良のスクリプトを、今の AtCoder Problems で動くように直した版です。
// @description:en Shows each user's most-used languages (by accepted problems on AtCoder Problems) next to their name on AtCoder standings, and the last contest date for users with no submissions in the contest.
// @author       hal-mat (original: uesugi6111, iilj)
// @license      Apache-2.0
// @homepageURL  https://github.com/hal-mat/atcoder-standings-lang
// @supportURL   https://github.com/hal-mat/atcoder-standings-lang/issues
// @downloadURL  https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-lang.user.js
// @updateURL    https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-lang.user.js
// @match        https://atcoder.jp/contests/*/standings*
// @exclude      https://atcoder.jp/contests/*/standings/json*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

/**
 * 言語名と、その言語で AC した問題数
 * @typedef {[string, number]} LanguageCount
 */
/**
 * コンテストの種類（algo / heuristic）、終了時刻、コンテスト名、英語のコンテスト名
 * @typedef {[string, string, string, string]} LastContest
 */
/** @typedef {'lang' | 'last'} Kind 言語を出すか、最後に参加したコンテストを出すか */

(() => {
    'use strict';

    // 名前の横に出す言語の数です。
    const MAX_LANGUAGES = 3;
    // 2 番目以降の言語は、1 番目の言語の AC 問題数のこの割合以上のときだけ出します。0 にすると元の版と同じく常に出します。
    const MIN_RATIO = 0.1;
    // 名前の横には出さない言語です（マウスを重ねたときの一覧には出ます）。Text は出力だけを提出する問題で使われます。
    const HIDDEN_LANGUAGES = ['Text'];
    // このコンテストに提出が 1 件もないユーザー（「お気に入りのみ表示」で足される未参加のお気に入りを含む）には、
    // 言語の代わりに、最後に参加したコンテストの日付を出します。false にすると全員に言語を出します。
    const SHOW_LAST_CONTEST = true;
    // 取得した言語を使い回す期間です。AC が 1 問もないユーザーは早めに取り直します。
    const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
    const EMPTY_CACHE_TTL = 24 * 60 * 60 * 1000;
    // 最後に参加したコンテストを使い回す期間です。
    const LAST_CONTEST_TTL = 24 * 60 * 60 * 1000;

    // 旧版が使っていた resources/lang.json は非推奨になり、各言語の上位 1000 人しか載らなくなったので、ユーザーごとの API を使います。
    const LANGUAGE_API_URL = 'https://kenkoooo.com/atcoder/atcoder-api/v3/user/language_rank?user=';
    // AtCoder Problems の API は「1 秒以上空けてアクセスする」決まりです。AtCoder のコンテスト成績も同じ間隔で取ります。
    const REQUEST_INTERVAL = 1100;
    const RETRY_DELAY = 60 * 1000;
    // 見えている行の上下、画面いくつ分の行まで先に取得するか。
    const PREFETCH_SCREENS = 1;
    const MAX_CACHED_USERS = 5000;
    const MAX_TOOLTIP_LINES = 20;
    const CONTEST_TYPES = ['algo', 'heuristic'];
    const LABEL_CLASS = 'atcoder-standings-lang';
    const TOOLTIP_CLASS = 'atcoder-standings-lang-tooltip';
    const USER_PATH = /^\/users\/([^/]+)\/?$/;

    const EN = window.LANG === 'en';
    const TEXT = EN ? {
        languages: 'Accepted problems (AtCoder Problems)',
        loadingLanguages: 'Loading languages from AtCoder Problems',
        languagesError: 'Could not load from AtCoder Problems. Will retry later.',
        more: (n) => `and ${n} more`,
        lastCompeted: 'Last competed',
        neverCompeted: 'Never competed',
        lastContests: 'Last contests (no submissions in this contest)',
        noContests: 'No contest history',
        contestLine: (type, name, date) => `${{ algo: 'Algorithm', heuristic: 'Heuristic' }[type] ?? type} ${date}: ${name}`,
        loadingHistory: 'Loading contest history from AtCoder',
        historyError: 'Could not load from AtCoder. Will retry later.',
    } : {
        languages: 'AC した問題数（AtCoder Problems）',
        loadingLanguages: 'AtCoder Problems から言語を取得しています',
        languagesError: 'AtCoder Problems から取得できませんでした。しばらくしてから取り直します',
        more: (n) => `ほか ${n} 言語`,
        lastCompeted: '最終参加',
        neverCompeted: '参加歴なし',
        lastContests: '最後に参加したコンテスト（このコンテストは提出なし）',
        noContests: 'コンテストに参加したことはありません',
        contestLine: (type, name, date) => `${{ algo: 'アルゴ', heuristic: 'ヒューリスティック' }[type] ?? type} ${date}: ${name}`,
        loadingHistory: 'AtCoder からコンテスト成績を取得しています',
        historyError: 'AtCoder から取得できませんでした。しばらくしてから取り直します',
    };

    // AtCoder Problems は言語名から「(GCC 12.2)」などを除いた名前で数えますが、"C# 11." "Ruby 3." のように版の数字が残る名前や、
    // "Assembly x64" の 64 まで削れた名前があります。表示では同じ言語をまとめ、AC 問題数を足します。
    const LANGUAGE_ALIASES = new Map([
        ['awk', 'AWK'],
        ['fortran', 'Fortran'],
        ['c++ ioi-style', 'C++'],
        ['ioi-style c++', 'C++'],
        ['cobol - fixed', 'COBOL'],
        ['cobol - free', 'COBOL'],
        ['haxe/jvm', 'Haxe'],
        ['haxe; java', 'Haxe'],
        ['haxe; js', 'Haxe'],
        ['assembly x', 'Assembly x64'],
        ['seed', 'Seed7'],
    ]);

    /** @type {(name: string) => string} */
    const normalizeLanguage = (name) => {
        const base = name.trim().replace(/\s+\d+(?:\.\d+)*\.?(?:\s+(?:AOT|beta))?$/i, '');
        return LANGUAGE_ALIASES.get(base.toLowerCase()) ?? base;
    };

    /** @type {(languages: LanguageCount[]) => LanguageCount[]} */
    const mergeLanguages = (languages) => {
        /** @type {Map<string, number>} */
        const counts = new Map();
        for (const [language, count] of languages) {
            const name = normalizeLanguage(language);
            counts.set(name, (counts.get(name) ?? 0) + count);
        }
        return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };

    /** @type {(contests: LastContest[]) => LastContest | null} */
    const latestContest = (contests) => contests.reduce(
        (latest, contest) => (latest === null || Date.parse(contest[1]) > Date.parse(latest[1]) ? contest : latest), null);

    const dateFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
    /** @type {(time: string) => string} */
    const formatDate = (time) => dateFormat.format(new Date(time));

    /**
     * 取得した結果をユーザーごとに [取得した時刻, 中身] の形で localStorage に保存します。別のタブが保存した分も読み直して使います。
     * @param {string} storageKey
     * @param {(data: unknown) => boolean} isData 中身の形が正しいか
     * @param {(data: any) => number} ttlOf 中身を使い回す期間
     */
    const createStore = (storageKey, isData, ttlOf) => {
        // このタブで取得した分です。保存に失敗しても、同じユーザーを取り直し続けないよう手元にも持っておきます。
        /** @type {Map<string, [number, any]>} */
        const fetchedHere = new Map();
        /** @type {Record<string, [number, any]>} */
        let entries = {};

        const read = () => {
            /** @type {Record<string, [number, any]>} */
            const result = {};
            try {
                const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
                if (saved?.version === 1 && saved.users && typeof saved.users === 'object') {
                    for (const [key, entry] of Object.entries(saved.users)) {
                        if (Array.isArray(entry) && Number.isFinite(entry[0]) && isData(entry[1])) result[key] = entry;
                    }
                }
            } catch {
                // 壊れていれば作り直す
            }
            return result;
        };

        const reload = () => {
            entries = read();
            for (const [key, entry] of fetchedHere) {
                if (!(entries[key]?.[0] >= entry[0])) entries[key] = entry;
            }
        };

        const write = () => {
            const keys = Object.keys(entries);
            if (keys.length > MAX_CACHED_USERS) {
                keys.sort((a, b) => entries[a][0] - entries[b][0]);
                for (const key of keys.slice(0, keys.length - MAX_CACHED_USERS)) delete entries[key];
            }
            try {
                localStorage.setItem(storageKey, JSON.stringify({ version: 1, users: entries }));
            } catch (e) {
                console.warn('[atcoder-standings-lang] 取得した結果を保存できませんでした', e);
            }
        };

        reload();
        return {
            storageKey,
            reload,
            /** @type {(key: string) => any} */
            get: (key) => entries[key]?.[1],
            /** @type {(key: string) => number | undefined} */
            fetchedAt: (key) => entries[key]?.[0],
            /** @type {(key: string) => boolean} */
            isFresh: (key) => entries[key] !== undefined && Date.now() - entries[key][0] < ttlOf(entries[key][1]),
            /** @type {(key: string, data: any) => void} */
            put: (key, data) => {
                fetchedHere.set(key, [Date.now(), data]);
                reload();
                write();
            },
        };
    };

    const languageStore = createStore(
        'atcoder-standings-lang',
        (data) => Array.isArray(data)
            && data.every((item) => Array.isArray(item) && typeof item[0] === 'string' && Number.isFinite(item[1])),
        (languages) => (languages.length > 0 ? CACHE_TTL : EMPTY_CACHE_TTL),
    );
    const historyStore = createStore(
        'atcoder-standings-lang:last-contest',
        (data) => Array.isArray(data)
            && data.every((item) => Array.isArray(item) && item.length === 4 && item.every((v) => typeof v === 'string')),
        () => LAST_CONTEST_TTL,
    );

    /** @type {Map<string, number>} 取得に失敗した「種類:ユーザー」と、その時刻 */
    const failedAt = new Map();
    let pausedUntil = 0;

    /** @type {(ms: number) => Promise<void>} */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /** @type {(url: string) => Promise<unknown>} */
    const fetchJson = async (url) => {
        const res = await fetch(url);
        if (!res.ok) {
            if (res.status === 429 || res.status >= 500) pausedUntil = Date.now() + RETRY_DELAY;
            throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
    };

    /** @type {(userId: string) => Promise<LanguageCount[]>} */
    const fetchLanguages = async (userId) => {
        const json = await fetchJson(LANGUAGE_API_URL + encodeURIComponent(userId));
        if (!Array.isArray(json)) throw new Error('Unexpected response');
        return json
            .filter((item) => typeof item?.language === 'string' && Number.isFinite(item.count) && item.count > 0)
            .map((item) => [item.language, item.count]);
    };

    /** @type {(userId: string) => Promise<LastContest[]>} アルゴとヒューリスティックの成績を順に取り、それぞれ最後のコンテストを返します。 */
    const fetchLastContests = async (userId) => {
        /** @type {LastContest[]} */
        const contests = [];
        for (const [i, type] of CONTEST_TYPES.entries()) {
            if (i > 0) await sleep(REQUEST_INTERVAL);
            const history = await fetchJson(`/users/${encodeURIComponent(userId)}/history/json?contestType=${type}`);
            if (!Array.isArray(history)) throw new Error('Unexpected response');
            let last = null;
            for (const row of history) {
                if (typeof row?.EndTime !== 'string' || Number.isNaN(Date.parse(row.EndTime))) continue;
                if (last === null || Date.parse(row.EndTime) > Date.parse(last.EndTime)) last = row;
            }
            if (last !== null) contests.push([type, last.EndTime, String(last.ContestName ?? ''), String(last.ContestNameEn ?? '')]);
        }
        return contests;
    };

    // 取得先ごとの Web Lock で、別のタブとも順番を合わせます。AtCoder の分は atcoder-standings-x-name と同じ名前にして、
    // 両方を入れていても AtCoder へは 1 件ずつ取ります。
    /** @type {Record<Kind, { store: ReturnType<typeof createStore>, fetchData: (userId: string) => Promise<unknown>, lock: string }>} */
    const JOBS = {
        lang: { store: languageStore, fetchData: fetchLanguages, lock: 'atcoder-standings-lang:api' },
        last: { store: historyStore, fetchData: fetchLastContests, lock: 'atcoder-userscripts:atcoder.jp' },
    };

    /** @type {(anchor: HTMLAnchorElement) => string | null} */
    const userIdOf = (anchor) => {
        const match = USER_PATH.exec(anchor.pathname);
        if (match === null) return null;
        try {
            return decodeURIComponent(match[1]);
        } catch {
            return null;
        }
    };

    const root = document.getElementById('vue-standings') ?? document.getElementById('main-container') ?? document.body;

    /** @type {() => [HTMLAnchorElement, string][]} */
    const userAnchors = () => {
        /** @type {[HTMLAnchorElement, string][]} */
        const result = [];
        for (const anchor of root.querySelectorAll('a.username')) {
            const userId = userIdOf(anchor);
            if (userId !== null) result.push([anchor, userId]);
        }
        return result;
    };

    // AtCoder の standings.js が作る Vue のデータから、このコンテストに提出のあるユーザーを集めます。
    // 順位表には参加登録だけで提出のないユーザーも入り、「お気に入りのみ表示」では順位表にいないお気に入りが順位「-」の行として足されます。
    let participantsSource = null;
    /** @type {Set<string>} */
    let participants = new Set();

    /** @type {(anchor: HTMLAnchorElement, key: string) => boolean} */
    const hasSubmitted = (anchor, key) => {
        const data = window.vueStandings?.standings?.StandingsData;
        if (!Array.isArray(data)) {
            // データを読めないときは、順位が「-」の行だけを未参加とみなす
            return anchor.closest('tr')?.querySelector('.standings-rank')?.textContent.trim() !== '-';
        }
        if (data !== participantsSource) {
            participantsSource = data;
            participants = new Set(data
                .filter((row) => row?.TotalResult?.Count > 0)
                .map((row) => String(row.UserScreenName).toLowerCase()));
        }
        return participants.has(key);
    };

    /** @type {(anchor: HTMLAnchorElement, key: string) => Kind} */
    const kindOf = (anchor, key) => (SHOW_LAST_CONTEST && !hasSubmitted(anchor, key) ? 'last' : 'lang');

    /** @type {(text: string) => string} */
    const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

    /** @type {(label: HTMLElement) => string[]} */
    const tooltipLines = (label) => {
        const { aslKind: kind, aslStatus: status, aslUser: key } = label.dataset;
        if (kind === 'last') {
            if (status === 'error') return [TEXT.historyError];
            /** @type {LastContest[] | undefined} */
            const contests = historyStore.get(key);
            if (contests === undefined) return [TEXT.loadingHistory];
            if (contests.length === 0) return [TEXT.noContests];
            return [
                TEXT.lastContests,
                ...contests.map(([type, end, name, nameEn]) => TEXT.contestLine(type, (EN && nameEn) || name, formatDate(end))),
            ];
        }
        if (status === 'error') return [TEXT.languagesError];
        /** @type {LanguageCount[] | undefined} */
        const languages = languageStore.get(key);
        if (languages === undefined) return [TEXT.loadingLanguages];
        const merged = mergeLanguages(languages);
        const lines = merged.slice(0, MAX_TOOLTIP_LINES).map(([name, count]) => `${name} : ${count}`);
        if (merged.length > MAX_TOOLTIP_LINES) lines.push(TEXT.more(merged.length - MAX_TOOLTIP_LINES));
        return [TEXT.languages, ...lines];
    };

    // AtCoder の他のツールチップと同じ Bootstrap のものを使います。表の枠で切れないよう body に出します。
    const jq = window.jQuery;
    const useBootstrap = typeof jq?.fn?.tooltip === 'function';

    /** @type {(label: HTMLElement) => void} */
    const attachTooltip = (label) => {
        if (useBootstrap) {
            jq(label).tooltip({
                html: true,
                placement: 'right',
                container: 'body',
                template: `<div class="tooltip ${TOOLTIP_CLASS}" role="tooltip"><div class="tooltip-arrow"></div><div class="tooltip-inner"></div></div>`,
                title() {
                    const [first, ...rest] = tooltipLines(this).map(escapeHtml);
                    return rest.length > 0 ? `<small>${first}</small><br>${rest.join('<br>')}` : first;
                },
            });
        } else {
            label.addEventListener('mouseenter', () => {
                label.title = tooltipLines(label).join('\n');
            });
        }
    };

    /** @type {(label: Element) => void} */
    const detachTooltip = (label) => {
        if (useBootstrap) jq(label).tooltip('destroy');
    };

    /** @type {(label: HTMLElement, kind: Kind, status: string, data: any) => void} */
    const fillLabel = (label, kind, status, data) => {
        label.replaceChildren();
        label.hidden = false;
        if (status !== 'ok') {
            label.textContent = status === 'error' ? '?' : '…';
            return;
        }
        if (kind === 'last') {
            const latest = latestContest(data);
            label.textContent = latest === null ? TEXT.neverCompeted : `${TEXT.lastCompeted} ${formatDate(latest[1])}`;
            return;
        }
        const shown = mergeLanguages(data).filter(([name]) => !HIDDEN_LANGUAGES.includes(name));
        if (shown.length === 0) {
            label.hidden = true;
            return;
        }
        const [[first, firstCount], ...rest] = shown;
        const others = rest.slice(0, MAX_LANGUAGES - 1).filter(([, count]) => count >= firstCount * MIN_RATIO);
        label.append(first);
        if (others.length > 0) {
            const small = document.createElement('small');
            small.textContent = others.map(([name]) => `/${name}`).join('');
            label.append(small);
        }
    };

    /** @type {(anchor: HTMLAnchorElement) => HTMLElement | null} */
    const findLabel = (anchor) => {
        for (let el = anchor.nextElementSibling; el !== null; el = el.nextElementSibling) {
            if (el.classList.contains(LABEL_CLASS)) return /** @type {HTMLElement} */ (el);
            if (el.matches('a.username')) return null;
        }
        return null;
    };

    /** @type {(records: MutationRecord[]) => void} 行ごと消えたラベルのツールチップが残らないようにします。 */
    const releaseRemovedTooltips = (records) => {
        if (!useBootstrap) return;
        for (const record of records) {
            for (const node of record.removedNodes) {
                if (!(node instanceof Element)) continue;
                if (node.classList.contains(LABEL_CLASS)) detachTooltip(node);
                for (const label of node.getElementsByClassName(LABEL_CLASS)) detachTooltip(label);
            }
        }
    };

    // 順位表は Vue が描き直し、ページ送りでは行の要素を使い回して別のユーザーに書き換えます。
    // そのため毎回すべての行を見直し、ラベルのユーザーと状態が今の行と合っているか確かめます。
    const render = () => {
        releaseRemovedTooltips(observer.takeRecords());
        /** @type {Set<Element>} */
        const owned = new Set();
        for (const [anchor, userId] of userAnchors()) {
            const key = userId.toLowerCase();
            const kind = kindOf(anchor, key);
            const { store } = JOBS[kind];
            const fetchedAt = store.fetchedAt(key);
            const status = fetchedAt !== undefined ? 'ok' : failedAt.has(`${kind}:${key}`) ? 'error' : 'pending';
            const state = `${kind}:${status}:${fetchedAt ?? ''}`;
            let label = findLabel(anchor);
            if (label === null) {
                label = document.createElement('span');
                label.className = LABEL_CLASS;
                anchor.after(label);
                attachTooltip(label);
            }
            owned.add(label);
            if (label.dataset.aslUser === key && label.dataset.aslState === state) continue;
            label.dataset.aslUser = key;
            label.dataset.aslKind = kind;
            label.dataset.aslStatus = status;
            label.dataset.aslState = state;
            fillLabel(label, kind, status, store.get(key));
        }
        for (const label of root.querySelectorAll(`.${LABEL_CLASS}`)) {
            if (owned.has(label)) continue;
            detachTooltip(label);
            label.remove();
        }
        releaseRemovedTooltips(observer.takeRecords());
    };

    /** @type {() => { kind: Kind, userId: string } | null} 見えている行を優先して、次に取るユーザーと中身を選びます。 */
    const nextJob = () => {
        const margin = window.innerHeight * PREFETCH_SCREENS;
        let nearby = null;
        for (const [anchor, userId] of userAnchors()) {
            const key = userId.toLowerCase();
            const kind = kindOf(anchor, key);
            if (JOBS[kind].store.isFresh(key) || Date.now() - (failedAt.get(`${kind}:${key}`) ?? -Infinity) < RETRY_DELAY) continue;
            const rect = anchor.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.bottom < -margin || rect.top > window.innerHeight + margin) continue;
            if (rect.bottom >= 0 && rect.top <= window.innerHeight) return { kind, userId };
            nearby ??= { kind, userId };
        }
        return nearby;
    };

    /** @type {(job: { kind: Kind, userId: string }) => Promise<void>} 別のタブとも順番を合わせ、1 件ずつ間を空けて取ります。 */
    const runJob = ({ kind, userId }) => {
        const { store, fetchData, lock } = JOBS[kind];
        const key = userId.toLowerCase();
        const task = async () => {
            store.reload(); // 別のタブが先に取っていればそれを使う
            if (store.isFresh(key)) {
                failedAt.delete(`${kind}:${key}`);
                render();
                return;
            }
            try {
                store.put(key, await fetchData(userId));
                failedAt.delete(`${kind}:${key}`);
            } catch (e) {
                // fetch 自体の失敗（TypeError）は通信できない状態なので、しばらく誰の分も取りに行かない
                if (e instanceof TypeError) pausedUntil = Date.now() + RETRY_DELAY;
                failedAt.set(`${kind}:${key}`, Date.now());
                console.warn(`[atcoder-standings-lang] ${userId} の${kind === 'lang' ? '言語' : 'コンテスト成績'}を取得できませんでした`, e);
            }
            render();
            await sleep(REQUEST_INTERVAL);
        };
        return navigator.locks ? navigator.locks.request(lock, task) : task();
    };

    let pumping = false;
    let resumeTimer = 0;
    const pump = async () => {
        if (pumping) return;
        pumping = true;
        try {
            while (document.visibilityState === 'visible') {
                const wait = pausedUntil - Date.now();
                if (wait > 0) {
                    clearTimeout(resumeTimer);
                    resumeTimer = setTimeout(pump, wait);
                    break;
                }
                const job = nextJob();
                if (job === null) break;
                await runJob(job);
            }
        } finally {
            pumping = false;
        }
    };

    let renderQueued = false;
    const queueRender = () => {
        if (renderQueued) return;
        renderQueued = true;
        requestAnimationFrame(() => {
            renderQueued = false;
            render();
            pump();
        });
    };

    const observer = new MutationObserver((records) => {
        releaseRemovedTooltips(records);
        queueRender();
    });

    let scrollTimer = 0;
    const onScroll = () => {
        if (scrollTimer !== 0) return;
        scrollTimer = setTimeout(() => {
            scrollTimer = 0;
            pump();
        }, 200);
    };

    const style = document.createElement('style');
    style.textContent = `
        .${LABEL_CLASS} { margin-left: 0.4em; font-size: 12px; opacity: 0.75; white-space: nowrap; cursor: default; }
        .${LABEL_CLASS} small { font-size: 10px; }
        .${LABEL_CLASS}[data-asl-status="pending"], .${LABEL_CLASS}[data-asl-status="error"] { opacity: 0.4; }
        .${TOOLTIP_CLASS} .tooltip-inner { max-width: 320px; text-align: left; }
    `;
    document.head.append(style);

    // 提出の有無は Vue のデータで判定するので、開催中の取り直しで行の文字だけが書き換わったときも見直します。
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('storage', (event) => {
        const job = Object.values(JOBS).find(({ store }) => store.storageKey === event.key);
        if (job === undefined) return;
        job.store.reload();
        queueRender();
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') queueRender();
    });
    queueRender();
})();
