// ==UserScript==
// @name         atcoder-standings-x-name
// @namespace    https://github.com/hal-mat/atcoder-standings-lang
// @version      2026.12.3.0
// @description  AtCoder の順位表で、プロフィールに X（Twitter）の ID を載せているユーザーは、AtCoder のユーザー名の代わりに X の ID（@…）を表示します。
// @description:en Shows the X (Twitter) ID (@…) instead of the AtCoder user name on AtCoder standings for users who list it on their AtCoder profile.
// @author       hal-mat
// @license      Apache-2.0
// @homepageURL  https://github.com/hal-mat/atcoder-standings-lang
// @supportURL   https://github.com/hal-mat/atcoder-standings-lang/issues
// @downloadURL  https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-x-name.user.js
// @updateURL    https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-x-name.user.js
// @match        https://atcoder.jp/contests/*/standings*
// @exclude      https://atcoder.jp/contests/*/standings/json*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
    'use strict';

    // 取得した X の ID を使い回す期間です。
    const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

    // X の ID は AtCoder のプロフィールページにしか載っていないので、1 人 1 ページずつ、1.1 秒空けて取ります。
    // atcoder-standings-lang が AtCoder のコンテスト成績を取るときと同じ名前の Web Lock を使い、両方を入れていても順番に取ります。
    const REQUEST_INTERVAL = 1100;
    const RETRY_DELAY = 60 * 1000;
    // 見えている行の上下、画面いくつ分の行まで先に取得するか。
    const PREFETCH_SCREENS = 1;
    const STORAGE_KEY = 'atcoder-standings-x-name';
    const MAX_CACHED_USERS = 5000;
    const LOCK_NAME = 'atcoder-userscripts:atcoder.jp';
    const NAME_TAG = 'atcoder-x-name';
    const HIDDEN_ATTR = 'data-x-name-hidden';
    const USER_PATH = /^\/users\/([^/]+)\/?$/;
    const X_PROFILE_URL = /^(?:https?:)?\/\/(?:www\.)?(?:twitter|x)\.com\/@?([A-Za-z0-9_]{1,15})\/?$/i;

    /** @type {(value: unknown) => boolean} */
    const isCacheEntry = (value) => Array.isArray(value) && Number.isFinite(value[0]) && typeof value[1] === 'string';

    /** @type {() => Record<string, [number, string]>} ユーザーごとの [取得した時刻, X の ID（載せていなければ空文字）] */
    const readStorage = () => {
        /** @type {Record<string, [number, string]>} */
        const users = {};
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
            if (saved?.version === 1 && saved.users && typeof saved.users === 'object') {
                for (const [key, entry] of Object.entries(saved.users)) {
                    if (isCacheEntry(entry)) users[key] = entry;
                }
            }
        } catch {
            // 壊れていれば作り直す
        }
        return users;
    };

    // このタブで取得した分です。保存に失敗しても、同じユーザーを取り直し続けないよう手元にも持っておきます。
    /** @type {Map<string, [number, string]>} */
    const fetchedHere = new Map();
    /** @type {Record<string, [number, string]>} */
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
            console.warn('[atcoder-standings-x-name] 取得した X の ID を保存できませんでした', e);
        }
    };

    /** @type {(key: string) => boolean} */
    const isFresh = (key) => cache[key] !== undefined && Date.now() - cache[key][0] < CACHE_TTL;

    /** @type {Map<string, number>} 取得に失敗したユーザーと、その時刻 */
    const failedAt = new Map();
    let pausedUntil = 0;

    /** @type {(ms: number) => Promise<void>} */
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /** @type {(userId: string) => Promise<string>} プロフィールの「X(Twitter) ID」の行から ID を読みます。載せていなければ空文字を返します。 */
    const fetchXId = async (userId) => {
        const res = await fetch(`/users/${encodeURIComponent(userId)}`);
        if (res.status === 404) return '';
        if (!res.ok) {
            if (res.status === 429 || res.status >= 500) pausedUntil = Date.now() + RETRY_DELAY;
            throw new Error(`HTTP ${res.status}`);
        }
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        for (const th of doc.querySelectorAll('table.dl-table th')) {
            if (!/twitter|^\s*X\b/i.test(th.textContent)) continue;
            const href = th.parentElement?.querySelector('td a[href]')?.getAttribute('href') ?? '';
            const match = X_PROFILE_URL.exec(href.trim());
            if (match !== null) return match[1];
        }
        return '';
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

    // AtCoder のユーザー名の span は文字ごと残して隠し、すぐ後ろに X の ID を出す独自の要素を置きます。
    // X の ID は CSS の content で出すので、リンクの textContent も、リンク内で最初の span の文字も AtCoder のユーザー名のままです。
    // ユーザー名を `.username span` などの文字から読む他のスクリプト（ac-predictor など）を壊さないためです。
    // 順位表は Vue が描き直し、ページ送りでは行の要素を使い回して別のユーザーに書き換えるので、毎回すべての行を見直します。
    const render = () => {
        /** @type {Set<Element>} */
        const owned = new Set();
        for (const [anchor, userId] of userAnchors()) {
            const nameSpan = anchor.querySelector(':scope > span');
            const xId = cache[userId.toLowerCase()]?.[1] ?? '';
            if (nameSpan === null || xId === '') continue;
            let xName = /** @type {HTMLElement | null} */ (anchor.querySelector(`:scope > ${NAME_TAG}`));
            if (xName === null) xName = document.createElement(NAME_TAG);
            if (xName.previousElementSibling !== nameSpan) nameSpan.after(xName);
            // レーティングの色は、AtCoder がユーザー名の span に付けた class と style をそのまま写します。
            // 太字は span にだけ当たる CSS なので、計算後の太さも写します。
            if (xName.className !== nameSpan.className) xName.className = nameSpan.className;
            const style = [nameSpan.getAttribute('style'), `font-weight: ${getComputedStyle(nameSpan).fontWeight}`]
                .filter(Boolean).join('; ');
            if (xName.getAttribute('style') !== style) xName.setAttribute('style', style);
            if (xName.dataset.xName !== `@${xId}`) xName.dataset.xName = `@${xId}`;
            if (xName.title !== `AtCoder: ${userId}`) xName.title = `AtCoder: ${userId}`;
            if (!nameSpan.hasAttribute(HIDDEN_ATTR)) nameSpan.setAttribute(HIDDEN_ATTR, '');
            owned.add(xName);
        }
        for (const xName of root.querySelectorAll(NAME_TAG)) {
            if (!owned.has(xName)) xName.remove();
        }
        for (const nameSpan of root.querySelectorAll(`[${HIDDEN_ATTR}]`)) {
            if (!owned.has(nameSpan.nextElementSibling)) nameSpan.removeAttribute(HIDDEN_ATTR);
        }
        observer.takeRecords();
    };

    /** @type {() => string | null} 見えている行を優先して、次にプロフィールを取るユーザーを選びます。 */
    const nextUserToFetch = () => {
        const margin = window.innerHeight * PREFETCH_SCREENS;
        let nearby = null;
        for (const [anchor, userId] of userAnchors()) {
            const key = userId.toLowerCase();
            if (isFresh(key) || Date.now() - (failedAt.get(key) ?? -Infinity) < RETRY_DELAY) continue;
            const rect = anchor.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.bottom < -margin || rect.top > window.innerHeight + margin) continue;
            if (rect.bottom >= 0 && rect.top <= window.innerHeight) return userId;
            nearby ??= userId;
        }
        return nearby;
    };

    /** @type {(userId: string) => Promise<void>} 別のタブや atcoder-standings-lang とも順番を合わせ、1 件ずつ間を空けて取ります。 */
    const requestInTurn = (userId) => {
        const key = userId.toLowerCase();
        const task = async () => {
            reloadCache(); // 別のタブが先に取っていればそれを使う
            if (isFresh(key)) {
                failedAt.delete(key);
                render();
                return;
            }
            try {
                fetchedHere.set(key, [Date.now(), await fetchXId(userId)]);
                reloadCache();
                writeStorage();
                failedAt.delete(key);
            } catch (e) {
                // fetch 自体の失敗（TypeError）は通信できない状態なので、しばらく誰の分も取りに行かない
                if (e instanceof TypeError) pausedUntil = Date.now() + RETRY_DELAY;
                failedAt.set(key, Date.now());
                console.warn(`[atcoder-standings-x-name] ${userId} のプロフィールを取得できませんでした`, e);
            }
            render();
            await sleep(REQUEST_INTERVAL);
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

    const observer = new MutationObserver(queueRender);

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
        a.username > span[${HIDDEN_ATTR}] { display: none !important; }
        ${NAME_TAG}::after { content: attr(data-x-name); }
    `;
    document.head.append(style);

    reloadCache();
    // 「コンテスト前のレーティングで表示」などで名前の色が変わったときも写し直すよう、class と style の変化も見ます。
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'class', 'style'] });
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
