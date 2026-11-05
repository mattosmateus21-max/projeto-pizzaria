// Importações e Inicialização do Firebase
import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
import { ref, get, onValue, update, push, runTransaction } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";

const auth = getAuth(app);
const pedidosRef = ref(db, 'pedidos');
const comandasRef = ref(db, 'comandas');
const caixasRef = ref(db, 'caixas');

let filtroAtual = 'ativos';
let ultimosDadosRecebidos = null;
let dataInicial = '';
let dataFinal = '';
let dataInicialComandas = '';
let dataFinalComandas = '';
let dataPadraoHistorico = '';
let removerListenerPedidos = null;
let removerListenerComandas = null;
let removerListenerCaixas = null;
let painelInicializado = false;
let ultimasComandas = null;
let ultimosCaixas = null;
let catalogoCardapio = [];
let idsAnterioresPedidos = null;
let alertasNovosPedidosAtivos = false;
let contextoAudioAlertas = null;

const loginForm = document.getElementById('kitchenLoginForm');
const loginMessage = document.getElementById('kitchenLoginMessage');
const loginButton = document.getElementById('kitchenLoginButton');
const loginPanel = document.getElementById('kitchenLogin');
const kitchenPanel = document.getElementById('kitchenPanel');
const orderAlertsButton = document.getElementById('orderAlertsButton');
const orderAlertsStatus = document.getElementById('orderAlertsStatus');

orderAlertsButton.addEventListener('click', async () => {
    if (alertasNovosPedidosAtivos) {
        alertasNovosPedidosAtivos = false;
        orderAlertsButton.textContent = '🔕 Ativar alertas';
        orderAlertsButton.setAttribute('aria-pressed', 'false');
        orderAlertsStatus.textContent = 'Alertas de novos pedidos desativados.';
        return;
    }

    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    try {
        if (AudioContextConstructor && !contextoAudioAlertas) {
            contextoAudioAlertas = new AudioContextConstructor();
        }
        if (contextoAudioAlertas?.state === 'suspended') {
            await contextoAudioAlertas.resume();
        }
    } catch (error) {
        console.error('Não foi possível ativar o som para novos pedidos:', error);
    }

    if (contextoAudioAlertas?.state !== 'running' && typeof navigator.vibrate !== 'function') {
        orderAlertsStatus.textContent = 'Este navegador não oferece suporte a som ou vibração para alertas.';
        return;
    }

    alertasNovosPedidosAtivos = true;
    orderAlertsButton.textContent = '🔔 Alertas ativados';
    orderAlertsButton.setAttribute('aria-pressed', 'true');
    orderAlertsStatus.textContent = 'Alertas ativados. O som e a vibração serão usados quando disponíveis.';
});

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    loginMessage.hidden = true;
    loginButton.disabled = true;

    try {
        const email = document.getElementById('kitchenEmail').value.trim();
        const password = document.getElementById('kitchenPassword').value;
        await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
        console.error('Erro ao entrar no painel da cozinha:', error);
        loginMessage.textContent = mensagemErroLogin(error);
        loginMessage.hidden = false;
    } finally {
        loginButton.disabled = false;
    }
});

document.getElementById('kitchenLogoutButton').addEventListener('click', async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error('Erro ao sair do painel da cozinha:', error);
        window.alert('Não foi possível encerrar a sessão. Tente novamente.');
    }
});

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        if (removerListenerPedidos) {
            removerListenerPedidos();
            removerListenerPedidos = null;
        }
        if (removerListenerComandas) {
            removerListenerComandas();
            removerListenerComandas = null;
        }
        if (removerListenerCaixas) {
            removerListenerCaixas();
            removerListenerCaixas = null;
        }
        painelInicializado = false;
        ultimosDadosRecebidos = null;
        idsAnterioresPedidos = null;
        ultimasComandas = null;
        ultimosCaixas = null;
        limparDadosPainel();
        kitchenPanel.hidden = true;
        loginPanel.hidden = false;
        return;
    }

    try {
        const acesso = await get(ref(db, `funcionarios/${user.uid}`));
        if (acesso.val() !== true) {
            loginMessage.textContent = 'Este usuário não tem autorização para acessar a cozinha. Peça ao proprietário para liberar seu acesso.';
            loginMessage.hidden = false;
            await signOut(auth);
            return;
        }

        loginMessage.hidden = true;
        loginPanel.hidden = true;
        kitchenPanel.hidden = false;
        iniciarPainelAutorizado();
    } catch (error) {
        console.error('Erro ao verificar autorização do painel:', error);
        loginMessage.textContent = 'Não foi possível verificar sua autorização. Confira a configuração do Firebase e tente novamente.';
        loginMessage.hidden = false;
        try {
            await signOut(auth);
        } catch (signOutError) {
            console.error('Erro ao encerrar sessão após falha de autorização:', signOutError);
        }
    }
});

function mensagemErroLogin(error) {
    if (error.code === 'auth/invalid-credential' || error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password') {
        return 'E-mail ou senha incorretos.';
    }
    if (error.code === 'auth/too-many-requests') {
        return 'Muitas tentativas. Aguarde um pouco e tente novamente.';
    }
    if (error.code === 'auth/network-request-failed') {
        return 'Falha de conexão. Verifique a internet e tente novamente.';
    }
    if (error.code === 'auth/invalid-email') {
        return 'Informe um endereço de e-mail válido.';
    }
    return 'Não foi possível entrar. Verifique seus dados ou tente novamente mais tarde.';
}

function iniciarPainelAutorizado() {
    if (painelInicializado) return;
    painelInicializado = true;
    migrarRastreiosLegados().catch(error => {
        console.error('Erro ao migrar links de rastreio existentes:', error);
        const feedback = document.getElementById('orderActionFeedback');
        if (feedback) {
            feedback.textContent = 'Não foi possível atualizar os links de rastreio antigos.';
            feedback.hidden = false;
        }
    });

    removerListenerPedidos = onValue(pedidosRef, (snapshot) => {
        ultimosDadosRecebidos = snapshot.val();
        atualizarIndicadoresPedidos(ultimosDadosRecebidos);
        detectarNovosPedidos(ultimosDadosRecebidos);
        renderizarPedidos();
        renderizarCaixa();
    }, (error) => {
        console.error('Erro ao carregar pedidos da cozinha:', error);
        const container = document.getElementById('lista-pedidos');
        if (container) {
            container.innerHTML =
                '<div class="col-12 text-center text-danger py-5"><h4>Não foi possível carregar os pedidos. Verifique sua conexão e autorização.</h4></div>';
        }
    });

    removerListenerComandas = onValue(comandasRef, (snapshot) => {
        ultimasComandas = snapshot.val() || {};
        atualizarIndicadoresPedidos(ultimosDadosRecebidos);
        renderizarComandas();
        renderizarPedidos();
        renderizarCaixa();
    }, (error) => {
        console.error('Erro ao carregar comandas:', error);
        const mensagem = error.code === 'PERMISSION_DENIED'
            ? 'Acesso às comandas negado. Publique as regras atualizadas de database.rules.json no Firebase.'
            : 'Não foi possível carregar as comandas. Verifique sua conexão e tente novamente.';
        const container = document.getElementById('lista-comandas');
        if (container) container.innerHTML = `<div class="col-12 text-danger">${mensagem}</div>`;
    });

    removerListenerCaixas = onValue(caixasRef, (snapshot) => {
        ultimosCaixas = snapshot.val() || {};
        renderizarCaixa();
        renderizarHistoricoComandas();
        renderizarPedidos();
    }, (error) => {
        console.error('Erro ao carregar fechamentos de caixa:', error);
        const container = document.getElementById('cashSummary');
        if (container) container.innerHTML =
            `<p class="text-danger">${error.code === 'PERMISSION_DENIED'
                ? 'Acesso ao caixa negado. Publique as regras atualizadas de database.rules.json no Firebase.'
                : 'Não foi possível carregar os fechamentos de caixa.'}</p>`;
    });

    carregarCatalogoCardapio();
}

function limparDadosPainel() {
    [
        'lista-pedidos',
        'lista-pedidos-historico',
        'lista-comandas',
        'lista-comandas-historico',
        'cashSummary'
    ].forEach(id => {
        const container = document.getElementById(id);
        if (container) container.replaceChildren();
    });

    ['activeOrdersCount', 'completedOrdersCount', 'paidOrdersCount'].forEach(id => {
        const indicador = document.getElementById(id);
        if (indicador) indicador.textContent = '0';
    });

    ['cashFeedback', 'orderActionFeedback', 'commandActionFeedback', 'commandHistoryFeedback'].forEach(id => {
        const feedback = document.getElementById(id);
        if (feedback) {
            feedback.textContent = '';
            feedback.hidden = true;
        }
    });

    if (orderAlertsButton) {
        alertasNovosPedidosAtivos = false;
        orderAlertsButton.textContent = '🔕 Ativar alertas';
        orderAlertsButton.setAttribute('aria-pressed', 'false');
    }
    if (orderAlertsStatus) orderAlertsStatus.textContent = '';
}

async function migrarRastreiosLegados() {
    const rastreamentoRef = ref(db, 'rastreamento');
    const [pedidosSnapshot, rastreiosSnapshot] = await Promise.all([
        get(pedidosRef),
        get(rastreamentoRef)
    ]);
    const pedidos = pedidosSnapshot.val() || {};
    const rastreios = rastreiosSnapshot.val() || {};
    const atualizacoes = {};

    Object.entries(pedidos).forEach(([chave, pedido]) => {
        if (!/^[A-Za-z0-9_-]{20}$/.test(chave) || !pedido || typeof pedido !== 'object' || rastreios[chave]) {
            return;
        }

        const statusPermitidos = [
            'Recebido',
            'Em preparação',
            'Pronto / Retirada',
            'Pronto / Consumir no local',
            'Saiu para entrega',
            'Cancelado'
        ];
        const status = statusPermitidos.includes(pedido.status) ? pedido.status : 'Recebido';
        const id = typeof pedido.id === 'string' ? pedido.id.slice(0, 16) : `#${chave.slice(-4)}`;
        const timestamp = Number.isFinite(pedido.timestamp) ? pedido.timestamp : Date.now();

        const pagamentoPermitido = ['À vista', 'Cartão', 'Pix'].includes(pedido.pagamento);
        atualizacoes[`rastreamento/${chave}`] = {
            id,
            status,
            timestamp,
            ...(pagamentoPermitido ? { pagamento: pedido.pagamento } : {}),
            ...(pedido.pagamento === 'Pix' && Number.isFinite(pedido.total) && pedido.total > 0
                ? { total: pedido.total }
                : {})
        };
    });

    if (Object.keys(atualizacoes).length) await update(ref(db), atualizacoes);
}

function atualizarIndicadoresPedidos(dados) {
    const pedidos = Object.entries(dados || {}).filter(([, pedido]) => pedido && typeof pedido === 'object');
    const ativos = pedidos.filter(([, pedido]) => !pedidoConcluido(pedido.status || 'Recebido')).length;
    const concluidos = pedidos.filter(([, pedido]) =>
        pedido.status !== 'Cancelado' && pedidoConcluido(pedido.status || 'Recebido')
    ).length;
    const comandasConcluidas = Object.values(ultimasComandas || {}).reduce((total, dadosMesa) =>
        total + Object.values(dadosMesa?.sessoes || {}).filter(sessao => sessao?.status === 'fechada').length,
        0
    );
    const pagos = pedidos.filter(([, pedido]) => pedido.pagamentoConfirmado === true).length;

    document.getElementById('activeOrdersCount').textContent = String(ativos);
    document.getElementById('completedOrdersCount').textContent = String(concluidos + comandasConcluidas);
    document.getElementById('paidOrdersCount').textContent = String(pagos);
}

function detectarNovosPedidos(dados) {
    const pedidos = Object.entries(dados || {}).filter(([, pedido]) => pedido && typeof pedido === 'object');
    const idsAtuais = new Set(pedidos.map(([id]) => id));

    if (idsAnterioresPedidos) {
        const quantidadeNovos = pedidos.filter(([id, pedido]) =>
            !idsAnterioresPedidos.has(id) && !pedidoConcluido(pedido.status || 'Recebido')
        ).length;
        if (quantidadeNovos > 0) alertarNovosPedidos(quantidadeNovos);
    }

    idsAnterioresPedidos = idsAtuais;
}

function alertarNovosPedidos(quantidade) {
    if (!alertasNovosPedidosAtivos) return;

    const reproduzirSinalSonoro = () => {
        if (contextoAudioAlertas?.state !== 'running') return;
        const agora = contextoAudioAlertas.currentTime;
        [880, 660].forEach((frequencia, indice) => {
            const inicio = agora + indice * 0.28;
            const oscilador = contextoAudioAlertas.createOscillator();
            const volume = contextoAudioAlertas.createGain();
            oscilador.frequency.value = frequencia;
            volume.gain.setValueAtTime(0.0001, inicio);
            volume.gain.exponentialRampToValueAtTime(0.14, inicio + 0.02);
            volume.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.2);
            oscilador.connect(volume);
            volume.connect(contextoAudioAlertas.destination);
            oscilador.start(inicio);
            oscilador.stop(inicio + 0.21);
        });
    };

    if (contextoAudioAlertas?.state === 'running') {
        reproduzirSinalSonoro();
    } else if (contextoAudioAlertas?.state === 'suspended') {
        contextoAudioAlertas.resume()
            .then(reproduzirSinalSonoro)
            .catch(error => console.error('Não foi possível reproduzir o alerta sonoro:', error));
    }

    if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(quantidade > 1 ? [180, 80, 180, 80, 180] : [180, 80, 180]);
    }

    orderAlertsStatus.textContent = quantidade === 1
        ? 'Chegou um novo pedido.'
        : `Chegaram ${quantidade} novos pedidos.`;
}

async function carregarCatalogoCardapio() {
    const status = document.getElementById('commandCatalogStatus');

    try {
        const resposta = await fetch('/index.html', { cache: 'no-store' });
        if (!resposta.ok) throw new Error(`Falha ao carregar o cardápio: HTTP ${resposta.status}`);

        const documento = new DOMParser().parseFromString(await resposta.text(), 'text/html');
        const produtos = [];
        documento.querySelectorAll('.menu-category').forEach((categoria, categoriaIndex) => {
            categoria.querySelectorAll('.carousel-item').forEach((card, produtoIndex) => {
                const titulo = card.querySelector('h3:not(.menu-category-title)')?.textContent.trim();
                if (!titulo) return;
                const categoriaEhPizza = categoria.querySelector('.menu-category-title')?.textContent
                    .toLocaleLowerCase('pt-BR')
                    .includes('pizza') === true;

                const tamanho = card.querySelector('.pizza-size');
                const bordas = Array.from(card.querySelectorAll('.pizza-crust option[data-extra]'))
                    .map(opcao => ({
                        nome: opcao.value,
                        adicional: lerPreco(opcao.dataset.extra)
                    }))
                    .filter(opcao => opcao.nome && Number.isFinite(opcao.adicional));
                const opcoesTamanho = tamanho
                    ? Array.from(tamanho.querySelectorAll('option[data-price]'))
                    : [];
                const opcoes = opcoesTamanho.length
                    ? opcoesTamanho.map(opcao => ({
                        nome: `${titulo} (${opcao.value})`,
                        preco: lerPreco(opcao.dataset.price)
                    }))
                    : [{
                        nome: titulo,
                        preco: lerPreco(card.querySelector('.select-order')?.dataset.price
                            || card.querySelector('.add-to-cart')?.dataset.price)
                    }];

                opcoes.forEach((opcao, opcaoIndex) => {
                    if (!Number.isFinite(opcao.preco) || opcao.preco < 0) return;
                    produtos.push({
                        chave: `produto-${categoriaIndex}-${produtoIndex}-${opcaoIndex}`,
                        nome: opcao.nome,
                        preco: opcao.preco,
                        ehPizza: categoriaEhPizza,
                        bordas
                    });
                });
            });
        });

        if (produtos.length === 0) throw new Error('Nenhum produto com preço válido foi encontrado no cardápio.');
        catalogoCardapio = produtos;
        if (status) status.textContent = `${produtos.length} opções do cardápio disponíveis para pedidos e comandas.`;
        renderizarComandas();
        renderizarPedidos();
    } catch (error) {
        console.error('Erro ao carregar catálogo para as comandas:', error);
        if (status) status.textContent = 'Não foi possível carregar o cardápio. Atualize a página ou tente novamente.';
    }
}

function lerPreco(valor) {
    if (typeof valor !== 'string' || !valor.trim()) return Number.NaN;
    return Number.parseFloat(valor.trim().replace(',', '.'));
}

function chaveMesa(mesa) {
    return `mesa-${Array.from(String(mesa).trim())
        .map(caractere => caractere.codePointAt(0).toString(16))
        .join('_')}`;
}

function pedidoJaIncluido(pedidoKey, pedido) {
    const mesa = String(pedido?.mesa || '').trim();
    if (!mesa || !ultimasComandas) return false;
    const sessoes = ultimasComandas[chaveMesa(mesa)]?.sessoes || {};
    return Object.values(sessoes).some(sessao => sessao?.pedidos?.[pedidoKey] === true);
}

function renderizarComandas() {
    const container = document.getElementById('lista-comandas');
    if (!container) {
        renderizarHistoricoComandas();
        return;
    }

    const comandasAbertas = Object.entries(ultimasComandas || {}).flatMap(([mesaKey, dadosMesa]) => {
        const id = dadosMesa?.ativaId;
        const sessao = id ? dadosMesa?.sessoes?.[id] : null;
        return sessao?.status === 'aberta' ? [{ mesaKey, sessao }] : [];
    });

    const comandasAguardandoPagamento = Object.entries(ultimasComandas || {}).flatMap(([mesaKey, dadosMesa]) =>
        Object.values(dadosMesa?.sessoes || {})
            .filter(sessao => sessao?.status === 'fechada' && sessao.pagamentoConfirmado !== true)
            .map(sessao => ({ mesaKey, sessao }))
    ).sort((a, b) => Number(b.sessao.fechadaEm) - Number(a.sessao.fechadaEm));
    const opcoesCatalogo = catalogoCardapio.map(produto =>
        `<option value="${escaparHtml(produto.chave)}">${escaparHtml(produto.nome)} — R$ ${formatarMoeda(produto.preco)}</option>`
    ).join('');
    const formularioNovaComanda = `<div class="col-12">
        <form class="command-create-form" data-action="criar-comanda">
            <h3 class="command-add-title">Lançar pedido para uma mesa</h3>
            <div class="command-create-field">
                <label for="nova-comanda-mesa">Mesa</label>
                <input class="form-control" id="nova-comanda-mesa" name="mesa" type="text" maxlength="12" placeholder="Número ou identificação" required>
            </div>
            <div class="command-create-field command-create-product">
                <label for="nova-comanda-produto">Produto do cardápio</label>
                <select class="form-select" id="nova-comanda-produto" name="produto" required ${catalogoCardapio.length ? '' : 'disabled'}>
                    <option value="" selected disabled>Selecione um produto...</option>${opcoesCatalogo}
                </select>
            </div>
            <div class="command-create-field">
                <label for="nova-comanda-quantidade">Quantidade</label>
                <input class="form-control" id="nova-comanda-quantidade" name="quantidade" type="number" min="1" max="99" value="1" required>
            </div>
            <div class="command-create-field command-create-crust">
                <label class="command-add-crust-label" for="nova-comanda-borda" hidden>Borda</label>
                <select class="form-select command-add-crust" id="nova-comanda-borda" name="borda" hidden>
                    <option value="0" selected>Sem borda</option>
                </select>
            </div>
            <button class="btn btn-danger" type="submit" ${catalogoCardapio.length ? '' : 'disabled'}>Lançar na mesa</button>
        </form>
    </div>`;
    const comandasAbertasHtml = comandasAbertas.map(({ mesaKey, sessao }) => {
        const itens = Array.isArray(sessao.itens) ? sessao.itens : [];
        const itensHtml = itens.length
            ? itens.map(item => `<li>${escaparHtml(item.nome)} × ${escaparHtml(item.quantidade)} <span class="command-item-note">— R$ ${formatarMoeda(Number(item.preco) * Number(item.quantidade))}</span></li>`).join('')
            : '<li class="text-muted">Nenhum item lançado.</li>';
        const controlesHtml = catalogoCardapio.length
            ? `<form class="command-add-form" data-action="adicionar-item-comanda" data-mesa-key="${escaparHtml(mesaKey)}">
                    <h4 class="command-add-title">Adicionar mais produtos à comanda</h4>
                    <label class="command-add-product-label" for="produto-${escaparHtml(mesaKey)}">Produto do cardápio</label>
                    <select class="form-select command-add-product" id="produto-${escaparHtml(mesaKey)}" name="produto" required>
                        <option value="" selected disabled>Adicionar item do cardápio...</option>${opcoesCatalogo}
                    </select>
                    <label class="command-add-quantity-label" for="quantidade-${escaparHtml(mesaKey)}">Qtd.</label>
                    <input class="form-control command-add-quantity" id="quantidade-${escaparHtml(mesaKey)}" name="quantidade" type="number" min="1" max="99" value="1" required>
                    <label class="command-add-crust-label" for="borda-${escaparHtml(mesaKey)}" hidden>Borda</label>
                    <select class="form-select command-add-crust" id="borda-${escaparHtml(mesaKey)}" name="borda" hidden>
                        <option value="0" selected>Sem borda</option>
                    </select>
                    <button class="btn btn-danger command-add-submit" type="submit">Adicionar à comanda</button>
                </form>`
            : '<p class="small text-muted mb-0">A seleção do cardápio ficará disponível quando ele puder ser carregado.</p>';

        return `<div class="col-12 col-lg-6">
            <article class="command-card">
                <header class="command-card-header">
                    <h3>Mesa ${escaparHtml(sessao.mesa)}</h3>
                    <span class="badge text-bg-success">Aberta</span>
                </header>
                <div class="command-card-body">
                    <ul class="command-items">${itensHtml}</ul>
                    <p class="command-total">Total: R$ ${formatarMoeda(sessao.total)}</p>
                    ${controlesHtml}
                </div>
                <footer class="command-card-footer">
                    <button class="btn btn-outline-secondary" type="button" data-action="imprimir-comanda-mesa" data-mesa-key="${escaparHtml(mesaKey)}">Imprimir comanda</button>
                    <button class="btn btn-outline-danger" type="button" data-action="fechar-comanda" data-mesa-key="${escaparHtml(mesaKey)}">Fechar comanda</button>
                </footer>
            </article>
        </div>`;
    }).join('');
    const comandasPagamentoHtml = comandasAguardandoPagamento.map(({ mesaKey, sessao }) => {
        const sessaoId = sessao.id || '';
        const dataFechamento = Number(sessao.fechadaEm);
        const exibicao = Number.isFinite(dataFechamento) ? new Date(dataFechamento).toLocaleString('pt-BR') : 'Data não informada';
        const pagamentoHtml = diaCaixaFechado()
            ? '<span class="text-muted">Caixa de hoje fechado; não é possível lançar pagamentos.</span>'
            : `<form class="command-payment-form" data-action="registrar-pagamento-comanda" data-mesa-key="${escaparHtml(mesaKey)}" data-sessao-id="${escaparHtml(sessaoId)}">
                    <label class="visually-hidden" for="pagamento-comanda-${escaparHtml(sessaoId)}">Forma de pagamento da comanda</label>
                    <select class="form-select form-select-sm" id="pagamento-comanda-${escaparHtml(sessaoId)}" name="metodo" required>
                        <option value="" selected disabled>Forma recebida...</option>
                        <option value="Dinheiro">Dinheiro</option>
                        <option value="Pix">Pix</option>
                        <option value="Cartão">Cartão</option>
                    </select>
                    <button class="btn btn-sm btn-success" type="submit">Marcar como paga</button>
                </form>`;
        return `<div class="col-12 col-md-6">
            <article class="command-history-card">
                <div class="command-history-info"><strong>Mesa ${escaparHtml(sessao.mesa)}</strong><span>Fechada em ${escaparHtml(exibicao)}</span><strong>R$ ${formatarMoeda(sessao.total)}</strong>${pagamentoHtml}</div>
                <button class="btn btn-sm btn-outline-secondary" type="button" data-action="imprimir-comanda-historica" data-mesa-key="${escaparHtml(mesaKey)}" data-sessao-id="${escaparHtml(sessaoId)}">Imprimir</button>
            </article>
        </div>`;
    }).join('');
    const mensagemComandasAbertas = comandasAbertas.length === 0
        ? '<div class="col-12"><div class="command-empty"><p class="mb-2">Nenhuma comanda aberta. Use o formulário acima para lançar o primeiro item de uma mesa.</p></div></div>'
        : '';
    const secaoPagamento = comandasAguardandoPagamento.length
        ? `<div class="col-12"><h2 class="h5 mt-3">Comandas fechadas aguardando pagamento</h2></div>${comandasPagamentoHtml}`
        : '';
    container.innerHTML = `${formularioNovaComanda}${mensagemComandasAbertas}${comandasAbertasHtml}${secaoPagamento}`;
    renderizarHistoricoComandas();
}

function renderizarHistoricoComandas() {
    const container = document.getElementById('lista-comandas-historico');
    if (!container) return;
    const comandasFechadas = Object.entries(ultimasComandas || {}).flatMap(([mesaKey, dadosMesa]) =>
        Object.values(dadosMesa?.sessoes || {})
            .filter(sessao => sessao?.status === 'fechada')
            .filter(sessao => {
                const dataFechamento = dataAtualRecife(Number(sessao.fechadaEm));
                return Boolean(dataFechamento) &&
                    (!dataInicialComandas || dataFechamento >= dataInicialComandas) &&
                    (!dataFinalComandas || dataFechamento <= dataFinalComandas);
            })
            .map(sessao => ({ mesaKey, sessao }))
    ).sort((a, b) => Number(b.sessao.fechadaEm) - Number(a.sessao.fechadaEm));
    const historico = comandasFechadas;

    if (historico.length === 0) {
        container.innerHTML = '<p class="col-12 text-muted mb-0">Nenhuma comanda fechada ainda.</p>';
        return;
    }

    container.innerHTML = historico.map(({ mesaKey, sessao }) => {
        const data = Number(sessao.fechadaEm);
        const exibicao = Number.isFinite(data) ? new Date(data).toLocaleString('pt-BR') : 'Data não informada';
        const sessaoId = sessao.id || '';
        const caixaDoPagamentoEmEdicao = caixaEmEdicao(dataAtualRecife(Number(sessao.pagamentoConfirmadoEm)));
        const pagamentoHtml = sessao.pagamentoConfirmado === true
            ? `<span class="text-success fw-bold">Pago via ${escaparHtml(sessao.formaPagamentoReal || 'forma não informada')}</span>
                ${caixaDoPagamentoEmEdicao ? `<form class="history-payment-form" data-action="corrigir-pagamento-comanda" data-mesa-key="${escaparHtml(mesaKey)}" data-sessao-id="${escaparHtml(sessaoId)}">
                    <label class="visually-hidden" for="corrigir-pagamento-comanda-${escaparHtml(sessaoId)}">Corrigir forma de pagamento da comanda</label>
                    <select class="form-select form-select-sm" id="corrigir-pagamento-comanda-${escaparHtml(sessaoId)}" name="metodo" required>
                        <option value="Dinheiro" ${sessao.formaPagamentoReal === 'Dinheiro' ? 'selected' : ''}>Dinheiro</option>
                        <option value="Pix" ${sessao.formaPagamentoReal === 'Pix' ? 'selected' : ''}>Pix</option>
                        <option value="Cartão" ${sessao.formaPagamentoReal === 'Cartão' ? 'selected' : ''}>Cartão</option>
                    </select>
                    <button class="btn btn-sm btn-outline-secondary" type="submit">Corrigir forma</button>
                </form>` : ''}`
            : '<span class="text-muted">Pagamento pendente</span>';
        const excluirHtml = `<button class="btn btn-sm btn-outline-danger" type="button" data-action="excluir-comanda-historica" data-mesa-key="${escaparHtml(mesaKey)}" data-sessao-id="${escaparHtml(sessaoId)}">Excluir comanda</button>`;
        return `<div class="col-12 col-md-6">
            <article class="command-history-card">
                <div class="command-history-info"><strong>Mesa ${escaparHtml(sessao.mesa)}</strong><span>${escaparHtml(exibicao)}</span><strong>R$ ${formatarMoeda(sessao.total)}</strong>${pagamentoHtml}</div>
                <div class="command-history-actions">
                    <button class="btn btn-sm btn-outline-secondary" type="button" data-action="imprimir-comanda-historica" data-mesa-key="${escaparHtml(mesaKey)}" data-sessao-id="${escaparHtml(sessaoId)}">Imprimir</button>
                    ${excluirHtml}
                </div>
            </article>
        </div>`;
    }).join('');
}

['lista-pedidos', 'lista-pedidos-historico'].forEach(id => {
    const containerPedidos = document.getElementById(id);
    containerPedidos?.addEventListener('change', (event) => {
        const selectProduto = event.target.closest('select[name="produto"]');
        if (!selectProduto) return;
        const form = selectProduto.closest('form');
        const produto = catalogoCardapio.find(item => item.chave === selectProduto.value);
        atualizarOpcoesBorda(form, produto);
    });
    containerPedidos?.addEventListener('submit', (event) => {
        const form = event.target.closest('form[data-action="registrar-pagamento-pedido"]');
        const formCorrecao = event.target.closest('form[data-action="corrigir-pagamento-pedido"]');
        const formAdicionarProduto = event.target.closest('form[data-action="adicionar-item-pedido"]');
        if (form) {
            event.preventDefault();
            registrarPagamentoPedido(form);
        } else if (formCorrecao) {
            event.preventDefault();
            corrigirPagamentoPedido(formCorrecao);
        } else if (formAdicionarProduto) {
            event.preventDefault();
            adicionarProdutoAoPedido(formAdicionarProduto);
        }
    });
    containerPedidos?.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;

        if (button.dataset.action === 'status') {
            window.mudarStatus(button.dataset.pedidoId, button.dataset.status);
        } else if (button.dataset.action === 'imprimir') {
            imprimirComanda(button.dataset.pedidoId);
        } else if (button.dataset.action === 'excluir') {
            excluirPedido(button.dataset.pedidoId);
        } else if (button.dataset.action === 'incorporar-comanda') {
            incorporarPedidoNaComanda(button.dataset.pedidoId);
        }
    });
});

const containerComandas = document.getElementById('lista-comandas');
containerComandas?.addEventListener('change', (event) => {
    const selectProduto = event.target.closest('select[name="produto"]');
    if (!selectProduto) return;
    const form = selectProduto.closest('form');
    const produto = catalogoCardapio.find(item => item.chave === selectProduto.value);
    atualizarOpcoesBorda(form, produto);
});
containerComandas?.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    event.preventDefault();
    if (form.dataset.action === 'adicionar-item-comanda') {
        adicionarItemCardapioNaComanda(form);
    } else if (form.dataset.action === 'criar-comanda') {
        lancarPedidoInicialMesa(form);
    } else if (form.dataset.action === 'registrar-pagamento-comanda') {
        registrarPagamentoComanda(form);
    }
});
containerComandas?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'ir-pedidos-ativos') {
        selecionarAbaPainel('ativos');
    } else if (button.dataset.action === 'fechar-comanda') {
        fecharComanda(button.dataset.mesaKey);
    } else if (button.dataset.action === 'imprimir-comanda-mesa') {
        imprimirComandaMesa(button.dataset.mesaKey);
    } else if (button.dataset.action === 'imprimir-comanda-historica') {
        imprimirComandaMesa(button.dataset.mesaKey, button.dataset.sessaoId);
    }
});

const containerHistoricoComandas = document.getElementById('lista-comandas-historico');
containerHistoricoComandas?.addEventListener('submit', (event) => {
    const formCorrecao = event.target.closest('form[data-action="corrigir-pagamento-comanda"]');
    if (formCorrecao) {
        event.preventDefault();
        corrigirPagamentoComanda(formCorrecao);
    }
});
containerHistoricoComandas?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'imprimir-comanda-historica') {
        imprimirComandaMesa(button.dataset.mesaKey, button.dataset.sessaoId);
    } else if (button.dataset.action === 'excluir-comanda-historica') {
        excluirComandaFechada(button.dataset.mesaKey, button.dataset.sessaoId);
    }
});

function atualizarFiltroDataHistorico() {
    renderizarPedidos();
    renderizarHistoricoComandas();
}

dataPadraoHistorico = dataAtualRecife();
dataInicial = dataPadraoHistorico;
dataFinal = dataPadraoHistorico;
dataInicialComandas = dataPadraoHistorico;
dataFinalComandas = dataPadraoHistorico;
document.getElementById('dataInicial').value = dataPadraoHistorico;
document.getElementById('dataFinal').value = dataPadraoHistorico;
document.getElementById('dataInicialComandas').value = dataPadraoHistorico;
document.getElementById('dataFinalComandas').value = dataPadraoHistorico;

const campoDataCaixa = document.getElementById('cashDate');
if (campoDataCaixa) {
    campoDataCaixa.value = dataPadraoHistorico;
    campoDataCaixa.addEventListener('change', renderizarCaixa);
}
document.getElementById('closeCashButton')?.addEventListener('click', fecharCaixaDoDia);
document.getElementById('reopenCashButton')?.addEventListener('click', reabrirCaixaDoDia);

document.getElementById('dataInicial')?.addEventListener('change', (event) => {
    dataInicial = event.target.value;
    atualizarFiltroDataHistorico();
});

document.getElementById('dataFinal')?.addEventListener('change', (event) => {
    dataFinal = event.target.value;
    atualizarFiltroDataHistorico();
});

document.getElementById('limparFiltroDatas')?.addEventListener('click', () => {
    sincronizarDataPadraoHistorico();
    dataInicial = dataPadraoHistorico;
    dataFinal = dataPadraoHistorico;
    document.getElementById('dataInicial').value = dataPadraoHistorico;
    document.getElementById('dataFinal').value = dataPadraoHistorico;
    atualizarFiltroDataHistorico();
});

document.getElementById('dataInicialComandas').addEventListener('change', (event) => {
    dataInicialComandas = event.target.value;
    atualizarFiltroDataHistorico();
});

document.getElementById('dataFinalComandas').addEventListener('change', (event) => {
    dataFinalComandas = event.target.value;
    atualizarFiltroDataHistorico();
});

document.getElementById('limparFiltroComandas').addEventListener('click', () => {
    sincronizarDataPadraoHistorico();
    dataInicialComandas = dataPadraoHistorico;
    dataFinalComandas = dataPadraoHistorico;
    document.getElementById('dataInicialComandas').value = dataPadraoHistorico;
    document.getElementById('dataFinalComandas').value = dataPadraoHistorico;
    atualizarFiltroDataHistorico();
});

document.querySelectorAll('[data-kitchen-tab]').forEach(button => {
    button.addEventListener('click', () => selecionarAbaPainel(button.dataset.kitchenTab));
});
selecionarAbaPainel('ativos');
window.setInterval(() => {
    if (sincronizarDataPadraoHistorico()) atualizarFiltroDataHistorico();
}, 60_000);

function sincronizarDataPadraoHistorico() {
    const hoje = dataAtualRecife();
    if (hoje === dataPadraoHistorico) return false;

    const dataAnterior = dataPadraoHistorico;
    if (dataInicial === dataAnterior && dataFinal === dataAnterior) {
        dataInicial = hoje;
        dataFinal = hoje;
        document.getElementById('dataInicial').value = hoje;
        document.getElementById('dataFinal').value = hoje;
    }
    if (dataInicialComandas === dataAnterior && dataFinalComandas === dataAnterior) {
        dataInicialComandas = hoje;
        dataFinalComandas = hoje;
        document.getElementById('dataInicialComandas').value = hoje;
        document.getElementById('dataFinalComandas').value = hoje;
    }
    const campoCaixa = document.getElementById('cashDate');
    if (campoCaixa?.value === dataAnterior) {
        campoCaixa.value = hoje;
        renderizarCaixa();
    }
    dataPadraoHistorico = hoje;
    return true;
}

function escaparHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, caractere => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[caractere]);
}

function obterDataPedido(timestamp) {
    const valor = Number(timestamp);
    if (!Number.isFinite(valor) || valor <= 0) return null;

    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return null;

    return {
        filtro: dataAtualRecife(valor),
        exibicao: data.toLocaleString('pt-BR', { timeZone: 'America/Recife' })
    };
}

function formatarMoeda(valor) {
    const numero = Number(valor);
    return (Number.isFinite(numero) ? numero : 0).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function dataAtualRecife(timestamp = Date.now()) {
    const data = new Date(timestamp);
    if (Number.isNaN(data.getTime())) return '';
    const partes = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Recife',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(data);
    const valores = Object.fromEntries(partes.map(parte => [parte.type, parte.value]));
    return `${valores.year}-${valores.month}-${valores.day}`;
}

function diaCaixaFechado(data = dataAtualRecife()) {
    const caixa = ultimosCaixas?.[data];
    return Boolean(caixa?.fechadoEm && caixa.emEdicao !== true);
}

function caixaEmEdicao(data) {
    return ultimosCaixas?.[data]?.emEdicao === true;
}

function pagamentoComandaArquivado(mesaKey, sessao) {
    if (sessao?.pagamentoConfirmado !== true) return false;
    const dataPagamento = dataAtualRecife(Number(sessao.pagamentoConfirmadoEm));
    const caixa = ultimosCaixas?.[dataPagamento];
    if (!caixa?.fechadoEm || caixa.emEdicao === true || !Array.isArray(caixa.pagamentos)) return false;

    const referencia = `comandas/${mesaKey}/sessoes/${sessao.id}`;
    return caixa.pagamentos.some(pagamento =>
        pagamento.referencia === referencia ||
        (!pagamento.referencia &&
            pagamento.tipo === 'Comanda' &&
            pagamento.identificador === `Mesa ${sessao.mesa}` &&
            pagamento.metodo === sessao.formaPagamentoReal &&
            Number(pagamento.total) === Number(sessao.total))
    );
}

function pagamentoPedidoArquivado(pedidoKey, pedido) {
    if (pedido?.pagamentoConfirmado !== true) return false;
    const dataPagamento = dataAtualRecife(Number(pedido.pagamentoConfirmadoEm));
    const caixa = ultimosCaixas?.[dataPagamento];
    if (!caixa?.fechadoEm || caixa.emEdicao === true || !Array.isArray(caixa.pagamentos)) return false;

    return caixa.pagamentos.some(pagamento =>
        pagamento.referencia === `pedidos/${pedidoKey}` ||
        (!pagamento.referencia &&
            pagamento.tipo === 'Pedido' &&
            pagamento.identificador === (pedido.id || pedidoKey) &&
            pagamento.metodo === pedido.formaPagamentoReal &&
            Number(pagamento.total) === Number(pedido.total))
    );
}

function obterPagamentosDoDia(data) {
    const pagamentos = [];
    Object.entries(ultimosDadosRecebidos || {}).forEach(([pedidoKey, pedido]) => {
        if (!pedido || pedido.entrega === 'Consumir no local' ||
            pedido.pagamentoConfirmado !== true ||
            dataAtualRecife(Number(pedido.pagamentoConfirmadoEm)) !== data) return;
        pagamentos.push({
            tipo: 'Pedido',
            referencia: `pedidos/${pedidoKey}`,
            identificador: pedido.id || pedidoKey,
            metodo: pedido.formaPagamentoReal || 'Não informado',
            total: Number(pedido.total) || 0
        });
    });

    Object.entries(ultimasComandas || {}).forEach(([mesaKey, dadosMesa]) => {
        Object.values(dadosMesa?.sessoes || {}).forEach(sessao => {
            if (sessao?.status !== 'fechada' || sessao.pagamentoConfirmado !== true ||
                dataAtualRecife(Number(sessao.pagamentoConfirmadoEm)) !== data) return;
            pagamentos.push({
                tipo: 'Comanda',
                referencia: `comandas/${mesaKey}/sessoes/${sessao.id}`,
                identificador: `Mesa ${sessao.mesa}`,
                metodo: sessao.formaPagamentoReal || 'Não informado',
                total: Number(sessao.total) || 0
            });
        });
    });
    return pagamentos;
}

function renderizarCaixa() {
    const campoData = document.getElementById('cashDate');
    const container = document.getElementById('cashSummary');
    const botaoFechar = document.getElementById('closeCashButton');
    const botaoReabrir = document.getElementById('reopenCashButton');
    if (!campoData || !container || !botaoFechar || !botaoReabrir) return;

    const data = campoData.value || dataAtualRecife();
    const fechamento = ultimosCaixas?.[data];
    const caixaFechado = Boolean(fechamento?.fechadoEm && fechamento.emEdicao !== true);
    const caixaEmEdicao = fechamento?.emEdicao === true;
    const pagamentos = obterPagamentosDoDia(data);
    const totais = { Dinheiro: 0, Pix: 0, Cartão: 0 };
    pagamentos.forEach(pagamento => {
        if (Object.hasOwn(totais, pagamento.metodo)) totais[pagamento.metodo] += pagamento.total;
    });
    const formasExibidas = caixaFechado ? fechamento.formas || totais : totais;
    const total = caixaFechado && Number.isFinite(Number(fechamento.total))
        ? Number(fechamento.total)
        : Object.values(formasExibidas).reduce((soma, valor) => soma + Number(valor || 0), 0);
    const quantidadeExibida = caixaFechado && Number.isFinite(Number(fechamento.quantidadePagamentos))
        ? Number(fechamento.quantidadePagamentos)
        : pagamentos.length;

    const statusCaixa = caixaFechado
        ? `<p class="col-12 mb-0 text-success">Caixa fechado em ${escaparHtml(new Date(fechamento.fechadoEm).toLocaleString('pt-BR'))}.</p>`
        : caixaEmEdicao
            ? `<p class="col-12 mb-0 text-warning-emphasis">Caixa reaberto para edição em ${escaparHtml(new Date(fechamento.reabertoEm).toLocaleString('pt-BR'))}. O fechamento anterior está preservado no histórico.</p>`
            : '';
    const fechamentosAnteriores = Array.isArray(fechamento?.historicoFechamentos)
        ? fechamento.historicoFechamentos
        : [];
    const historicoHtml = fechamentosAnteriores.length
        ? `<details class="cash-revision-history">
                <summary>Fechamentos anteriores (${fechamentosAnteriores.length})</summary>
                <ul class="mb-0 mt-2">
                    ${fechamentosAnteriores.map(revisao =>
                        `<li>${escaparHtml(new Date(revisao.fechadoEm).toLocaleString('pt-BR'))} — R$ ${formatarMoeda(revisao.total)} (${Number(revisao.quantidadePagamentos) || 0} pagamentos)</li>`
                    ).join('')}
                </ul>
            </details>`
        : '';
    container.innerHTML = `
        <div class="cash-summary-card"><span>Dinheiro confirmado</span><strong>R$ ${formatarMoeda(formasExibidas.Dinheiro)}</strong></div>
        <div class="cash-summary-card"><span>Pix confirmado</span><strong>R$ ${formatarMoeda(formasExibidas.Pix)}</strong></div>
        <div class="cash-summary-card"><span>Cartão confirmado</span><strong>R$ ${formatarMoeda(formasExibidas['Cartão'])}</strong></div>
        <div class="cash-summary-card cash-summary-total"><span>Total recebido (${quantidadeExibida} pagamentos)</span><strong>R$ ${formatarMoeda(total)}</strong></div>
        ${statusCaixa}
        ${historicoHtml}
    `;
    const dataAtual = data === dataAtualRecife();
    botaoFechar.hidden = caixaFechado || !dataAtual;
    botaoFechar.disabled = false;
    botaoFechar.textContent = caixaEmEdicao ? 'Salvar fechamento atualizado' : 'Fechar caixa do dia';
    botaoReabrir.hidden = !caixaFechado;
    botaoReabrir.disabled = !dataAtual;
    botaoReabrir.title = dataAtual ? '' : 'A reabertura está disponível somente para o caixa de hoje.';
}

function mostrarFeedbackCaixa(mensagem, erro = false) {
    const feedback = document.getElementById('cashFeedback');
    if (!feedback) return;
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

async function registrarPagamentoPedido(form) {
    const pedidoKey = form.dataset.pedidoId;
    const pedido = ultimosDadosRecebidos?.[pedidoKey];
    const metodo = form.elements.metodo.value;
    if (!pedido || pedido.entrega === 'Consumir no local' ||
        !['Dinheiro', 'Pix', 'Cartão'].includes(metodo)) {
        mostrarFeedbackCaixa('Pedido ou forma de pagamento inválida.', true);
        return;
    }
    if (pedido.pagamentoConfirmado === true) {
        mostrarFeedbackCaixa('Este pedido já teve o pagamento confirmado.', true);
        return;
    }
    if (diaCaixaFechado()) {
        mostrarFeedbackCaixa('O caixa de hoje já foi fechado. Não é possível lançar novos pagamentos.', true);
        return;
    }

    try {
        await update(ref(db, `pedidos/${pedidoKey}`), {
            pagamentoConfirmado: true,
            formaPagamentoReal: metodo,
            pagamentoConfirmadoEm: Date.now(),
            pagamentoConfirmadoPor: auth.currentUser.uid
        });
        mostrarFeedbackCaixa(`Pagamento do pedido ${pedido.id || pedidoKey} registrado como ${metodo}.`);
    } catch (error) {
        console.error('Erro ao registrar pagamento do pedido:', error);
        mostrarFeedbackCaixa('Não foi possível registrar o pagamento. Verifique a conexão e tente novamente.', true);
    }
}

async function registrarPagamentoComanda(form) {
    const mesaKey = form.dataset.mesaKey;
    const sessaoId = form.dataset.sessaoId;
    const metodo = form.elements.metodo.value;
    const sessao = ultimasComandas?.[mesaKey]?.sessoes?.[sessaoId];
    if (!sessao || sessao.status !== 'fechada' || sessao.pagamentoConfirmado === true ||
        !['Dinheiro', 'Pix', 'Cartão'].includes(metodo)) {
        definirRetornoComanda('Comanda ou forma de pagamento inválida.', true);
        return;
    }
    if (diaCaixaFechado()) {
        definirRetornoComanda('O caixa de hoje já foi fechado. Não é possível lançar novos pagamentos.', true);
        return;
    }

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}/sessoes/${sessaoId}`), sessaoAtual => {
            if (!sessaoAtual || sessaoAtual.status !== 'fechada' || sessaoAtual.pagamentoConfirmado === true) return;
            sessaoAtual.pagamentoConfirmado = true;
            sessaoAtual.formaPagamentoReal = metodo;
            sessaoAtual.pagamentoConfirmadoEm = Date.now();
            sessaoAtual.pagamentoConfirmadoPor = auth.currentUser.uid;
            return sessaoAtual;
        });
        if (!resultado.committed) {
            definirRetornoComanda('O pagamento da comanda já foi registrado em outro dispositivo.', true);
            return;
        }
        definirRetornoComanda(`Pagamento da mesa ${sessao.mesa} registrado como ${metodo}.`);
    } catch (error) {
        console.error('Erro ao registrar pagamento da comanda:', error);
        definirRetornoComanda('Não foi possível registrar o pagamento. Verifique a conexão e tente novamente.', true);
    }
}

async function corrigirPagamentoPedido(form) {
    const pedidoKey = form.dataset.pedidoId;
    const pedido = ultimosDadosRecebidos?.[pedidoKey];
    const metodo = form.elements.metodo.value;
    const dataPagamento = dataAtualRecife(Number(pedido?.pagamentoConfirmadoEm));
    if (!pedido || pedido.pagamentoConfirmado !== true ||
        !['Dinheiro', 'Pix', 'Cartão'].includes(metodo) ||
        !caixaEmEdicao(dataPagamento)) {
        mostrarFeedbackCaixa('Reabra o caixa do dia do pagamento antes de corrigir a forma recebida.', true);
        return;
    }
    if (pedido.formaPagamentoReal === metodo) {
        mostrarFeedbackCaixa('A forma de pagamento já está correta.');
        return;
    }

    try {
        const resultado = await runTransaction(ref(db, `pedidos/${pedidoKey}`), pedidoAtual => {
            if (!pedidoAtual || pedidoAtual.pagamentoConfirmado !== true ||
                dataAtualRecife(Number(pedidoAtual.pagamentoConfirmadoEm)) !== dataPagamento) return;
            const historico = Array.isArray(pedidoAtual.historicoCorrecaoPagamento)
                ? pedidoAtual.historicoCorrecaoPagamento
                : [];
            historico.push({
                formaAnterior: pedidoAtual.formaPagamentoReal || 'Não informada',
                formaNova: metodo,
                corrigidoEm: Date.now(),
                corrigidoPor: auth.currentUser.uid
            });
            return {
                ...pedidoAtual,
                formaPagamentoReal: metodo,
                historicoCorrecaoPagamento: historico
            };
        });
        if (!resultado.committed) {
            mostrarFeedbackCaixa('O pagamento mudou em outro dispositivo. Atualize os dados e tente novamente.', true);
            return;
        }
        mostrarFeedbackCaixa(`Forma de pagamento do pedido ${pedido.id || pedidoKey} corrigida para ${metodo}.`);
    } catch (error) {
        console.error('Erro ao corrigir forma de pagamento do pedido:', error);
        mostrarFeedbackCaixa('Não foi possível corrigir o pagamento. Verifique a conexão e tente novamente.', true);
    }
}

async function corrigirPagamentoComanda(form) {
    const mesaKey = form.dataset.mesaKey;
    const sessaoId = form.dataset.sessaoId;
    const sessao = ultimasComandas?.[mesaKey]?.sessoes?.[sessaoId];
    const metodo = form.elements.metodo.value;
    const dataPagamento = dataAtualRecife(Number(sessao?.pagamentoConfirmadoEm));
    if (!sessao || sessao.pagamentoConfirmado !== true ||
        !['Dinheiro', 'Pix', 'Cartão'].includes(metodo) ||
        !caixaEmEdicao(dataPagamento)) {
        mostrarFeedbackHistorico('Reabra o caixa do dia do pagamento antes de corrigir a forma recebida.', true);
        return;
    }
    if (sessao.formaPagamentoReal === metodo) {
        mostrarFeedbackHistorico('A forma de pagamento já está correta.');
        return;
    }

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}/sessoes/${sessaoId}`), sessaoAtual => {
            if (!sessaoAtual || sessaoAtual.pagamentoConfirmado !== true ||
                dataAtualRecife(Number(sessaoAtual.pagamentoConfirmadoEm)) !== dataPagamento) return;
            const historico = Array.isArray(sessaoAtual.historicoCorrecaoPagamento)
                ? sessaoAtual.historicoCorrecaoPagamento
                : [];
            historico.push({
                formaAnterior: sessaoAtual.formaPagamentoReal || 'Não informada',
                formaNova: metodo,
                corrigidoEm: Date.now(),
                corrigidoPor: auth.currentUser.uid
            });
            return {
                ...sessaoAtual,
                formaPagamentoReal: metodo,
                historicoCorrecaoPagamento: historico
            };
        });
        if (!resultado.committed) {
            mostrarFeedbackHistorico('O pagamento mudou em outro dispositivo. Atualize os dados e tente novamente.', true);
            return;
        }
        mostrarFeedbackHistorico(`Forma de pagamento da mesa ${sessao.mesa} corrigida para ${metodo}.`);
    } catch (error) {
        console.error('Erro ao corrigir forma de pagamento da comanda:', error);
        mostrarFeedbackHistorico('Não foi possível corrigir o pagamento. Verifique a conexão e tente novamente.', true);
    }
}

function mostrarFeedbackHistorico(mensagem, erro = false) {
    const feedback = document.getElementById('commandHistoryFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

async function fecharCaixaDoDia() {
    const data = document.getElementById('cashDate').value;
    if (!data || data !== dataAtualRecife()) {
        mostrarFeedbackCaixa('O fechamento só pode ser realizado para a data de hoje.', true);
        return;
    }
    const caixaExistente = ultimosCaixas?.[data];
    if (caixaExistente?.fechadoEm && caixaExistente.emEdicao !== true) {
        mostrarFeedbackCaixa('Reabra o caixa antes de salvar um novo fechamento.', true);
        return;
    }

    const pagamentos = obterPagamentosDoDia(data);
    const formas = { Dinheiro: 0, Pix: 0, Cartão: 0 };
    pagamentos.forEach(pagamento => {
        if (Object.hasOwn(formas, pagamento.metodo)) formas[pagamento.metodo] += pagamento.total;
    });
    const total = Object.values(formas).reduce((soma, valor) => soma + valor, 0);
    const editando = caixaExistente?.emEdicao === true;
    const confirmacao = editando
        ? `Salvar novamente o caixa de ${data}? O fechamento será atualizado com ${pagamentos.length} pagamentos, totalizando R$ ${formatarMoeda(total)}. O fechamento anterior continuará no histórico.`
        : `Fechar o caixa de ${data}? Pagamentos confirmados: ${pagamentos.length}. Total: R$ ${formatarMoeda(total)}.`;
    if (!window.confirm(confirmacao)) return;

    try {
        const resultado = await runTransaction(ref(db, `caixas/${data}`), caixaAtual => {
            if (caixaAtual?.fechadoEm && caixaAtual.emEdicao !== true) return;
            return {
                ...caixaAtual,
                data,
                fechadoEm: Date.now(),
                fechadoPor: auth.currentUser.uid,
                pagamentos,
                formas,
                total,
                quantidadePagamentos: pagamentos.length,
                emEdicao: false,
                atualizadoEm: Date.now(),
                atualizadoPor: auth.currentUser.uid
            };
        });
        if (!resultado.committed) {
            mostrarFeedbackCaixa('O caixa mudou em outro dispositivo. Atualize os dados e tente novamente.', true);
            return;
        }
        mostrarFeedbackCaixa(editando
            ? `Fechamento do caixa de ${data} atualizado. O histórico anterior foi preservado. Total: R$ ${formatarMoeda(total)}.`
            : `Caixa de ${data} fechado. Total recebido: R$ ${formatarMoeda(total)}.`);
    } catch (error) {
        console.error('Erro ao fechar caixa:', error);
        mostrarFeedbackCaixa('Não foi possível fechar o caixa. Verifique a conexão e tente novamente.', true);
    }
}

async function reabrirCaixaDoDia() {
    const data = document.getElementById('cashDate').value;
    if (!data || data !== dataAtualRecife()) {
        mostrarFeedbackCaixa('Por segurança, só é possível reabrir o caixa da data de hoje.', true);
        return;
    }

    const caixaAtual = ultimosCaixas?.[data];
    if (!caixaAtual?.fechadoEm || caixaAtual.emEdicao === true) {
        mostrarFeedbackCaixa('Este caixa não está fechado ou já está em edição.', true);
        return;
    }
    if (!window.confirm(`Reabrir o caixa de ${data} para lançar pagamentos pendentes? O fechamento atual ficará preservado no histórico e será necessário fechar novamente.`)) return;

    try {
        const resultado = await runTransaction(ref(db, `caixas/${data}`), fechamento => {
            if (!fechamento?.fechadoEm || fechamento.emEdicao === true) return;
            const historico = Array.isArray(fechamento.historicoFechamentos)
                ? fechamento.historicoFechamentos
                : [];
            historico.push({
                fechadoEm: fechamento.fechadoEm,
                fechadoPor: fechamento.fechadoPor,
                pagamentos: fechamento.pagamentos || [],
                formas: fechamento.formas || { Dinheiro: 0, Pix: 0, Cartão: 0 },
                total: Number(fechamento.total) || 0,
                quantidadePagamentos: Number(fechamento.quantidadePagamentos) || 0,
                reabertoEm: Date.now(),
                reabertoPor: auth.currentUser.uid
            });
            return {
                ...fechamento,
                historicoFechamentos: historico,
                emEdicao: true,
                reabertoEm: Date.now(),
                reabertoPor: auth.currentUser.uid
            };
        });

        if (!resultado.committed) {
            mostrarFeedbackCaixa('O caixa mudou em outro dispositivo. Atualize os dados e tente novamente.', true);
            return;
        }
        mostrarFeedbackCaixa('Caixa reaberto. Lance os pagamentos pendentes e salve o fechamento novamente.');
    } catch (error) {
        console.error('Erro ao reabrir caixa:', error);
        mostrarFeedbackCaixa('Não foi possível reabrir o caixa. Verifique a conexão e tente novamente.', true);
    }
}

function renderizarPedidos() {
    const container = document.getElementById(filtroAtual === 'historico' ? 'lista-pedidos-historico' : 'lista-pedidos');
    if (!container) return;

    if (!ultimosDadosRecebidos || typeof ultimosDadosRecebidos !== 'object') {
        container.innerHTML = `<div class="col-12 text-center text-muted py-5"><h4>Nenhum pedido no momento.</h4></div>`;
        return;
    }

    container.innerHTML = "";
    let contadorPedidosExibidos = 0;
    const opcoesCatalogo = catalogoCardapio.map(produto =>
        `<option value="${escaparHtml(produto.chave)}">${escaparHtml(produto.nome)} — R$ ${formatarMoeda(produto.preco)}</option>`
    ).join('');

    Object.entries(ultimosDadosRecebidos).forEach(([key, pedido]) => {
        if (!pedido || typeof pedido !== 'object') return;

        const status = pedido.status || "Recebido";
        const isConcluido = pedidoConcluido(status);

        if (filtroAtual === 'ativos' && isConcluido) return;
        if (filtroAtual === 'historico' && !isConcluido) return;

        const dataPedido = obterDataPedido(isConcluido ? (pedido.concluidoEm || pedido.timestamp) : pedido.timestamp);
        if (filtroAtual === 'historico' && (dataInicial || dataFinal)) {
            if (!dataPedido ||
                (dataInicial && dataPedido.filtro < dataInicial) ||
                (dataFinal && dataPedido.filtro > dataFinal)) return;
        }

        contadorPedidosExibidos++;

        let itensHtml = "";
        if (Array.isArray(pedido.itens)) {
            itensHtml = pedido.itens.map(item =>
                `<li>${escaparHtml(item.nome)} (x${escaparHtml(item.quantidade)})</li>`
            ).join('');
        }

        let badgeClass = "bg-warning text-dark";
        if (status === "Em preparação") badgeClass = "bg-info text-dark";
        else if (status === "Pronto / Retirada") badgeClass = "bg-primary";
        else if (status === "Saiu para entrega" || status === "Pronto / Consumir no local") badgeClass = "bg-success";
        else if (status === "Cancelado") badgeClass = "bg-danger";

        const pedidoDeMesa = pedido.entrega === 'Consumir no local' && String(pedido.mesa || '').trim();
        const jaIncluidoNaComanda = pedidoDeMesa && pedidoJaIncluido(key, pedido);
        const pedidoEncerrado = pedidoDeMesa && isConcluido && !jaIncluidoNaComanda;
        const acoesPorEntrega = {
            Delivery: [
                { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Em Preparação' },
                { status: 'Saiu para entrega', classe: 'btn-success', texto: '🛵 Saiu para Entrega' }
            ],
            Retirada: [
                { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Em Preparação' },
                { status: 'Pronto / Retirada', classe: 'btn-primary', texto: '📦 Pedido Pronto' }
            ],
            'Consumir no local': [
                { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Em Preparação' },
                { status: 'Pronto / Consumir no local', classe: 'btn-warning', texto: '🍽️ Pronto / Consumir no local' }
            ]
        };
        const acoesStatus = Object.hasOwn(acoesPorEntrega, pedido.entrega)
            ? acoesPorEntrega[pedido.entrega]
            : [
                { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Em Preparação' }
            ];
        const botoesStatusHtml = acoesStatus.map(acao => `
            <button class="btn btn-sm ${acao.classe} w-100 fw-bold" type="button" data-action="status" data-pedido-id="${escaparHtml(key)}" data-status="${escaparHtml(acao.status)}">${acao.texto}</button>
        `).join('');
        const caixaDeHojeFechado = diaCaixaFechado();
        const caixaDoPagamentoEmEdicao = caixaEmEdicao(dataAtualRecife(Number(pedido.pagamentoConfirmadoEm)));
        const pagamentoPedidoHtml = pedidoDeMesa
            ? '<p class="small text-muted mb-0">O pagamento deste pedido será registrado na comanda da mesa.</p>'
            : pedido.pagamentoConfirmado === true
                ? `<p class="small text-success fw-bold mb-0">✓ Pago em ${escaparHtml(pedido.formaPagamentoReal || 'forma não informada')}</p>
                    ${caixaDoPagamentoEmEdicao ? `<form class="order-payment-form" data-action="corrigir-pagamento-pedido" data-pedido-id="${escaparHtml(key)}">
                        <label class="visually-hidden" for="corrigir-pagamento-${escaparHtml(key)}">Corrigir forma de pagamento</label>
                        <select class="form-select form-select-sm" id="corrigir-pagamento-${escaparHtml(key)}" name="metodo" required>
                            <option value="Dinheiro" ${pedido.formaPagamentoReal === 'Dinheiro' ? 'selected' : ''}>Dinheiro</option>
                            <option value="Pix" ${pedido.formaPagamentoReal === 'Pix' ? 'selected' : ''}>Pix</option>
                            <option value="Cartão" ${pedido.formaPagamentoReal === 'Cartão' ? 'selected' : ''}>Cartão</option>
                        </select>
                        <button class="btn btn-sm btn-outline-secondary" type="submit">Corrigir forma</button>
                    </form>` : ''}`
                : pedido.status === 'Cancelado'
                    ? '<p class="small text-muted mb-0">Pedido cancelado não entra no fechamento de caixa.</p>'
                    : caixaDeHojeFechado
                        ? '<p class="small text-muted mb-0">Caixa de hoje fechado; pagamento não pode ser lançado.</p>'
                        : `<form class="order-payment-form" data-action="registrar-pagamento-pedido" data-pedido-id="${escaparHtml(key)}">
                                <label class="visually-hidden" for="pagamento-${escaparHtml(key)}">Forma de pagamento recebida</label>
                                <select class="form-select form-select-sm" id="pagamento-${escaparHtml(key)}" name="metodo" required>
                                    <option value="" selected disabled>Confirmar recebimento...</option>
                                    <option value="Dinheiro">Dinheiro</option>
                                    <option value="Pix">Pix</option>
                                    <option value="Cartão">Cartão</option>
                                </select>
                                <button class="btn btn-sm btn-success" type="submit">Marcar como pago</button>
                            </form>`;
        const permiteAdicionarProdutos = filtroAtual === 'ativos' &&
            ['Delivery', 'Retirada'].includes(pedido.entrega);
        const adicionarProdutoHtml = !permiteAdicionarProdutos
            ? ''
            : pedido.pagamentoConfirmado === true
                ? '<p class="small text-muted mt-3 mb-0">Não é possível adicionar produtos a um pedido já pago.</p>'
                : catalogoCardapio.length
                    ? `<form class="command-add-form" data-action="adicionar-item-pedido" data-pedido-id="${escaparHtml(key)}">
                            <h4 class="command-add-title">Adicionar produto ao pedido</h4>
                            <label class="command-add-product-label" for="produto-pedido-${escaparHtml(key)}">Produto do cardápio</label>
                            <select class="form-select command-add-product" id="produto-pedido-${escaparHtml(key)}" name="produto" required>
                                <option value="" selected disabled>Selecione um produto...</option>${opcoesCatalogo}
                            </select>
                            <label class="command-add-quantity-label" for="quantidade-pedido-${escaparHtml(key)}">Qtd.</label>
                            <input class="form-control command-add-quantity" id="quantidade-pedido-${escaparHtml(key)}" name="quantidade" type="number" min="1" max="99" value="1" required>
                            <label class="command-add-crust-label" for="borda-pedido-${escaparHtml(key)}" hidden>Borda</label>
                            <select class="form-select command-add-crust" id="borda-pedido-${escaparHtml(key)}" name="borda" hidden>
                                <option value="0" selected>Sem borda</option>
                            </select>
                            <button class="btn btn-danger command-add-submit" type="submit">Adicionar ao pedido</button>
                        </form>`
                    : '<p class="small text-muted mt-3 mb-0">Carregando o cardápio para adicionar produtos...</p>';
        const cardHtml = `
            <div class="col-12 col-md-6 col-xl-4 mb-4">
                <div class="card shadow-sm h-100 border-0">
                    <div class="card-header bg-dark text-white d-flex justify-content-between align-items-center">
                        <h5 class="mb-0">Pedido ${escaparHtml(pedido.id || `#${key}`)}</h5>
                        <span class="badge ${badgeClass}">${escaparHtml(status)}</span>
                    </div>
                    <div class="card-body">
                        <h6 class="fw-bold text-danger">${escaparHtml(pedido.cliente || 'Cliente não informado')}</h6>
                        <p class="small text-muted mb-2"><strong>Endereço:</strong> ${escaparHtml(pedido.endereco || 'Não informado')}</p>
                        <p class="small text-muted mb-2"><strong>Pagamento:</strong> ${escaparHtml(pedido.pagamento || 'Não informado')}</p>
                        <p class="small text-muted mb-2"><strong>Data:</strong> ${dataPedido ? escaparHtml(dataPedido.exibicao) : 'Não informada'}</p>

                        <hr class="my-2">
                        <p class="small fw-bold mb-1">Itens:</p>
                        <ul class="small ps-3 text-secondary mb-3">
                            ${itensHtml}
                        </ul>
                        <p class="fw-bold text-dark mb-3">Total: R$ ${formatarMoeda(pedido.total)}</p>
                        ${adicionarProdutoHtml}
                        <div class="order-payment-control">${pagamentoPedidoHtml}</div>
                    </div>
                    <div class="card-footer bg-light border-top-0 kitchen-card-actions">
                        ${filtroAtual === 'historico' ? `
                            <button class="btn btn-sm btn-outline-dark w-100 fw-bold" type="button" data-action="imprimir" data-pedido-id="${escaparHtml(key)}">🖨️ Imprimir comanda</button>
                            <button class="btn btn-sm btn-outline-danger w-100 fw-bold" type="button" data-action="excluir" data-pedido-id="${escaparHtml(key)}">🗑️ Excluir pedido</button>
                        ` : ''}
                        ${filtroAtual === 'ativos' ? `
                            ${pedidoDeMesa && !pedido.producaoComanda ? `
                                <button class="btn btn-sm ${jaIncluidoNaComanda ? 'btn-outline-success' : 'btn-outline-danger'} w-100 fw-bold" type="button" data-action="incorporar-comanda" data-pedido-id="${escaparHtml(key)}" ${jaIncluidoNaComanda || pedidoEncerrado ? 'disabled' : ''}>
                                    ${jaIncluidoNaComanda ? '✓ Já está na comanda' : pedidoEncerrado ? 'Pedido encerrado' : '➕ Adicionar à comanda da mesa'}
                                </button>
                            ` : ''}
                            ${botoesStatusHtml}
                            <button class="btn btn-sm btn-danger w-100 fw-bold" type="button" data-action="status" data-pedido-id="${escaparHtml(key)}" data-status="Cancelado">❌ Cancelar Pedido</button>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
        container.innerHTML += cardHtml;
    });

    if (contadorPedidosExibidos === 0) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-5"><h4>Nenhum pedido encontrado nesta aba.</h4></div>`;
    }
}

function definirRetornoComanda(mensagem, erro = false) {
    const feedback = document.getElementById('commandActionFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

function definirRetornoPedido(mensagem, erro = false) {
    const feedback = document.getElementById('orderActionFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

function valorTotalItens(itens) {
    return itens.reduce((total, item) => total + Number(item.preco) * Number(item.quantidade), 0);
}

function atualizarOpcoesBorda(form, produto) {
    const selectBorda = form.elements.borda;
    const labelBorda = form.querySelector('.command-add-crust-label');
    selectBorda.hidden = !produto?.bordas.length;
    labelBorda.hidden = !produto?.bordas.length;
    selectBorda.replaceChildren();

    if (produto?.bordas.length) {
        produto.bordas.forEach(opcao => {
            const option = document.createElement('option');
            option.value = String(opcao.adicional);
            option.textContent = opcao.adicional
                ? `${opcao.nome} (+ R$ ${formatarMoeda(opcao.adicional)})`
                : opcao.nome;
            selectBorda.appendChild(option);
        });
        const bordaSemAdicional = produto.bordas.find(opcao => opcao.adicional === 0);
        selectBorda.value = String(bordaSemAdicional?.adicional ?? produto.bordas[0].adicional);
        return;
    }

    const option = document.createElement('option');
    option.value = '0';
    option.textContent = 'Sem borda';
    selectBorda.appendChild(option);
}

async function adicionarProdutoAoPedido(form) {
    const pedidoKey = form.dataset.pedidoId;
    const pedido = ultimosDadosRecebidos?.[pedidoKey];
    const produto = catalogoCardapio.find(item => item.chave === form.elements.produto.value);
    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);

    if (!pedido || pedidoConcluido(pedido.status || 'Recebido') || pedido.pagamentoConfirmado === true ||
        !['Delivery', 'Retirada'].includes(pedido.entrega) ||
        !produto || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 ||
        !Number.isFinite(adicionalBorda) || adicionalBorda < 0 ||
        (!produto.bordas.some(opcao => opcao.adicional === adicionalBorda) && adicionalBorda !== 0)) {
        definirRetornoPedido('Não foi possível adicionar o produto. Confira o pedido, o produto e a quantidade.', true);
        return;
    }

    const bordaEscolhida = produto.bordas.find(opcao => opcao.adicional === adicionalBorda);
    const nomeItem = adicionalBorda && bordaEscolhida
        ? `${produto.nome} — borda ${bordaEscolhida.nome}`
        : produto.nome;
    const itemAdicional = {
        nome: nomeItem,
        preco: produto.preco + adicionalBorda,
        quantidade
    };

    try {
        const resultado = await runTransaction(ref(db, `pedidos/${pedidoKey}`), pedidoAtual => {
            if (!pedidoAtual || pedidoConcluido(pedidoAtual.status || 'Recebido') ||
                pedidoAtual.pagamentoConfirmado === true ||
                !['Delivery', 'Retirada'].includes(pedidoAtual.entrega)) return;

            const itensAtualizados = [
                ...(Array.isArray(pedidoAtual.itens) ? pedidoAtual.itens : []),
                itemAdicional
            ];
            return {
                ...pedidoAtual,
                itens: itensAtualizados,
                total: valorTotalItens(itensAtualizados)
            };
        });

        if (!resultado.committed) {
            definirRetornoPedido('O pedido foi concluído ou pago em outro dispositivo. Atualize os dados e tente novamente.', true);
            return;
        }
        definirRetornoPedido(`${nomeItem} adicionado ao pedido ${pedido.id || pedidoKey}.`);
    } catch (error) {
        console.error('Erro ao adicionar produto ao pedido:', error);
        definirRetornoPedido('Não foi possível adicionar o produto. Verifique a conexão e tente novamente.', true);
    }
}

function normalizarMesaAtual(valorAtual, mesa, novaSessaoId) {
    const dadosMesa = valorAtual && typeof valorAtual === 'object' && !Array.isArray(valorAtual)
        ? valorAtual
        : {};
    const sessoes = dadosMesa.sessoes && typeof dadosMesa.sessoes === 'object' && !Array.isArray(dadosMesa.sessoes)
        ? dadosMesa.sessoes
        : {};
    let ativaId = dadosMesa.ativaId;
    let sessao = ativaId ? sessoes[ativaId] : null;

    if (!sessao || sessao.status !== 'aberta') {
        ativaId = novaSessaoId;
        sessao = {
            id: ativaId,
            mesa,
            status: 'aberta',
            criadaEm: Date.now(),
            atualizadaEm: Date.now(),
            itens: [],
            pedidos: {},
            total: 0
        };
        sessoes[ativaId] = sessao;
    }

    return { dadosMesa: { ...dadosMesa, ativaId, sessoes }, sessao };
}

async function incorporarPedidoNaComanda(pedidoKey) {
    const pedido = ultimosDadosRecebidos?.[pedidoKey];
    if (!pedido || pedido.entrega !== 'Consumir no local') {
        definirRetornoComanda('Esse pedido não é um pedido de mesa.', true);
        return;
    }

    const mesa = String(pedido.mesa || '').trim();
    const itensOriginais = Array.isArray(pedido.itens) ? pedido.itens : [];
    if (!mesa || itensOriginais.length === 0) {
        definirRetornoComanda('O pedido não contém mesa ou itens para incluir.', true);
        return;
    }
    if (pedidoJaIncluido(pedidoKey, pedido)) {
        definirRetornoComanda(`O pedido ${pedido.id || pedidoKey} já foi incluído em uma comanda.`);
        return;
    }

    const mesaRef = ref(db, `comandas/${chaveMesa(mesa)}`);
    const novaSessaoId = push(ref(db, 'comandas')).key;
    if (!novaSessaoId) {
        definirRetornoComanda('Não foi possível gerar uma comanda para essa mesa.', true);
        return;
    }

    try {
        const resultado = await runTransaction(mesaRef, valorAtual => {
            const { dadosMesa, sessao } = normalizarMesaAtual(valorAtual, mesa, novaSessaoId);
            if (sessao.pedidos?.[pedidoKey]) return;

            const itensAtuais = Array.isArray(sessao.itens) ? sessao.itens : [];
            const novosItens = itensOriginais.map((item, index) => ({
                id: `${pedidoKey}-${index}`,
                nome: String(item.nome || 'Item'),
                preco: Number(item.preco) || 0,
                quantidade: Math.max(1, Number(item.quantidade) || 1),
                pedidoId: pedido.id || pedidoKey
            }));
            sessao.itens = [...itensAtuais, ...novosItens];
            sessao.pedidos = { ...(sessao.pedidos || {}), [pedidoKey]: true };
            sessao.total = valorTotalItens(sessao.itens);
            sessao.atualizadaEm = Date.now();
            return dadosMesa;
        });

        if (!resultado.committed) {
            definirRetornoComanda(`O pedido ${pedido.id || pedidoKey} já foi incluído em uma comanda.`);
            return;
        }
        definirRetornoComanda(`Pedido ${pedido.id || pedidoKey} adicionado à comanda da mesa ${mesa}.`);
    } catch (error) {
        console.error('Erro ao incluir pedido na comanda:', error);
        definirRetornoComanda('Não foi possível incluir o pedido. Verifique a conexão e tente novamente.', true);
    }
}

async function lancarPedidoInicialMesa(form) {
    const mesa = String(form.elements.mesa.value || '').trim();
    const produto = catalogoCardapio.find(item => item.chave === form.elements.produto.value);
    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);

    if (!auth.currentUser || !mesa || mesa.length > 12 || !produto ||
        !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 ||
        !Number.isFinite(adicionalBorda) || adicionalBorda < 0 ||
        (!produto.bordas.some(opcao => opcao.adicional === adicionalBorda) && adicionalBorda !== 0)) {
        definirRetornoComanda('Informe uma mesa, um produto e uma quantidade válidos.', true);
        return;
    }

    const bordaEscolhida = produto.bordas.find(opcao => opcao.adicional === adicionalBorda);
    const nomeItem = adicionalBorda && bordaEscolhida
        ? `${produto.nome} — borda ${bordaEscolhida.nome}`
        : produto.nome;
    const precoItem = produto.preco + adicionalBorda;
    if (!Number.isFinite(precoItem) || precoItem <= 0 || precoItem * quantidade > 1000000) {
        definirRetornoComanda('O preço ou o total do item está fora do limite permitido.', true);
        return;
    }

    const mesaKey = chaveMesa(mesa);
    const novaSessaoId = push(ref(db, 'comandas')).key;
    const novoItemId = push(ref(db, `comandas/${mesaKey}`)).key;
    const pedidoProducaoKey = produto.ehPizza ? push(pedidosRef).key : null;
    if (!novaSessaoId || !novoItemId || (produto.ehPizza && !pedidoProducaoKey)) {
        definirRetornoComanda('Não foi possível gerar os identificadores do pedido. Tente novamente.', true);
        return;
    }

    const botao = form.querySelector('button[type="submit"]');
    if (botao) botao.disabled = true;

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}`), valorAtual => {
            const { dadosMesa, sessao } = normalizarMesaAtual(valorAtual, mesa, novaSessaoId);
            const itensAtuais = Array.isArray(sessao.itens) ? sessao.itens : [];
            sessao.itens = [...itensAtuais, {
                id: novoItemId,
                nome: nomeItem,
                preco: precoItem,
                quantidade,
                ...(pedidoProducaoKey ? { pedidoProducaoKey } : {})
            }];
            if (pedidoProducaoKey) {
                sessao.pedidos = { ...(sessao.pedidos || {}), [pedidoProducaoKey]: true };
            }
            sessao.total = valorTotalItens(sessao.itens);
            sessao.atualizadaEm = Date.now();
            return dadosMesa;
        });

        if (!resultado.committed) {
            definirRetornoComanda('Não foi possível abrir ou atualizar a comanda. Tente novamente.', true);
            return;
        }

        const mesaAtual = resultado.snapshot.val();
        const sessao = mesaAtual?.sessoes?.[mesaAtual.ativaId];
        if (!sessao) throw new Error('A comanda foi salva, mas não foi possível confirmar a sessão ativa.');

        if (pedidoProducaoKey) {
            try {
                const idPedidoProducao = `Mesa ${mesa} — Pizza ${pedidoProducaoKey.slice(-5)}`;
                const timestamp = Date.now();
                await update(ref(db), {
                    [`pedidos/${pedidoProducaoKey}`]: {
                        id: idPedidoProducao,
                        cliente: `Mesa ${mesa}`,
                        entrega: 'Consumir no local',
                        endereco: `Mesa: ${mesa}`,
                        mesa,
                        pagamento: 'Comanda da mesa',
                        itens: [{ nome: nomeItem, preco: precoItem, quantidade }],
                        total: precoItem * quantidade,
                        status: 'Recebido',
                        timestamp,
                        comandaMesaKey: mesaKey,
                        comandaSessaoId: sessao.id,
                        producaoComanda: true
                    },
                    [`rastreamento/${pedidoProducaoKey}`]: {
                        id: idPedidoProducao.slice(0, 16),
                        status: 'Recebido',
                        timestamp
                    }
                });
            } catch (error) {
                console.error('Erro ao enviar a pizza da mesa para produção:', error);
                try {
                    const rollback = await runTransaction(ref(db, `comandas/${mesaKey}/sessoes/${sessao.id}`), sessaoAtual => {
                        if (!sessaoAtual || sessaoAtual.status !== 'aberta') return;
                        sessaoAtual.itens = (Array.isArray(sessaoAtual.itens) ? sessaoAtual.itens : [])
                            .filter(item => item.id !== novoItemId);
                        const pedidosAtuais = { ...(sessaoAtual.pedidos || {}) };
                        delete pedidosAtuais[pedidoProducaoKey];
                        sessaoAtual.pedidos = pedidosAtuais;
                        sessaoAtual.total = valorTotalItens(sessaoAtual.itens);
                        sessaoAtual.atualizadaEm = Date.now();
                        return sessaoAtual;
                    });
                    definirRetornoComanda(rollback.committed
                        ? 'O pedido não foi lançado porque a pizza não pôde ser enviada para produção.'
                        : 'A pizza não foi enviada para produção e não foi possível desfazer o lançamento da comanda. Confira com a cozinha.', true);
                } catch (rollbackError) {
                    console.error('Não foi possível desfazer o item da comanda após a falha de produção:', rollbackError);
                    definirRetornoComanda('A pizza não foi enviada para produção e o lançamento pode estar na comanda. Confira com a cozinha.', true);
                }
                return;
            }
        }

        form.elements.produto.value = '';
        form.elements.quantidade.value = '1';
        atualizarOpcoesBorda(form, null);
        definirRetornoComanda(produto.ehPizza
            ? `Pedido da mesa ${mesa} lançado na comanda e enviado para produção.`
            : `Pedido da mesa ${mesa} lançado na comanda.`);
    } catch (error) {
        console.error('Erro ao lançar pedido inicial para a mesa:', error);
        definirRetornoComanda('Não foi possível lançar o pedido da mesa. Verifique a conexão e tente novamente.', true);
    } finally {
        if (botao) botao.disabled = false;
    }
}

async function adicionarItemCardapioNaComanda(form) {
    const mesaKey = form.dataset.mesaKey;
    const sessao = obterComandaAberta(mesaKey);
    const produto = catalogoCardapio.find(item => item.chave === form.elements.produto.value);
    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);

    if (!sessao || !produto || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 ||
        !Number.isFinite(adicionalBorda) || adicionalBorda < 0 ||
        (!produto.bordas.some(opcao => opcao.adicional === adicionalBorda) && adicionalBorda !== 0)) {
        definirRetornoComanda('Selecione um produto e uma quantidade válida.', true);
        return;
    }

    const bordaEscolhida = produto.bordas.find(opcao => opcao.adicional === adicionalBorda);
    const nomeItem = adicionalBorda && bordaEscolhida
        ? `${produto.nome} — borda ${bordaEscolhida.nome}`
        : produto.nome;
    const precoItem = produto.preco + adicionalBorda;
    const novoItemId = push(ref(db, `comandas/${mesaKey}`)).key;
    const pedidoProducaoKey = produto.ehPizza ? push(pedidosRef).key : null;
    if (!novoItemId || (produto.ehPizza && !pedidoProducaoKey)) {
        definirRetornoComanda('Não foi possível gerar o identificador do item.', true);
        return;
    }

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}`), valorAtual => {
            if (!valorAtual || valorAtual.ativaId !== sessao.id) return;
            const sessaoAtual = valorAtual.sessoes?.[sessao.id];
            if (!sessaoAtual || sessaoAtual.status !== 'aberta') return;

            const itensAtuais = Array.isArray(sessaoAtual.itens) ? sessaoAtual.itens : [];
            sessaoAtual.itens = [...itensAtuais, {
                id: novoItemId,
                nome: nomeItem,
                preco: precoItem,
                quantidade,
                ...(pedidoProducaoKey ? { pedidoProducaoKey } : {})
            }];
            if (pedidoProducaoKey) {
                sessaoAtual.pedidos = { ...(sessaoAtual.pedidos || {}), [pedidoProducaoKey]: true };
            }
            sessaoAtual.total = valorTotalItens(sessaoAtual.itens);
            sessaoAtual.atualizadaEm = Date.now();
            return valorAtual;
        });

        if (!resultado.committed) {
            definirRetornoComanda('A comanda foi fechada ou atualizada. Atualize o painel e tente novamente.', true);
            return;
        }
        if (pedidoProducaoKey) {
            try {
                const idPedidoProducao = `Mesa ${sessao.mesa} — Pizza ${pedidoProducaoKey.slice(-5)}`;
                const timestampPedidoProducao = Date.now();
                await update(ref(db), {
                    [`pedidos/${pedidoProducaoKey}`]: {
                        id: idPedidoProducao,
                        cliente: `Mesa ${sessao.mesa}`,
                        entrega: 'Consumir no local',
                        endereco: `Mesa: ${sessao.mesa}`,
                        mesa: sessao.mesa,
                        pagamento: 'Comanda da mesa',
                        itens: [{ nome: nomeItem, preco: precoItem, quantidade }],
                        total: precoItem * quantidade,
                        status: 'Recebido',
                        timestamp: timestampPedidoProducao,
                        comandaMesaKey: mesaKey,
                        comandaSessaoId: sessao.id,
                        producaoComanda: true
                    },
                    [`rastreamento/${pedidoProducaoKey}`]: {
                        id: idPedidoProducao.slice(0, 16),
                        status: 'Recebido',
                        timestamp: timestampPedidoProducao
                    }
                });
            } catch (error) {
                console.error('Erro ao criar pedido de produção da pizza:', error);
                const rollback = await runTransaction(ref(db, `comandas/${mesaKey}/sessoes/${sessao.id}`), sessaoAtual => {
                    if (!sessaoAtual || sessaoAtual.status !== 'aberta') return;
                    const itensAtuais = Array.isArray(sessaoAtual.itens) ? sessaoAtual.itens : [];
                    sessaoAtual.itens = itensAtuais.filter(item => item.id !== novoItemId);
                    const pedidosAtuais = { ...(sessaoAtual.pedidos || {}) };
                    delete pedidosAtuais[pedidoProducaoKey];
                    sessaoAtual.pedidos = pedidosAtuais;
                    sessaoAtual.total = valorTotalItens(sessaoAtual.itens);
                    sessaoAtual.atualizadaEm = Date.now();
                    return sessaoAtual;
                });
                definirRetornoComanda(rollback.committed
                    ? 'A pizza não foi adicionada porque não foi possível enviá-la para produção. Tente novamente.'
                    : 'A pizza foi adicionada à comanda, mas não foi possível criar o pedido de produção. Confira a comanda e avise a cozinha.', true);
                return;
            }
        }
        form.reset();
        form.elements.borda.hidden = true;
        form.elements.borda.replaceChildren();
        const bordaPadrao = document.createElement('option');
        bordaPadrao.value = '0';
        bordaPadrao.textContent = 'Sem borda';
        form.elements.borda.appendChild(bordaPadrao);
        definirRetornoComanda(produto.ehPizza
            ? `${nomeItem} adicionado à comanda da mesa ${sessao.mesa} e enviado para produção.`
            : `${nomeItem} adicionado à comanda da mesa ${sessao.mesa}.`);
    } catch (error) {
        console.error('Erro ao adicionar item à comanda:', error);
        definirRetornoComanda('Não foi possível adicionar o item. Verifique a conexão e tente novamente.', true);
    }
}

function obterComandaAberta(mesaKey) {
    const dadosMesa = ultimasComandas?.[mesaKey];
    const sessao = dadosMesa?.ativaId ? dadosMesa.sessoes?.[dadosMesa.ativaId] : null;
    return sessao?.status === 'aberta' ? sessao : null;
}

async function fecharComanda(mesaKey) {
    const sessao = obterComandaAberta(mesaKey);
    if (!sessao) {
        definirRetornoComanda('Esta comanda já foi encerrada.', true);
        return;
    }
    if (!window.confirm(`Fechar a comanda da mesa ${sessao.mesa}? Ela ficará disponível no histórico do banco de dados.`)) return;

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}`), valorAtual => {
            if (!valorAtual || valorAtual.ativaId !== sessao.id) return;
            const sessaoAtual = valorAtual.sessoes?.[sessao.id];
            if (!sessaoAtual || sessaoAtual.status !== 'aberta') return;
            sessaoAtual.status = 'fechada';
            sessaoAtual.fechadaEm = Date.now();
            valorAtual.ativaId = null;
            return valorAtual;
        });
        if (!resultado.committed) {
            definirRetornoComanda('A comanda já foi fechada em outro dispositivo.', true);
            return;
        }
        definirRetornoComanda(`Comanda da mesa ${sessao.mesa} fechada.`);
    } catch (error) {
        console.error('Erro ao fechar comanda:', error);
        definirRetornoComanda('Não foi possível fechar a comanda. Tente novamente.', true);
    }
}

async function excluirComandaFechada(mesaKey, sessaoId) {
    const sessao = ultimasComandas?.[mesaKey]?.sessoes?.[sessaoId];
    if (!sessao || sessao.status !== 'fechada') {
        mostrarFeedbackHistorico('Apenas comandas fechadas podem ser apagadas.', true);
        return;
    }
    if (sessao.pagamentoConfirmado === true && !pagamentoComandaArquivado(mesaKey, sessao)) {
        mostrarFeedbackHistorico('Para preservar o registro financeiro, feche primeiro o caixa da data desse pagamento.', true);
        return;
    }
    const avisoPagamento = sessao.pagamentoConfirmado === true
        ? ' O lançamento permanecerá preservado no caixa já fechado.'
        : '';
    if (!window.confirm(`Apagar a comanda fechada da mesa ${sessao.mesa}, no valor de R$ ${formatarMoeda(sessao.total)}?${avisoPagamento} Esta ação não pode ser desfeita.`)) return;

    try {
        const resultado = await runTransaction(ref(db, `comandas/${mesaKey}/sessoes/${sessaoId}`), sessaoAtual => {
            if (!sessaoAtual || sessaoAtual.status !== 'fechada') return;
            if (sessaoAtual.pagamentoConfirmado === true &&
                (!pagamentoComandaArquivado(mesaKey, sessaoAtual) ||
                    sessaoAtual.pagamentoConfirmadoEm !== sessao.pagamentoConfirmadoEm)) return;
            return null;
        });
        if (!resultado.committed) {
            mostrarFeedbackHistorico('A comanda mudou em outro dispositivo e não pode ser apagada.', true);
            return;
        }
        mostrarFeedbackHistorico(`Comanda da mesa ${sessao.mesa} apagada.`);
    } catch (error) {
        console.error('Erro ao apagar comanda fechada:', error);
        mostrarFeedbackHistorico('Não foi possível apagar a comanda. Tente novamente.', true);
    }
}

function imprimirComandaMesa(mesaKey, sessaoId = null) {
    const sessao = sessaoId
        ? ultimasComandas?.[mesaKey]?.sessoes?.[sessaoId]
        : obterComandaAberta(mesaKey);
    if (!sessao) {
        definirRetornoComanda('A comanda não foi encontrada. Atualize o painel e tente novamente.', true);
        return;
    }

    const janela = window.open('', '_blank');
    if (!janela) {
        definirRetornoComanda('Permita pop-ups para imprimir a comanda.', true);
        return;
    }

    const linhas = (Array.isArray(sessao.itens) ? sessao.itens : []).map(item =>
        `<tr><td>${escaparHtml(item.nome)}</td><td>${escaparHtml(item.quantidade)}</td><td>R$ ${formatarMoeda(item.preco)}</td><td>R$ ${formatarMoeda(Number(item.preco) * Number(item.quantidade))}</td></tr>`
    ).join('');
    janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comanda da mesa ${escaparHtml(sessao.mesa)}</title>
        <style>body{font:14px Arial,sans-serif;color:#111;margin:24px}h1,h2{margin:0 0 8px}table{border-collapse:collapse;width:100%;margin-top:16px}th,td{border-bottom:1px solid #bbb;padding:8px 4px;text-align:left}.total{text-align:right;font-size:18px;font-weight:bold;margin-top:16px}@media print{body{margin:8mm}}</style>
        </head><body><h1>Dom Matos Pizzaria</h1><h2>Comanda — Mesa ${escaparHtml(sessao.mesa)}</h2>
        <p>Aberta em: ${escaparHtml(new Date(sessao.criadaEm).toLocaleString('pt-BR'))}</p>
        ${sessao.fechadaEm ? `<p>Fechada em: ${escaparHtml(new Date(sessao.fechadaEm).toLocaleString('pt-BR'))}</p>` : ''}
        ${sessao.pagamentoConfirmado ? `<p>Pagamento: ${escaparHtml(sessao.formaPagamentoReal || 'Confirmado')}</p>` : '<p>Pagamento pendente</p>'}
        <table><thead><tr><th>Item</th><th>Qtd.</th><th>Unitário</th><th>Subtotal</th></tr></thead><tbody>${linhas}</tbody></table>
        <p class="total">Total: R$ ${formatarMoeda(sessao.total)}</p><script>window.onload=()=>{window.focus();window.print();};</script></body></html>`);
    janela.document.close();
}

function pedidoConcluido(status) {
    return [
        'Saiu para entrega',
        'Pronto / Retirada',
        'Pronto / Consumir no local',
        'Cancelado'
    ].includes(status);
}

window.mudarStatus = function(idPedido, novoStatus) {
    const atualizacoes = {
        [`pedidos/${idPedido}/status`]: novoStatus,
        [`pedidos/${idPedido}/concluidoEm`]: pedidoConcluido(novoStatus) ? Date.now() : null,
        [`rastreamento/${idPedido}/status`]: novoStatus
    };
    update(ref(db), atualizacoes)
        .catch((error) => {
            console.error("Erro ao atualizar status: ", error);
            alert("Erro ao atualizar status do pedido.");
        });
};

async function excluirPedido(idPedido) {
    const pedido = ultimosDadosRecebidos?.[idPedido];
    if (!pedido) {
        alert('Este pedido não foi encontrado. Atualize a tela e tente novamente.');
        return;
    }
    if (pedido.pagamentoConfirmado === true && !pagamentoPedidoArquivado(idPedido, pedido)) {
        alert('Para preservar o registro financeiro, feche primeiro o caixa da data desse pagamento.');
        return;
    }

    const identificador = pedido.id || `#${idPedido}`;
    if (!window.confirm(`Excluir o pedido ${identificador}? Esta ação não pode ser desfeita.`)) return;

    try {
        await update(ref(db), {
            [`pedidos/${idPedido}`]: null,
            [`rastreamento/${idPedido}`]: null
        });
    } catch (error) {
        console.error('Erro ao excluir pedido:', error);
        alert('Erro ao excluir o pedido. Tente novamente.');
    }
}

function imprimirComanda(idPedido) {
    const pedido = ultimosDadosRecebidos?.[idPedido];
    if (!pedido) {
        alert('Este pedido não foi encontrado. Atualize a tela e tente novamente.');
        return;
    }

    const janelaImpressao = window.open('', '_blank');
    if (!janelaImpressao) {
        alert('Não foi possível abrir a comanda. Permita pop-ups para imprimir.');
        return;
    }

    const dataPedido = obterDataPedido(pedido.timestamp);
    const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    const itensHtml = itens.map(item => `
        <tr>
            <td>${escaparHtml(item.nome)}</td>
            <td class="quantidade">${escaparHtml(item.quantidade)}</td>
            <td class="valor">R$ ${formatarMoeda(item.preco)}</td>
        </tr>
    `).join('');
    const identificador = escaparHtml(pedido.id || `#${idPedido}`);

    janelaImpressao.document.write(`<!doctype html>
        <html lang="pt-BR">
        <head>
            <meta charset="utf-8">
            <title>Comanda ${identificador}</title>
            <style>
                body { font: 14px Arial, sans-serif; color: #111; margin: 24px; }
                h1, h2 { margin: 0 0 8px; }
                h1 { font-size: 22px; }
                h2 { font-size: 16px; }
                p { margin: 6px 0; }
                table { border-collapse: collapse; width: 100%; margin-top: 16px; }
                th, td { border-bottom: 1px solid #bbb; padding: 8px 4px; text-align: left; }
                .quantidade, .valor { text-align: right; white-space: nowrap; }
                .total { font-size: 18px; font-weight: bold; text-align: right; margin-top: 16px; }
                @media print { body { margin: 8mm; } }
            </style>
        </head>
        <body>
            <h1>Dom Matos Pizzaria</h1>
            <h2>Comanda ${identificador}</h2>
            <p><strong>Cliente:</strong> ${escaparHtml(pedido.cliente || 'Não informado')}</p>
            <p><strong>Data:</strong> ${dataPedido ? escaparHtml(dataPedido.exibicao) : 'Não informada'}</p>
            <p><strong>Tipo:</strong> ${escaparHtml(pedido.entrega || 'Não informado')}</p>
            <p><strong>Endereço/Mesa:</strong> ${escaparHtml(pedido.endereco || 'Não informado')}</p>
            <p><strong>Pagamento:</strong> ${escaparHtml(pedido.pagamento || 'Não informado')}</p>
            <table>
                <thead><tr><th>Item</th><th class="quantidade">Qtd.</th><th class="valor">Unitário</th></tr></thead>
                <tbody>${itensHtml}</tbody>
            </table>
            <p class="total">Total: R$ ${formatarMoeda(pedido.total)}</p>
            <script>window.onload = () => { window.focus(); window.print(); };</script>
        </body>
        </html>`);
    janelaImpressao.document.close();
}

function selecionarAbaPainel(aba) {
    sincronizarDataPadraoHistorico();
    const abaAtiva = ['ativos', 'comandas', 'historico', 'caixa'].includes(aba) ? aba : 'ativos';
    const feedbackCaixa = document.getElementById('cashFeedback');
    if (feedbackCaixa) feedbackCaixa.hidden = true;
    document.querySelectorAll('[data-kitchen-panel]').forEach(painel => {
        painel.hidden = painel.dataset.kitchenPanel !== abaAtiva;
    });
    document.querySelectorAll('[data-kitchen-tab]').forEach(botao => {
        const selecionado = botao.dataset.kitchenTab === abaAtiva;
        botao.classList.toggle('active', selecionado);
        botao.setAttribute('aria-pressed', String(selecionado));
    });
    filtroAtual = abaAtiva === 'historico' ? 'historico' : 'ativos';
    renderizarPedidos();
    renderizarHistoricoComandas();
}

window.mudarFiltro = selecionarAbaPainel;
