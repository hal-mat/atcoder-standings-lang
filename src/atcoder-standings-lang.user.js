// ==UserScript==
// @name         atcoder-standings-lang
// @namespace    https://github.com/hal-mat/atcoder-standings-lang
// @version      2026.12.3.0
// @description  AtCoder の順位表で、ユーザー名の横によく使う言語（AC した問題数の多い順）を表示します。uesugi6111 さん作、iilj さん改良のスクリプトを、今の AtCoder Problems で動くように直した版です。
// @description:en Shows each user's most-used languages (by accepted problems on AtCoder Problems) next to their name on AtCoder standings.
// @author       hal-mat (original: uesugi6111, iilj)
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
 * 取得した時刻と、AtCoder Problems が返した言語ごとの AC 問題数
 * @typedef {[number, LanguageCount[]]} CacheEntry
 */

(() => {
    'use strict';

    // 名前の横に出す言語の数です。
    const MAX_LANGUAGES = 3;
    // 2 番目以降の言語は、1 番目の言語の AC 問題数のこの割合以上のときだけ出します。0 にすると元の版と同じく常に出します。
    const MIN_RATIO = 0.1;
    // 名前の横には出さない言語です（マウスを重ねたときの一覧には出ます）。Text は出力だけを提出する問題で使われます。
    const HIDDEN_LANGUAGES = ['Text'];
    // 取得した言語を使い回す期間です。AC が 1 問もないユーザーは早めに取り直します。
    const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
    const EMPTY_CACHE_TTL = 24 * 60 * 60 * 1000;

    // 旧版が使っていた resources/lang.json は非推奨になり、各言語の上位 1000 人しか載らなくなったので、ユーザーごとの API を使います。
    const API_URL = 'https://kenkoooo.com/atcoder/atcoder-api/v3/user/language_rank?user=';
    // AtCoder Problems の API は「1 秒以上空けてアクセスする」決まりです。
    const REQUEST_INTERVAL = 1100;
    const RETRY_DELAY = 60 * 1000;
    // 見えている行の上下、画面いくつ分の行まで先に取得するか。
    const PREFETCH_SCREENS = 1;
    const STORAGE_KEY = 'atcoder-standings-lang';
    const MAX_CACHED_USERS = 5000;
    const MAX_TOOLTIP_LINES = 20;
    const LOCK_NAME = 'atcoder-standings-lang:api';
    const LABEL_CLASS = 'atcoder-standings-lang';
    const TOOLTIP_CLASS = 'atcoder-standings-lang-tooltip';
    const USER_PATH = /^\/users\/([^/]+)\/?$/;

    const TEXT = window.LANG === 'en' ? {
        header: 'Accepted problems (AtCoder Problems)',
        pending: 'Loading languages from AtCoder Problems',
        error: 'Could not load from AtCoder Problems. Will retry later.',
        more: (n) => `and ${n} more`,
    } : {
        header: 'AC した問題数（AtCoder Problems）',
        pending: 'AtCoder Problems から言語を取得しています',
        error: 'AtCoder Problems から取得できませんでした。しばらくしてから取り直します',
        more: (n) => `ほか ${n} 言語`,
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

    /** @type {(entry: CacheEntry | undefined) => boolean} */
    const isFresh = (entry) => entry !== undefined
        && Date.now() - entry[0] < (entry[1].length > 0 ? CACHE_TTL : EMPTY_CACHE_TTL);

    /** @type {(value: unknown) => boolean} */
    const isCacheEntry = (value) => Array.isArray(value) && Number.isFinite(value[0]) && Array.isArray(value[1])
        && value[1].every((item) => Array.isArray(item) && typeof item[0] === 'string' && Number.isFinite(item[1]));

    /** @type {() => Record<string, CacheEntry>} */
    const readStorage = () => {
        /** @type {Record<string, CacheEntry>} */
        const users = {};
        try {
            const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
            if (data?.version === 1 && data.users && typeof data.users === 'object') {
                for (const [key, entry] of Object.entries(data.users)) {
                    if (isCacheEntry(entry)) users[key] = entry;
                }
            }
        } catch {
            // 壊れていれば作り直す
        }
        return users;
    };

    // このタブで取得した分です。保存に失敗しても、同じユーザーを取り直し続けないよう手元にも持っておきます。
    /** @type {Map<string, CacheEntry>} */
    const fetchedHere = new Map();
    /** @type {Record<string, CacheEntry>} */
    let cache = {};
    const reloadCache = () => {
        cache = readStorage();
        for (const [key, entry] of fetchedHere) {
            if (!(cache[key]?.[0] >= entry[0])) cache[key] = entry;
        }
    };

    const writeStorage = () => {
        const keys = Object.keys(cache);
        if (keys.length > MAX_CACHED_USERS) {
            keys.sort((a, b) => cache[a][0] - cache[b][0]);
            for (const key of keys.slice(0, keys.length - MAX_CACHED_USERS)) delete cache[key];
        }
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, users: cache }));
        } catch (e) {
            console.warn('[atcoder-standings-lang] 取得した言語を保存できませんでした', e);
        }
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

    /** @type {Map<string, number>} 取得に失敗したユーザーと、その時刻 */
    const failedAt = new Map();

    /** @type {(text: string) => string} */
    const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

    /** @type {(label: HTMLElement) => string[]} */
    const tooltipLines = (label) => {
        if (label.dataset.aslState === 'error') return [TEXT.error];
        const entry = cache[label.dataset.aslUser];
        if (entry === undefined) return [TEXT.pending];
        const languages = mergeLanguages(entry[1]);
        const lines = languages.slice(0, MAX_TOOLTIP_LINES).map(([name, count]) => `${name} : ${count}`);
        if (languages.length > MAX_TOOLTIP_LINES) lines.push(TEXT.more(languages.length - MAX_TOOLTIP_LINES));
        return [TEXT.header, ...lines];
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

    /** @type {(label: HTMLElement, entry: CacheEntry | undefined, state: string) => void} */
    const fillLabel = (label, entry, state) => {
        label.replaceChildren();
        label.hidden = false;
        if (state === 'error') {
            label.textContent = '?';
            return;
        }
        if (entry === undefined) {
            label.textContent = '…';
            return;
        }
        const shown = mergeLanguages(entry[1]).filter(([name]) => !HIDDEN_LANGUAGES.includes(name));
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
            const entry = cache[key];
            const state = entry !== undefined ? `ok:${entry[0]}` : failedAt.has(key) ? 'error' : 'pending';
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
            label.dataset.aslState = state;
            fillLabel(label, entry, state);
        }
        for (const label of root.querySelectorAll(`.${LABEL_CLASS}`)) {
            if (owned.has(label)) continue;
            detachTooltip(label);
            label.remove();
        }
        releaseRemovedTooltips(observer.takeRecords());
    };

    /** @type {() => string | null} 見えている行を優先して、次に API から取るユーザーを選びます。 */
    const nextUserToFetch = () => {
        const margin = window.innerHeight * PREFETCH_SCREENS;
        let nearby = null;
        for (const [anchor, userId] of userAnchors()) {
            const key = userId.toLowerCase();
            if (isFresh(cache[key]) || Date.now() - (failedAt.get(key) ?? -Infinity) < RETRY_DELAY) continue;
            const rect = anchor.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.bottom < -margin || rect.top > window.innerHeight + margin) continue;
            if (rect.bottom >= 0 && rect.top <= window.innerHeight) return userId;
            nearby ??= userId;
        }
        return nearby;
    };

    let pausedUntil = 0;

    /** @type {(userId: string) => Promise<boolean>} API を呼んだときは true を返します。 */
    const fetchLanguages = async (userId) => {
        const key = userId.toLowerCase();
        reloadCache(); // 別のタブが先に取っていればそれを使う
        if (isFresh(cache[key])) {
            failedAt.delete(key);
            render();
            return false;
        }
        try {
            const res = await fetch(API_URL + encodeURIComponent(userId));
            if (!res.ok) {
                if (res.status === 429 || res.status >= 500) pausedUntil = Date.now() + RETRY_DELAY;
                throw new Error(`HTTP ${res.status}`);
            }
            const json = await res.json();
            if (!Array.isArray(json)) throw new Error('Unexpected response');
            /** @type {LanguageCount[]} */
            const languages = json
                .filter((item) => typeof item?.language === 'string' && Number.isFinite(item.count) && item.count > 0)
                .map((item) => [item.language, item.count]);
            fetchedHere.set(key, [Date.now(), languages]);
            reloadCache();
            writeStorage();
            failedAt.delete(key);
        } catch (e) {
            // fetch 自体の失敗（TypeError）は通信できない状態なので、しばらく誰の分も取りに行かない
            if (e instanceof TypeError) pausedUntil = Date.now() + RETRY_DELAY;
            failedAt.set(key, Date.now());
            console.warn(`[atcoder-standings-lang] ${userId} の言語を取得できませんでした`, e);
        }
        render();
        return true;
    };

    /** @type {(ms: number) => Promise<void>} */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /** @type {(userId: string) => Promise<void>} 別のタブとも順番を合わせ、API を 1 件ずつ間を空けて呼びます。 */
    const requestInTurn = (userId) => {
        const task = async () => {
            if (await fetchLanguages(userId)) await sleep(REQUEST_INTERVAL);
        };
        return navigator.locks ? navigator.locks.request(LOCK_NAME, task) : task();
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
                const userId = nextUserToFetch();
                if (userId === null) break;
                await requestInTurn(userId);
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
        .${LABEL_CLASS}[data-asl-state="pending"], .${LABEL_CLASS}[data-asl-state="error"] { opacity: 0.4; }
        .${TOOLTIP_CLASS} .tooltip-inner { max-width: 280px; text-align: left; }
    `;
    document.head.append(style);

    reloadCache();
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY) return;
        reloadCache();
        queueRender();
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') queueRender();
    });
    queueRender();
})();
