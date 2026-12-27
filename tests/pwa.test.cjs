const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const workerSource = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'sw.js'), 'utf8');

function createWorker() {
    const listeners = {};
    const entries = new Map();
    const deleted = [];
    const failures = new Set(['/css/account.css']);
    const cache = {
        async add(request) {
            if (failures.has(request.url)) throw new Error('indisponível');
            entries.set(request.url, { source: 'precache' });
        },
        async put(request, response) { entries.set(typeof request === 'string' ? request : request.url, response); },
        async match(request) { return entries.get(typeof request === 'string' ? request : request.url); }
    };
    const state = {
        network: async () => ({ ok: true, source: 'network', clone() { return this; } }),
        skipped: false,
        claimed: false
    };
    const context = {
        self: {
            location: { origin: 'https://pizzaria.example' },
            clients: { async claim() { state.claimed = true; } },
            async skipWaiting() { state.skipped = true; },
            addEventListener(type, listener) { listeners[type] = listener; }
        },
        caches: {
            async open() { return cache; },
            async keys() { return ['Matos-Soft-old', 'outro-cache']; },
            async delete(key) { deleted.push(key); }
        },
        Request: class { constructor(url) { this.url = url; } },
        URL,
        Promise,
        console: { warn() {} },
        fetch: (...args) => state.network(...args)
    };
    vm.runInNewContext(workerSource, context);

    return {
        listeners, entries, deleted, failures, state,
        async dispatchFetch(request) {
            let result;
            listeners.fetch({ request, respondWith(promise) { result = promise; } });
            return result;
        }
    };
}

test('service worker ativa mesmo se um recurso opcional não puder ser armazenado', async () => {
    const worker = createWorker();
    const add = worker.entries.set.bind(worker.entries);
    worker.state.network = async () => { throw new Error('sem rede'); };
    let install;
    worker.listeners.install({ waitUntil(promise) { install = promise; } });
    await install;
    assert.equal(worker.state.skipped, true);
    assert.ok(worker.entries.has('/index.html'));
    assert.equal(worker.entries.has('/css/account.css'), false);
    add('/css/style.css', { source: 'cached' });

    let activate;
    worker.listeners.activate({ waitUntil(promise) { activate = promise; } });
    await activate;
    assert.equal(worker.state.claimed, true);
    assert.deepEqual(worker.deleted, ['Matos-Soft-old']);
});

test('mantém o service worker anterior quando faltam arquivos essenciais', async () => {
    const worker = createWorker();
    worker.failures.add('/javascript/script.js');
    let install;
    worker.listeners.install({ waitUntil(promise) { install = promise; } });
    await assert.rejects(install, /indisponível/);
    assert.equal(worker.state.skipped, false);
    assert.deepEqual(worker.deleted, []);
});

test('usa rede primeiro para CSS e JavaScript, mantendo fallback offline', async () => {
    const worker = createWorker();
    const request = {
        url: 'https://pizzaria.example/css/style.css',
        method: 'GET',
        destination: 'style'
    };
    worker.entries.set(request.url, { source: 'old-cache' });
    let options;
    worker.state.network = async (_request, init) => {
        options = init;
        return { ok: true, source: 'updated', clone() { return this; } };
    };
    const updated = await worker.dispatchFetch(request);
    assert.equal(updated.source, 'updated');
    assert.equal(options.cache, 'no-cache');
    assert.equal(worker.entries.get(request.url).source, 'updated');

    worker.state.network = async () => { throw new Error('sem conexão'); };
    const offline = await worker.dispatchFetch(request);
    assert.equal(offline.source, 'updated');
});

test('navegação offline usa a página correta sem trocar erro HTTP por cache', async () => {
    const worker = createWorker();
    const request = {
        url: 'https://pizzaria.example/rastreio.html?id=abc',
        method: 'GET',
        destination: 'document',
        mode: 'navigate'
    };
    worker.entries.set('/rastreio.html', { source: 'tracking-cache' });
    worker.state.network = async () => { throw new Error('sem conexão'); };
    assert.equal((await worker.dispatchFetch(request)).source, 'tracking-cache');

    worker.state.network = async () => ({ ok: false, status: 404 });
    assert.equal((await worker.dispatchFetch(request)).status, 404);
});

test('atualiza página offline sem guardar parâmetros de rastreio na chave do cache', async () => {
    const worker = createWorker();
    const request = {
        url: 'https://pizzaria.example/rastreio.html?id=abc',
        method: 'GET',
        destination: 'document',
        mode: 'navigate'
    };
    const response = await worker.dispatchFetch(request);
    assert.equal(response.source, 'network');
    assert.equal(worker.entries.get('/rastreio.html').source, 'network');
    assert.equal(worker.entries.has(request.url), false);
});

function createHint({ standalone = false, dismissed = false } = {}) {
    const events = {};
    const hint = { hidden: true };
    const createButton = () => ({
        hidden: false,
        disabled: false,
        listeners: {},
        addEventListener(type, fn) { this.listeners[type] = fn; }
    });
    const dismiss = createButton();
    const yesButton = createButton();
    const noButton = createButton();
    const installButton = createButton();
    installButton.hidden = true;
    const choices = { hidden: false };
    const message = { textContent: '' };
    const elements = {
        pwaOpenHint: hint,
        pwaOpenHintDismiss: dismiss,
        pwaOpenHintMessage: message,
        pwaOpenHintChoices: choices,
        pwaOpenHintYes: yesButton,
        pwaOpenHintNo: noButton,
        pwaInstallButton: installButton
    };
    let saved = dismissed ? 'true' : null;
    const context = {
        document: { getElementById: id => elements[id] },
        window: {
            matchMedia: () => ({ matches: standalone, addEventListener() {} }),
            addEventListener(type, fn) { events[type] = fn; }
        },
        navigator: {},
        localStorage: {
            getItem: () => saved,
            setItem: (_key, value) => { saved = value; }
        },
        console
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'javascript', 'pwa-aviso.js'), 'utf8'), context);
    return { hint, dismiss, yesButton, noButton, installButton, choices, message, events, getSaved: () => saved };
}

test('aviso aparece no navegador, pode ser fechado e não aparece no aplicativo', () => {
    const browser = createHint();
    assert.equal(browser.hint.hidden, false);
    browser.dismiss.listeners.click();
    assert.equal(browser.hint.hidden, true);
    assert.equal(browser.getSaved(), 'true');
    assert.equal(createHint({ dismissed: true }).hint.hidden, true);
    assert.equal(createHint({ standalone: true }).hint.hidden, true);
});

test('resposta sim orienta a abrir o aplicativo instalado', () => {
    const browser = createHint();
    browser.yesButton.listeners.click();
    assert.equal(browser.choices.hidden, true);
    assert.match(browser.message.textContent, /ícone na tela inicial/);
    assert.equal(browser.installButton.hidden, true);
});

test('resposta não abre o aviso nativo de instalação quando disponível', async () => {
    const browser = createHint();
    let prevented = false;
    let promptCalls = 0;
    browser.events.beforeinstallprompt({
        preventDefault() { prevented = true; },
        async prompt() { promptCalls++; },
        userChoice: Promise.resolve({ outcome: 'accepted' })
    });
    browser.noButton.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(prevented, true);
    assert.equal(promptCalls, 1);
    assert.equal(browser.hint.hidden, true);
    assert.equal(browser.getSaved(), 'true');
});

test('oferece instruções quando o navegador não permite aviso nativo e botão se ficar disponível', async () => {
    const browser = createHint();
    browser.noButton.listeners.click();
    assert.match(browser.message.textContent, /menu do navegador/);
    assert.equal(browser.installButton.hidden, true);
    let promptCalls = 0;
    browser.events.beforeinstallprompt({
        preventDefault() {},
        async prompt() { promptCalls++; },
        userChoice: Promise.resolve({ outcome: 'dismissed' })
    });
    assert.equal(browser.installButton.hidden, false);
    browser.installButton.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(promptCalls, 1);
    assert.match(browser.message.textContent, /não concluída/);
    assert.equal(browser.hint.hidden, false);
});

test('avisa sobre atualização posterior sem recarregar durante o uso', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'tema.js'), 'utf8');
    const match = source.match(/function registrarServiceWorker\(\) \{[\s\S]*?\n\}/);
    assert.ok(match);
    const events = {};
    const elements = {};
    let updateChecks = 0;
    let registeredOptions;
    const serviceWorker = {
        controller: null,
        addEventListener(type, handler) { events[type] = handler; },
        async register(_path, options) {
            registeredOptions = options;
            return { scope: '/', async update() { updateChecks++; } };
        }
    };
    const context = {
        navigator: { serviceWorker },
        document: {
            readyState: 'complete',
            getElementById: id => elements[id],
            addEventListener() {},
            createElement: () => ({
                style: {},
                children: [],
                setAttribute() {},
                addEventListener() {},
                append(...children) { this.children.push(...children); }
            }),
            body: { append(element) { elements[element.id] = element; } }
        },
        window: { addEventListener() {}, location: { reload() { throw new Error('Não deve recarregar sozinho'); } } },
        console: { info() {}, warn() {} },
        Date
    };
    vm.runInNewContext(`${match[0]}; registrarServiceWorker();`, context);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(registeredOptions.updateViaCache, 'none');
    assert.equal(updateChecks, 1);
    serviceWorker.controller = {};
    events.controllerchange();
    assert.equal(elements.pwaUpdateNotice, undefined);
    events.controllerchange();
    assert.ok(elements.pwaUpdateNotice);
    assert.match(elements.pwaUpdateNotice.children[0].textContent, /atualização/);
});
