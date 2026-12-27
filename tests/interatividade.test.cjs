const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function extract(file, name) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', file), 'utf8');
    const match = source.match(new RegExp(`function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n\\}`));
    assert.ok(match, `Função ${name} não encontrada.`);
    return match[0];
}

test('cadastro de produto usa etapas mobile com ações fixas', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'admin.css'), 'utf8');
    const script = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'admin.js'), 'utf8');

    assert.match(html, /class="product-form-progress"/);
    assert.match(html, /data-product-step="1"/);
    assert.match(html, /id="productFormNext"/);
    assert.match(html, /id="productFormSubmit"/);
    assert.match(html, /id="productFormSummary"/);
    assert.match(html, /id="productImagePreview"/);
    assert.match(css, /\.product-form-actions\s*\{[^}]*position:\s*fixed/s);
    assert.match(script, /function showProductFormStep\(step\)/);
    assert.match(script, /validateProductFormStep\(productFormStep\)/);
    assert.match(script, /Já existe um produto cadastrado com o nome/);
});

test('configuração de horários usa os campos corretos e valida fechamento', () => {
    const script = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'admin.js'), 'utf8');

    assert.match(script, /form\.elements\.closeTime\.value/);
    assert.match(script, /form\.elements\.displayText\.value/);
    assert.doesNotMatch(script, /form\.element\.closeTime/);
    assert.match(script, /Selecione pelo menos um dia de funcionamento/);
    assert.match(script, /O horário de fechamento deve ser posterior/);
});

test('painel administrativo oferece dashboard, rascunho, offline e ações em lote', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const script = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'admin.js'), 'utf8');
    const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8'));

    assert.match(html, /id="adminDashboard"/);
    assert.match(html, /id="adminConnectionStatus"/);
    assert.match(html, /id="restoreProductDraft"/);
    assert.match(html, /id="adminProductBatchActions"/);
    assert.match(script, /matos-soft-product-draft/);
    assert.match(script, /runBatchProductAvailability/);
    assert.match(script, /logsAdministrativos/);
    assert.match(rules.rules.logsAdministrativos['.write'], /administradores/);
});

test('seção de perfil possui classes responsivas para evitar overflow mobile', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'admin.css'), 'utf8');

    assert.match(html, /id="storeProfileForm" class="[^"]*admin-profile-form/);
    assert.match(html, /id="storeLogoPreview"[^>]*admin-profile-logo-preview/);
    assert.match(html, /id="storeBannerPreview"[^>]*admin-profile-banner-preview/);
    assert.match(css, /\.admin-profile-grid\s*>/);
    assert.match(css, /\.admin-profile-preview\s*\{/);
    assert.match(css, /overflow-x:\s*hidden/);
});

test('estado fechado do cardápio usa vermelho e não herda o verde do tema', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

    assert.match(css, /\.store-status\.is-open \.store-status-indicator\s*\{[^}]*#22c55e/s);
    assert.match(css, /\.store-status\.is-closed \.store-status-indicator\s*\{[^}]*#dc2626/s);
});

test('tema não aplica cache vermelho antes do Firebase responder', () => {
    const theme = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'tema.js'), 'utf8');

    assert.doesNotMatch(theme, /aplicarTemaSalvo\(\);/);
    assert.doesNotMatch(theme, /accent:\s*'#c0392b'/);
    assert.doesNotMatch(theme, /dark:\s*'#a52e22'/);
    assert.match(theme, /accent:\s*'#1b3d26'/);
    assert.match(theme, /onValue\(ref\(db, 'configuracoes\/perfil'\)/);
});

test('adição de produtos da cozinha usa grades separadas no desktop e mobile', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'cozinha.css'), 'utf8');

    assert.match(css, /\.command-add-form\s*\{[^}]*grid-template-columns:\s*minmax\(180px,\s*2fr\)/s);
    assert.match(css, /\.order-add-product\s+\.command-add-form\s*\{[^}]*grid-template-columns:\s*minmax\(180px,\s*1fr\)\s+92px/s);
    assert.match(css, /\.command-add-submit\s*\{[^}]*width:\s*100%/s);
    assert.match(css, /@media \(max-width:\s*767\.98px\)[\s\S]*\.command-add-form\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+72px/s);
});

test('arquivos web usam revalidação e o PWA tem nova versão de cache', () => {
    const firebaseConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase.json'), 'utf8'));
    const sw = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'sw.js'), 'utf8');
    const cacheHeaders = firebaseConfig.hosting.headers
        .filter(entry => ['**/*.html', '**/*.css', '**/*.js'].includes(entry.source))
        .flatMap(entry => entry.headers);

    assert.equal(cacheHeaders.length, 3);
    assert.ok(cacheHeaders.every(header =>
        header.key === 'Cache-Control'
        && header.value.includes('no-cache')
    ));
    assert.match(sw, /Matos-Soft-v1\.0\.17/);
});

test('página Minha Conta não mantém vermelho como fallback inicial', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'account.css'), 'utf8');
    const html = fs.readFileSync(path.join(__dirname, '..', 'conta.html'), 'utf8');

    assert.doesNotMatch(css, /#c0392b|#a52e22|192,\s*57,\s*43/);
    assert.match(css, /--cor-tema:\s*#1b3d26/);
    assert.match(css, /--cor-tema-escuro:\s*#153d1f/);
    assert.match(html, /class="account-header"/);
});

test('CSS do admin, cozinha, rastreio e navegação usam fallbacks verdes', () => {
    const files = [
        'css/admin.css',
        'css/cozinha.css',
        'css/rastreio.css',
        'css/mobile-navigation.css',
        'css/account.css'
    ];

    for (const file of files) {
        const css = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
        assert.doesNotMatch(css, /#(?:c0392b|a52e22|b42318|951b12)/);
        assert.doesNotMatch(css, /192,\s*57,\s*43/);
    }
});

test('comandas agrupam produto e tamanho em seleções separadas', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'html', 'cozinha.html'), 'utf8');
    const script = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'cozinha.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'cozinha.css'), 'utf8');

    assert.ok(html.includes('visao-comandas'));
    assert.match(script, /function obterProdutosBaseComanda/);
    assert.match(script, /function obterProdutoSelecionadoComanda/);
    assert.match(script, /name="tamanho"/);
    assert.match(script, /atualizarOpcoesTamanhoComanda/);
    assert.match(css, /\.command-size-field/);
});

test('impressão do navegador quebra pedidos em 40 colunas sem alterar o padrão Bluetooth', () => {
    const functions = [
        'normalizarTextoCP860',
        'quebrarTexto32Colunas',
        'textoDetalhesItemParaImpressao',
        'adicionarLinhaTicket',
        'adicionarDetalheItemTicket',
        'centralizarTexto32Colunas',
        'adicionarLinhaValorTicket',
        'obterTaxaEntregaComanda',
        'criarLinhasComanda32Colunas',
        'formatarMoeda',
        'escaparHtml',
        'imprimirComandaNavegador'
    ].map(name => extract('cozinha.js', name)).join('\n');
    let htmlImpresso = '';
    const iframe = {
        style: {},
        contentWindow: {
            document: {
                open() {},
                write(html) { htmlImpresso = html; },
                close() {}
            }
        }
    };
    const context = vm.createContext({
        CP860_BYTES: new Map(),
        LARGURA_COMANDA: 48,
        LARGURA_COMANDA_NAVEGADOR: 40,
        obterDataPedido: () => null,
        document: {
            getElementById: () => null,
            createElement: () => iframe,
            body: { appendChild() {} }
        },
        window: { setTimeout() {} }
    });
    vm.runInContext(functions, context);

    const pedido = {
        id: '123',
        cliente: 'Cliente de nome bastante longo para testar quebra',
        endereco: 'Rua de exemplo com nome comprido e numero 123',
        entrega: 'Delivery',
        taxaEntrega: 5,
        pagamento: 'Dinheiro',
        trocoPara: 100,
        total: 45,
        itens: [{
            nome: 'Pizza com nome longo para verificar quebra de linha',
            quantidade: 2,
            preco: 20,
            adicionais: [{ nome: 'Adicional com nome longo para testar quebra', preco: 1e40 }],
            observacao: 'Sem cebola e com bastante molho adicional'
        }]
    };

    context.imprimirComandaNavegador(pedido);
    const textoImpresso = htmlImpresso.match(/<pre class="comprovante">([\s\S]*?)<\/pre>/)[1]
        .replace(/<\/?strong>/g, '');
    const linhas = textoImpresso.split('\n');
    assert.ok(linhas.every(linha => linha.length <= 40));
    assert.ok(linhas.includes('-'.repeat(40)));
    assert.match(linhas.join(' ').replace(/\s+/g, ' '), /Pizza com nome longo para verificar quebra de linha/);
    assert.match(linhas.join(' ').replace(/\s+/g, ' '), /Sem cebola e com bastante molho adicional/);
    assert.match(textoImpresso, /TOTAL: R\$ 45,00/);
    assert.match(textoImpresso, /Devolver: R\$ 55,00/);

    const linhasBluetooth = context.criarLinhasComanda32Colunas(pedido);
    assert.ok(linhasBluetooth.some(linha => linha.texto === '-'.repeat(48)));
    assert.ok(linhasBluetooth.every(linha => linha.texto.length <= 48));
});

test('página inicial possui uma única estrutura body/html', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

    assert.equal((html.match(/<html\b/gi) || []).length, 1);
    assert.equal((html.match(/<body\b/gi) || []).length, 1);
    assert.equal((html.match(/<\/body>/gi) || []).length, 1);
    assert.equal((html.match(/<\/html>/gi) || []).length, 1);
});

test('perfil sincroniza a logo entre index, login, conta, rastreio e cozinha', () => {
    const theme = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'tema.js'), 'utf8');
    const pages = [
        'index.html',
        'login.html',
        'conta.html',
        'rastreio.html',
        'admin-login.html',
        'html/cozinha.html'
    ].map(file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));

    assert.match(theme, /export function aplicarLogoDaLoja/);
    assert.match(theme, /header-logo/);
    assert.match(theme, /login-logo/);
    assert.match(theme, /kitchen-login-logo/);
    assert.match(theme, /account-brand img/);
    assert.match(theme, /configuracoes\/perfil/);
    assert.match(theme, /storeProfile/);
    assert.ok(pages.some(html => html.includes('class="header-logo"') || html.includes('class="login-logo"') || html.includes('kitchen-login-logo')));
});

test('mensagens do painel administrativo ficam visíveis como notificações com fechamento', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'admin.css'), 'utf8');
    const script = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'admin.js'), 'utf8');

    assert.match(html, /id="adminFeedback"/);
    assert.match(html, /id="adminFeedbackClose"/);
    assert.match(css, /\.admin-feedback\s*\{[^}]*position:\s*fixed/s);
    assert.match(css, /\.admin-feedback\s*\{[^}]*z-index:\s*2000/s);
    assert.match(script, /feedbackHideTimer\s*=\s*window\.setTimeout/);
    assert.match(script, /feedbackClose\.addEventListener\('click', dismissFeedback\)/);
});

test('falha ao carregar o Analytics não impede a inicialização do Firebase', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'firebase.js'), 'utf8')
        .replace(/^import .* from .*;\s*$/gm, '')
        .replace('import("https://www.gstatic.com/firebasejs/12.17.0/firebase-analytics.js")', 'loadAnalytics()')
        .replace('export { app, analytics, db };', 'this.result = { app, db };');
    const warnings = [];
    const app = {};
    const db = {};
    const context = {
        firebaseConfig: {},
        initializeApp: () => app,
        getDatabase: () => db,
        loadAnalytics: () => Promise.reject(new Error('Analytics indisponível')),
        console: { warn: (...args) => warnings.push(args) }
    };

    vm.runInNewContext(source, context);
    assert.equal(context.result.app, app);
    assert.equal(context.result.db, db);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0][1].message, /Analytics indisponível/);
});

test('política permite o endpoint de long polling do Realtime Database como script e iframe', () => {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase.json'), 'utf8'));
    const headers = config.hosting.headers.flatMap(entry => entry.headers);
    const policy = headers.find(header => header.key === 'Content-Security-Policy').value;
    const directives = policy.split(';').map(directive => directive.trim());
    for (const name of ['script-src', 'frame-src']) {
        const sources = directives.find(directive => directive.startsWith(`${name} `)).split(/\s+/);
        assert.ok(sources.includes('https://*.firebaseio.com/.lp'));
        assert.ok(!sources.includes('https://*.firebaseio.com'));
    }
});

test('carrinho separa itens iguais ao ultrapassar o limite por item', () => {
    let cart = [{ nome: 'Pizza', quantidade: 19 }];
    const context = {
        getCart: () => cart,
        saveCart: value => { cart = value; }
    };
    vm.runInNewContext(`${extract('script.js', 'addToCart')}; this.addToCart = addToCart;`, context);
    context.addToCart({ nome: 'Pizza', quantidade: 1 });
    context.addToCart({ nome: 'Pizza', quantidade: 2 });
    assert.deepEqual(cart.map(item => item.quantidade), [20, 2]);
});

test('pino do mapa substitui o endereço anterior e ignora respostas de pontos antigos', async () => {
    const rua = { value: 'Rua Antiga' };
    const bairro = { value: 'Bairro Antigo' };
    const status = { hidden: true, textContent: '' };
    const respostas = [];
    const context = {
        document: {
            getElementById: id => ({
                rua,
                bairro,
                'status-endereco-mapa': status
            })[id]
        },
        fetch: () => new Promise(resolve => respostas.push(resolve)),
        console: { warn() {} }
    };
    vm.runInNewContext(
        `let enderecoLookupRequestId = 0; async ${extract('entrega-zona.js', 'preencherEnderecoPeloPonto')}; this.preencherEnderecoPeloPonto = preencherEnderecoPeloPonto;`,
        context
    );

    const primeiraBusca = context.preencherEnderecoPeloPonto(-8.89, -36.49);
    const buscaAtual = context.preencherEnderecoPeloPonto(-8.90, -36.50);
    respostas[1]({
        ok: true,
        json: async () => ({ address: { road: 'Rua Nova', suburb: 'Centro' } })
    });
    await buscaAtual;
    assert.equal(rua.value, 'Rua Nova');
    assert.equal(bairro.value, 'Centro');

    respostas[0]({
        ok: true,
        json: async () => ({ address: { road: 'Rua Antiga', suburb: 'Bairro Antigo' } })
    });
    await primeiraBusca;
    assert.equal(rua.value, 'Rua Nova');
    assert.equal(bairro.value, 'Centro');
    assert.match(status.textContent, /Endereço atualizado/);
});

test('link de rastreamento usa o domínio atual da loja', () => {
    const context = {
        URL,
        window: { location: { origin: 'https://matos-soft-garanhuns.web.app' } }
    };
    vm.runInNewContext(
        `${extract('script.js', 'criarLinkDeRastreio')}; this.criarLinkDeRastreio = criarLinkDeRastreio;`,
        context
    );
    const link = new URL(context.criarLinkDeRastreio('ABCDEFGHIJKLMNOPQRST'));
    assert.equal(link.origin, 'https://matos-soft-garanhuns.web.app');
    assert.equal(link.pathname, '/rastreio.html');
    assert.equal(link.searchParams.get('id'), 'ABCDEFGHIJKLMNOPQRST');
    assert.doesNotMatch(link.href, /projeto-pizzaria-8cc61/);
});

test('cardápio mostra dados parciais ao demorar e atualiza quando chegam mais dados', async () => {
    let source = extract('script.js', 'initDynamicFirebaseMenu');
    const renderStart = source.indexOf('    const render = () => {');
    const renderEnd = source.indexOf('    let catalogLoadTimedOut = false;', renderStart);
    assert.ok(renderStart >= 0 && renderEnd > renderStart);
    source = `${source.slice(0, renderStart)}    const render = () => { renderCount++; };\n${source.slice(renderEnd)}`;
    const pending = {};
    const status = { textContent: '', hidden: true };
    const grid = {};
    const navigation = {};
    const menu = {
        querySelectorAll: selector => selector === '.grid' ? [grid] : [],
        querySelector: () => navigation
    };
    let timeout;
    const context = {
        document: {
            querySelector: () => menu,
            getElementById: () => status
        },
        window: { setTimeout: fn => { timeout = fn; return 1; }, clearTimeout() {} },
        ref: (_db, name) => name,
        db: {},
        get: name => new Promise(resolve => { pending[name] = resolve; }),
        cardapioInicialCarregado: true,
        finalizarCarregamentoPagina() {},
        renderCount: 0,
        console
    };
    vm.runInNewContext(`${source}; initDynamicFirebaseMenu();`, context);
    pending.produtos({ val: () => ({}) });
    await new Promise(resolve => setImmediate(resolve));
    timeout();
    assert.equal(context.renderCount, 1);
    assert.equal(status.hidden, false);
    pending.ofertas({ val: () => ({}) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(context.renderCount, 2);
    assert.equal(status.hidden, false);
    pending.combos({ val: () => ({}) });
    pending.secoes({ val: () => ({}) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(status.hidden, true);
});

test('atualizar dados da pizzaria mantém o crédito do desenvolvedor no rodapé', () => {
    const copyright = { textContent: '' };
    const credit = { textContent: "Desenvolvido por Matos'Soft" };
    const footer = {
        children: [copyright, credit],
        style: { removeProperty() {} },
        set textContent(value) { this.children = [value]; }
    };
    const label = {};
    const hours = {};
    const storeStatus = {
        querySelector: selector => selector === '.store-status-label' ? label : hours,
        classList: { toggle() {} }
    };
    const context = {
        document: {
            getElementById: id => ({
                storeStatus,
                storeFooterCopyright: copyright
            })[id],
            querySelector: selector => selector === 'footer' ? footer : null,
            documentElement: { style: { removeProperty() {} } }
        },
        db: {},
        ref: (_db, name) => name,
        onValue: (key, next) => {
            if (key === 'configuracoes/funcionamento') next({ exists: () => false });
            else next({ val: () => ({ storeName: "Matos'Soft" }) });
        },
        finalizarCarregamentoPagina() {},
        atualizarCorTemaNavegador() {},
        window: { setInterval() {} },
        console,
        Intl,
        Date
    };
    vm.runInNewContext(`${extract('script.js', 'initStoreStatus')}; initStoreStatus();`, context);
    assert.match(copyright.textContent, /Matos'Soft/);
    assert.equal(footer.children[1], credit);
    assert.equal(credit.textContent, "Desenvolvido por Matos'Soft");
});

test('checkout verifica validade e valor mínimo antes de aplicar o cupom selecionado', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'script.js'), 'utf8');
    const handler = source.match(/        couponButton\.addEventListener\('click', async \(\) => \{[\s\S]*?\n        \}\);/);
    assert.ok(handler);
    let click;
    let coupon;
    const feedback = { textContent: '', classList: { add() {}, remove() {} } };
    const context = {
        couponButton: { addEventListener: (_, fn) => { click = fn; } },
        couponInput: { value: 'PROMO' },
        couponFeedback: feedback,
        activeCheckoutCoupon: null,
        renderCartTable() {},
        updateSelectedProductTotal() {},
        get: async () => ({ val: () => coupon }),
        ref: (_, name) => name,
        db: {},
        getCart: () => [{ preco: 30, quantidade: 1 }],
        getCartTotal: cart => cart[0].preco,
        formatPrice: value => value.toFixed(2).replace('.', ','),
        calculateCouponDiscount: () => 5,
        form: null,
        console
    };
    vm.runInNewContext(handler[0], context);
    coupon = { tipo: 'fixo', valor: 5, validade: '2000-01-01' };
    await click();
    assert.match(feedback.textContent, /fora da validade/);
    assert.equal(context.activeCheckoutCoupon, null);
    coupon = { tipo: 'fixo', valor: 5, pedidoMinimo: 50 };
    await click();
    assert.match(feedback.textContent, /pedido mínimo/);
    assert.equal(context.activeCheckoutCoupon, null);
    coupon = { tipo: 'fixo', valor: 5, pedidoMinimo: 20 };
    await click();
    assert.match(feedback.textContent, /Cupom aplicado/);
    assert.equal(context.activeCheckoutCoupon.codigo, 'PROMO');
    assert.equal(context.couponButton.disabled, false);

    let resolveRead;
    context.get = () => new Promise(resolve => { resolveRead = resolve; });
    const pending = click();
    assert.equal(context.couponButton.disabled, true);
    context.couponInput.value = 'OUTRO';
    resolveRead({ val: () => coupon });
    await pending;
    assert.equal(context.activeCheckoutCoupon, null);
    assert.equal(context.couponButton.disabled, false);
});

test('etapas de rastreio não inventam entrega ou progresso para cancelamento e status desconhecido', () => {
    const makeStep = () => ({
        classes: new Set(),
        attributes: {},
        classList: { toggle(name, enabled) { enabled ? this.owner.classes.add(name) : this.owner.classes.delete(name); } },
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; }
    });
    const steps = [makeStep(), makeStep(), makeStep()];
    steps.forEach(step => { step.classList.owner = step; });
    const final = {};
    const timeline = {
        classList: { toggle() {} },
        querySelector: () => final,
        querySelectorAll: () => steps
    };
    const context = {};
    vm.runInNewContext(`${extract('rastreio.js', 'atualizarEtapas')}; this.atualizarEtapas = atualizarEtapas;`, context);
    context.atualizarEtapas('Pronto / Retirada', timeline);
    assert.equal(final.textContent, 'Pronto / Retirada');
    assert.equal(steps[2].attributes['aria-current'], 'step');
    assert.ok(steps[0].classes.has('is-complete'));
    for (const status of ['Cancelado', 'desconhecido', 'toString']) {
        context.atualizarEtapas(status, timeline);
        assert.ok(steps.every(step => !step.attributes['aria-current'] && !step.classes.has('is-complete')));
    }
});

test('página pública de rastreio não expõe dados de troco', () => {
    const rastreio = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'rastreio.js'), 'utf8');
    const cozinha = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'cozinha.js'), 'utf8');

    assert.doesNotMatch(rastreio, /trocoPara|Troco para|levar R\$/);
    assert.match(rastreio, /dados pessoais e os valores do pedido não são exibidos/);
    assert.match(cozinha, /trocoPara|Troco p/);
});

test('rastreio sem código mostra orientação em vez de redirecionar sem contexto', () => {
    const help = { hidden: true };
    const details = { hidden: false };
    const context = {
        document: {
            getElementById: id => ({ trackingLinkHelp: help, trackingDetails: details })[id]
        }
    };
    vm.runInNewContext(
        `${extract('rastreio.js', 'mostrarOrientacaoRastreio')}; this.mostrarOrientacaoRastreio = mostrarOrientacaoRastreio;`,
        context
    );
    context.mostrarOrientacaoRastreio();
    assert.equal(help.hidden, false);
    assert.equal(details.hidden, true);
});

test('cozinha destaca e atualiza os cartões nos limites de 15 e 30 minutos', () => {
    const now = 2_000_000_000;
    class FakeDate extends Date { static now() { return now; } }
    const card = { classes: new Set() };
    card.classList = { toggle: (name, enabled) => enabled ? card.classes.add(name) : card.classes.delete(name) };
    const element = {
        dataset: {},
        classes: new Set(),
        closest: () => card
    };
    element.classList = { toggle: (name, enabled) => enabled ? element.classes.add(name) : element.classes.delete(name) };
    const context = { Date: FakeDate, document: { querySelectorAll: () => [element] } };
    const functions = ['minutosDeEspera', 'formatarTempoEspera', 'classeTempoEspera', 'atualizarTemposEspera']
        .map(name => extract('cozinha.js', name)).join('\n');
    vm.runInNewContext(`${functions}; this.atualizarTemposEspera = atualizarTemposEspera;`, context);
    for (const [minutes, expected] of [[14, ''], [15, 'order-wait-warning'], [29, 'order-wait-warning'], [30, 'order-wait-late']]) {
        element.dataset.orderTimestamp = String(now - minutes * 60_000);
        context.atualizarTemposEspera();
        assert.equal(card.classes.has('order-wait-warning'), expected === 'order-wait-warning');
        assert.equal(card.classes.has('order-wait-late'), expected === 'order-wait-late');
        if (minutes === 30) assert.match(element.textContent, /Atenção/);
    }
});
