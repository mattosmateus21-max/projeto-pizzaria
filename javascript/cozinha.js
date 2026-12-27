// Importações e Inicialização do Firebase
import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js";
import { ref, get, onValue, update, push, runTransaction } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import './tema.js';

const auth = getAuth(app);
const pedidosRef = ref(db, 'pedidos');
const comandasRef = ref(db, 'comandas');
const caixasRef = ref(db, 'caixas');
const kitchenInstanceId = push(pedidosRef).key || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const DEFAULT_PRODUCT_EXTRAS = [
    { nome: 'Bacon', preco: 4 },
    { nome: 'Catupiry', preco: 3 },
    { nome: 'Cheddar', preco: 3 },
    { nome: 'Milho', preco: 2 },
    { nome: 'Azeitona', preco: 2.5 }
];

// Configuração da impressora Elgin i8 (80mm / 48 colunas) e impressão automática
const LARGURA_COMANDA = 48;
const LARGURA_COMANDA_NAVEGADOR = 40;
const IMPRESSAO_AUTOMATICA_ATIVA = true; // Mude para false se quiser pausar
let idsPedidosJaImpressosAuto = new Set();
let filaImpressaoAuto = [];
let imprimindoAutomatico = false;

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
let idsPedidosNovos = new Set();
let pedidosComStatusEmAtualizacao = new Map();
let idsAlertasProntosVistos = new Set();
let alertasProntosInicializados = false;
let contextoAudioAlertas = null;
let impressoraBluetooth = null;
let caracteristicaBluetooth = null;
let impressaoBluetoothEmAndamento = false;
let pedidoSelecionadoParaImpressao = null;

const loginForm = document.getElementById('kitchenLoginForm');
const loginMessage = document.getElementById('kitchenLoginMessage');
const loginButton = document.getElementById('kitchenLoginButton');
const loginPanel = document.getElementById('kitchenLogin');
const kitchenPanel = document.getElementById('kitchenPanel');
const orderAlertsStatus = document.getElementById('orderAlertsStatus');
const kitchenToastRegion = document.getElementById('kitchenToastRegion');
const kitchenConfirmDialog = document.getElementById('kitchenConfirmDialog');
const kitchenConfirmTitle = document.getElementById('kitchenConfirmTitle');
const kitchenConfirmMessage = document.getElementById('kitchenConfirmMessage');
const kitchenConfirmCancel = document.getElementById('kitchenConfirmCancel');
const kitchenConfirmAccept = document.getElementById('kitchenConfirmAccept');
const printMethodDialog = document.getElementById('printMethodDialog');
const printBluetoothButton = document.getElementById('printBluetoothButton');
const printBrowserButton = document.getElementById('printBrowserButton');
const printMethodCancel = document.getElementById('printMethodCancel');
const printBluetoothStatus = document.getElementById('printBluetoothStatus');
const kitchenShareDialog = document.getElementById('kitchenShareDialog');
const kitchenShareText = document.getElementById('kitchenShareText');
const kitchenShareCopyButton = document.getElementById('kitchenShareCopyButton');
const kitchenShareWhatsAppLink = document.getElementById('kitchenShareWhatsAppLink');
const kitchenShareCloseButton = document.getElementById('kitchenShareCloseButton');

const BLE_PRINTER_SERVICE_UUIDS = [
    '000018f0-0000-1000-8000-00805f9b34fb',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455'
];
const CP860_BYTES = new Map([
    ['\u00E7', 0x87], ['\u00E3', 0x84], ['\u00F5', 0x94], ['\u00E1', 0xA0],
    ['\u00E9', 0x82], ['\u00ED', 0xA1], ['\u00F3', 0xA2], ['\u00FA', 0xA3],
    ['\u00E2', 0x83], ['\u00EA', 0x88], ['\u00F4', 0x93], ['\u00E0', 0x85],
    ['\u00BA', 0xA7], ['\u00C7', 0x80], ['\u00C3', 0x8E], ['\u00D5', 0x99],
    ['\u00C1', 0x86], ['\u00C9', 0x90], ['\u00CD', 0x8B], ['\u00D3', 0x9F],
    ['\u00DA', 0x96], ['\u00C2', 0x8F], ['\u00CA', 0x89], ['\u00D4', 0x8C],
    ['\u00C0', 0x91]
]);

/**
 * Executa a rotina da função mostrarAviso, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} tipo Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function mostrarAviso(mensagem, tipo = 'info') {
    const aviso = document.createElement('div');
    aviso.className = `kitchen-toast kitchen-toast--${tipo}`;
    aviso.setAttribute('role', tipo === 'error' ? 'alert' : 'status');

    const texto = document.createElement('p');
    texto.className = 'kitchen-toast-message';
    texto.textContent = mensagem;

    const fechar = document.createElement('button');
    fechar.className = 'kitchen-toast-dismiss';
    fechar.type = 'button';
    fechar.setAttribute('aria-label', 'Fechar aviso');
    fechar.textContent = '×';

    let temporizador;
    /**
     * Define a função constante dispensar, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const dispensar = () => {
        window.clearTimeout(temporizador);
        aviso.classList.remove('is-visible');
        aviso.classList.add('is-dismissed');
        window.setTimeout(() => aviso.remove(), 180);
    };

    fechar.addEventListener('click', dispensar);
    aviso.append(texto, fechar);
    kitchenToastRegion.append(aviso);
    window.requestAnimationFrame(() => aviso.classList.add('is-visible'));
    temporizador = window.setTimeout(dispensar, tipo === 'error' ? 10000 : 7000);
}

/**
 * Executa a rotina da função abrirDialogoCompartilhar, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} texto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function abrirDialogoCompartilhar(texto) {
    if (!kitchenShareDialog || typeof kitchenShareDialog.showModal !== 'function') {
        window.prompt('Copie o texto para compartilhar a localização:', texto);
        return;
    }

    kitchenShareText.value = texto;
    kitchenShareWhatsAppLink.href = `https://wa.me/?text=${encodeURIComponent(texto)}`;
    kitchenShareDialog.showModal();
    kitchenShareText.focus();
    kitchenShareText.select();
}

/**
 * Executa a rotina da função copiarTextoCompartilhamento, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function copiarTextoCompartilhamento() {
    const texto = kitchenShareText.value;
    try {
        if (typeof navigator.clipboard?.writeText !== 'function') {
            throw new Error('A cópia automática não está disponível neste navegador.');
        }
        await navigator.clipboard.writeText(texto);
        kitchenShareDialog.close();
        mostrarAviso('Localização copiada. Cole no app de entrega ou WhatsApp.', 'success');
    } catch (error) {
        console.warn('Não foi possível copiar a localização automaticamente:', error);
        kitchenShareText.focus();
        kitchenShareText.select();
        kitchenShareText.setSelectionRange(0, texto.length);
        mostrarAviso('Texto selecionado. Copie manualmente e cole no app desejado.', 'warning');
    }
}

/**
 * Executa a rotina da função compartilharLocalizacao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} button Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function compartilharLocalizacao(button) {
    const url = button.dataset.url;
    const idPedido = button.dataset.pedido;
    const texto = `Entrega ${idPedido}\n${button.dataset.endereco}\n${url}`;

    if (typeof navigator.share === 'function') {
        try {
            await navigator.share({
                title: `Localização ${idPedido}`,
                text: texto,
                url
            });
            return;
        } catch (error) {
            if (error?.name === 'AbortError') return;
            console.warn('O compartilhamento nativo falhou:', error);
        }
    }

    if (typeof navigator.clipboard?.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(texto);
            mostrarAviso('Localização copiada. Cole no app de entrega ou WhatsApp.', 'success');
            return;
        } catch (error) {
            console.warn('Não foi possível copiar a localização automaticamente:', error);
        }
    }

    abrirDialogoCompartilhar(texto);
}

kitchenShareCopyButton?.addEventListener('click', copiarTextoCompartilhamento);
kitchenShareCloseButton?.addEventListener('click', () => kitchenShareDialog.close());

/**
 * Executa a rotina da função confirmarAcao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} titulo Dado utilizado pela função.
 * @param {unknown} textoConfirmar Dado utilizado pela função.
 * @param {unknown} tom Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function confirmarAcao(mensagem, { titulo = 'Confirmar ação', textoConfirmar = 'Confirmar', tom = 'warning' } = {}) {
    kitchenConfirmTitle.textContent = titulo;
    kitchenConfirmMessage.textContent = mensagem;
    kitchenConfirmAccept.textContent = textoConfirmar;
    kitchenConfirmDialog.dataset.tone = tom;

    return new Promise(resolve => {
        kitchenConfirmDialog.addEventListener('close', () => {
            resolve(kitchenConfirmDialog.returnValue === 'confirm');
        }, { once: true });
        kitchenConfirmDialog.showModal();
        kitchenConfirmCancel.focus();
    });
}

kitchenConfirmCancel.addEventListener('click', () => kitchenConfirmDialog.close('cancel'));
kitchenConfirmAccept.addEventListener('click', () => kitchenConfirmDialog.close('confirm'));
kitchenConfirmDialog.addEventListener('cancel', event => {
    event.preventDefault();
    kitchenConfirmDialog.close('cancel');
});

printMethodCancel.addEventListener('click', () => printMethodDialog.close());
printMethodDialog.addEventListener('cancel', event => {
    event.preventDefault();
    printMethodDialog.close();
});
printMethodDialog.addEventListener('close', () => {
    pedidoSelecionadoParaImpressao = null;
});
printBluetoothButton.addEventListener('click', () => {
    const pedido = pedidoSelecionadoParaImpressao;
    printMethodDialog.close();
    pedidoSelecionadoParaImpressao = null;
    if (!pedido) return;

    imprimirTermicaESCPOS(pedido).catch(error => {
        if (error?.name === 'NotFoundError') {
            mostrarAviso('Impressora não selecionada. Nenhuma comanda foi impressa.', 'info');
            return;
        }
        console.error('Erro ao imprimir pela térmica Bluetooth ESC/POS:', error);
        mostrarAviso(`Não foi possível imprimir pela térmica Bluetooth: ${error.message || 'verifique a conexão e tente novamente.'}`, 'error');
    });
});
printBrowserButton.addEventListener('click', () => {
    const pedido = pedidoSelecionadoParaImpressao;
    printMethodDialog.close();
    pedidoSelecionadoParaImpressao = null;
    if (pedido) imprimirComandaNavegador(pedido);
});

document.addEventListener('pointerdown', prepararAudioAlertas, { once: true });
document.addEventListener('keydown', prepararAudioAlertas, { once: true });

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    prepararAudioAlertas();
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
        mostrarAviso('Não foi possível encerrar a sessão. Tente novamente.', 'error');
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
        idsPedidosNovos.clear();
        idsPedidosJaImpressosAuto.clear();
        filaImpressaoAuto = [];
        imprimindoAutomatico = false;
        pedidosComStatusEmAtualizacao.clear();
        idsAlertasProntosVistos.clear();
        alertasProntosInicializados = false;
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

/**
 * Executa a rotina da função mensagemErroLogin, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} error Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função iniciarPainelAutorizado, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
        limparStatusPedidosAtualizados(ultimosDadosRecebidos);
        atualizarIndicadoresPedidos(ultimosDadosRecebidos);
        detectarNovosPedidos(ultimosDadosRecebidos);
        detectarAlertasPedidosProntos(ultimosDadosRecebidos);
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

/**
 * Executa a rotina da função limparDadosPainel, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

    if (orderAlertsStatus) orderAlertsStatus.textContent = '';
    document.getElementById('readyOrderAlerts')?.replaceChildren();
    const readyOrderAlerts = document.getElementById('readyOrderAlerts');
    if (readyOrderAlerts) readyOrderAlerts.hidden = true;
    idsAlertasProntosVistos.clear();
    alertasProntosInicializados = false;
}

/**
 * Executa a rotina da função migrarRastreiosLegados, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função atualizarIndicadoresPedidos, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} dados Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função enfileirarImpressaoAutomatica, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} idPedido Dado utilizado pela função.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function enfileirarImpressaoAutomatica(idPedido, pedido) {
    if (!IMPRESSAO_AUTOMATICA_ATIVA || idsPedidosJaImpressosAuto.has(idPedido)) return;
    idsPedidosJaImpressosAuto.add(idPedido);
    filaImpressaoAuto.push({
        ...pedido,
        id: pedido.id || `#${idPedido}`
    });
    processarFilaImpressaoAuto();
}

/**
 * Executa a rotina da função processarFilaImpressaoAuto, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function processarFilaImpressaoAuto() {
    if (imprimindoAutomatico || filaImpressaoAuto.length === 0) return;
    imprimindoAutomatico = true;

    try {
        while (filaImpressaoAuto.length > 0) {
            const pedido = filaImpressaoAuto.shift();
            await imprimirComandaNavegador(pedido);
        }
    } finally {
        imprimindoAutomatico = false;
    }
}

/**
 * Executa a rotina da função detectarNovosPedidos, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} dados Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function detectarNovosPedidos(dados) {
    const pedidos = Object.entries(dados || {}).filter(([, pedido]) => pedido && typeof pedido === 'object');
    const idsAtuais = new Set(pedidos.map(([id]) => id));
    const primeiraLeitura = idsAnterioresPedidos === null;

    const pedidosRecebidosAgora = pedidos.filter(([id, pedido]) =>
        (primeiraLeitura || !idsAnterioresPedidos.has(id)) &&
        (pedido.status || 'Recebido') === 'Recebido'
    );

    if (primeiraLeitura) {
        // Na primeira carga da página, marca os pedidos que já estavam lá para não imprimir tudo de novo
        pedidos.forEach(([id]) => idsPedidosJaImpressosAuto.add(id));
    }

    pedidosRecebidosAgora.forEach(([id, pedido]) => {
        idsPedidosNovos.add(id);
        if (!primeiraLeitura) {
            enfileirarImpressaoAutomatica(id, pedido);
        }
    });

    if (!primeiraLeitura && pedidosRecebidosAgora.length > 0) {
        alertarNovosPedidos(pedidosRecebidosAgora.length);
    }

    idsPedidosNovos.forEach(id => {
        const pedido = dados?.[id];
        if (!pedido || (pedido.status || 'Recebido') !== 'Recebido') idsPedidosNovos.delete(id);
    });
    idsAnterioresPedidos = idsAtuais;
}

/**
 * Executa a rotina da função limparStatusPedidosAtualizados, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} dados Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function limparStatusPedidosAtualizados(dados) {
    pedidosComStatusEmAtualizacao.forEach((status, idPedido) => {
        if (!dados?.[idPedido] || dados[idPedido].status === status) {
            pedidosComStatusEmAtualizacao.delete(idPedido);
        }
    });
}

/**
 * Executa a rotina da função detectarAlertasPedidosProntos, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} dados Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function detectarAlertasPedidosProntos(dados) {
    const pedidos = Object.entries(dados || {}).filter(([, pedido]) => pedido && typeof pedido === 'object');
    if (!alertasProntosInicializados) {
        pedidos.forEach(([, pedido]) => {
            if (pedido.alertaPronto?.id) idsAlertasProntosVistos.add(pedido.alertaPronto.id);
        });
        alertasProntosInicializados = true;
        return;
    }

    pedidos.forEach(([idPedido, pedido]) => {
        const alerta = pedido.alertaPronto;
        if (!alerta?.id || idsAlertasProntosVistos.has(alerta.id)) return;
        idsAlertasProntosVistos.add(alerta.id);
        if (alerta.origem === kitchenInstanceId) return;

        mostrarAlertaPedidoPronto(textoAlertaPedidoPronto(pedido, alerta.status, idPedido));
    });
}

/**
 * Executa a rotina da função textoAlertaPedidoPronto, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @param {unknown} status Dado utilizado pela função.
 * @param {unknown} idPedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function textoAlertaPedidoPronto(pedido, status, idPedido) {
    const identificador = pedido.id || `#${idPedido}`;
    const cliente = pedido.cliente ? ` (${pedido.cliente})` : '';
    if (status === 'Pronto / Consumir no local') {
        return pedido.mesa
            ? `Mesa ${pedido.mesa}: pedido pronto para consumir no local.`
            : `Pedido ${identificador}${cliente} pronto para consumir no local.`;
    }
    if (status === 'Pronto / Retirada') {
        return `Pedido ${identificador}${cliente} pronto para viagem/retirada.`;
    }
    return `Pedido ${identificador}${cliente} saiu para entrega.`;
}

/**
 * Executa a rotina da função mostrarAlertaPedidoPronto, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function mostrarAlertaPedidoPronto(mensagem) {
    const container = document.getElementById('readyOrderAlerts');
    const lista = document.getElementById('readyOrderAlertsList');
    if (!container || !lista) return;

    const item = document.createElement('li');
    item.className = 'ready-order-alert';
    item.setAttribute('role', 'alert');

    const texto = document.createElement('span');
    texto.textContent = mensagem;

    const fechar = document.createElement('button');
    fechar.className = 'ready-order-alert-dismiss';
    fechar.type = 'button';
    fechar.dataset.dismissReadyAlert = 'true';
    fechar.setAttribute('aria-label', 'Fechar aviso');
    fechar.textContent = '×';

    item.append(texto, fechar);
    lista.appendChild(item);
    container.hidden = false;
    reproduzirSinalSonoro([1046, 880, 698]);
    if (typeof navigator.vibrate === 'function') navigator.vibrate([180, 80, 180]);
}

document.getElementById('readyOrderAlertsList')?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-dismiss-ready-alert]');
    if (!button) return;
    button.closest('.ready-order-alert')?.remove();
    const container = document.getElementById('readyOrderAlerts');
    const lista = document.getElementById('readyOrderAlertsList');
    if (lista && container && lista.childElementCount === 0) container.hidden = true;
});

/**
 * Executa a rotina da função prepararAudioAlertas, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function prepararAudioAlertas() {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return;

    try {
        if (!contextoAudioAlertas) contextoAudioAlertas = new AudioContextConstructor();
        if (contextoAudioAlertas.state === 'suspended') {
            contextoAudioAlertas.resume()
                .catch(error => console.error('Não foi possível preparar o som dos alertas:', error));
        }
    } catch (error) {
        console.error('Não foi possível preparar o som dos alertas:', error);
    }
}

/**
 * Executa a rotina da função reproduzirSinalSonoro, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} frequencias Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function reproduzirSinalSonoro(frequencias) {
    if (!contextoAudioAlertas) prepararAudioAlertas();
    if (!contextoAudioAlertas) return;

    /**
     * Define a função constante tocar, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const tocar = () => {
        if (contextoAudioAlertas.state !== 'running') return;
        const agora = contextoAudioAlertas.currentTime;
        frequencias.forEach((frequencia, indice) => {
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

    if (contextoAudioAlertas.state === 'running') {
        tocar();
    } else if (contextoAudioAlertas.state === 'suspended') {
        contextoAudioAlertas.resume()
            .then(tocar)
            .catch(error => console.error('Não foi possível reproduzir o alerta sonoro:', error));
    }
}

/**
 * Executa a rotina da função alertarNovosPedidos, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} quantidade Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function alertarNovosPedidos(quantidade) {
    reproduzirSinalSonoro([880, 660]);

    if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(quantidade > 1 ? [180, 80, 180, 80, 180] : [180, 80, 180]);
    }

    orderAlertsStatus.textContent = quantidade === 1
        ? 'Chegou um novo pedido.'
        : `Chegaram ${quantidade} novos pedidos.`;
}

/**
 * Executa a rotina da função carregarCatalogoCardapio, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function carregarCatalogoCardapio() {
    const status = document.getElementById('commandCatalogStatus');

    try {
        const produtos = [];
        const chavesExistentes = new Set();

        // 1. Lê primeiro os produtos, ofertas e combos cadastrados no Firebase
        let catalogoDinamicoDisponivel = true;
        try {
            const [produtosSnapshot, ofertasSnapshot, combosSnapshot] = await Promise.all([
                get(ref(db, 'produtos')),
                get(ref(db, 'ofertas')),
                get(ref(db, 'combos'))
            ]);

            Object.entries(produtosSnapshot.val() || {}).forEach(([id, produto]) => {
                if (!produto || produto.disponivel === false || !produto.nome) return;
                const nomeBase = String(produto.nome).trim();
                const categoriaLower = String(produto.categoria || '').toLocaleLowerCase('pt-BR');
                const ehBebida = categoriaLower.includes('bebida');
                const gruposOpcoes = Array.isArray(produto.opcoes)
                    ? produto.opcoes
                    : produto.opcoes && typeof produto.opcoes === 'object'
                        ? Object.values(produto.opcoes)
                        : [];

                const grupoTamanho = gruposOpcoes.find(g =>
                    g && (g.classe === 'pizza-size' || /tamanho|apresenta|porç/i.test(String(g.rotulo || '')))
                );
                const grupoBorda = gruposOpcoes.find(g =>
                    g && (g.classe === 'pizza-crust' || /borda/i.test(String(g.rotulo || '')))
                );

                const ehPizza = categoriaLower.includes('pizza') || grupoTamanho?.classe === 'pizza-size';

                const bordas = grupoBorda
                    ? (Array.isArray(grupoBorda.opcoes) ? grupoBorda.opcoes : Object.values(grupoBorda.opcoes || {}))
                        .map(op => ({
                            nome: String(op?.valor || op?.rotulo || '').trim(),
                            adicional: lerPreco(op?.extra ?? op?.preco ?? 0)
                        }))
                        .filter(op => op.nome && Number.isFinite(op.adicional))
                    : [];

                const escolhasTamanho = grupoTamanho
                    ? (Array.isArray(grupoTamanho.opcoes) ? grupoTamanho.opcoes : Object.values(grupoTamanho.opcoes || {}))
                        .filter(op => op && op.valor && op.desabilitada !== true && Number.isFinite(lerPreco(op.preco)) && lerPreco(op.preco) > 0)
                    : [];

                if (escolhasTamanho.length > 0) {
                    escolhasTamanho.forEach((escolha, idx) => {
                        const valorTamanho = String(escolha.valor).trim();
                        const precoOpcao = lerPreco(escolha.preco);
                        const nomeCompleto = `${nomeBase} (${valorTamanho})`;
                        produtos.push({
                            chave: `firebase-produto-${id}-${idx}`,
                            baseKey: `firebase-produto-${id}`,
                            nome: nomeCompleto,
                            preco: precoOpcao,
                            ehPizza,
                            sabor: ehPizza ? nomeBase : '',
                            tamanho: ehPizza ? valorTamanho : '',
                            bordas,
                            adicionais: adicionaisDoProduto(produto, ehBebida)
                        });
                        chavesExistentes.add(nomeCompleto.toLocaleLowerCase('pt-BR'));
                    });
                } else {
                    const preco = lerPreco(produto.preco);
                    if (!Number.isFinite(preco) || preco < 0) return;
                    produtos.push({
                        chave: `firebase-produto-${id}`,
                        baseKey: `firebase-produto-${id}`,
                        nome: nomeBase,
                        preco,
                        ehPizza: false,
                        sabor: '',
                        tamanho: '',
                        bordas,
                        adicionais: adicionaisDoProduto(produto, ehBebida)
                    });
                    chavesExistentes.add(nomeBase.toLocaleLowerCase('pt-BR'));
                }
            });

            Object.entries(ofertasSnapshot.val() || {}).forEach(([id, oferta]) => {
                if (!oferta || oferta.disponivel === false || !oferta.nome) return;
                const preco = lerPreco(oferta.preco);
                if (!Number.isFinite(preco) || preco < 0) return;
                const nomeOferta = `${oferta.nome} (oferta)`;
                produtos.push({
                    chave: `firebase-oferta-${id}`,
                    baseKey: `firebase-oferta-${id}`,
                    nome: nomeOferta,
                    preco,
                    ehPizza: false,
                    bordas: [],
                    adicionais: adicionaisDoProduto(oferta)
                });
                chavesExistentes.add(nomeOferta.toLocaleLowerCase('pt-BR'));
            });

            Object.entries(combosSnapshot.val() || {}).forEach(([id, combo]) => {
                if (!combo || combo.disponivel === false || !combo.nome) return;
                const preco = lerPreco(combo.preco);
                if (!Number.isFinite(preco) || preco < 0) return;
                const nomeCombo = String(combo.nome).trim();
                produtos.push({
                    chave: `firebase-combo-${id}`,
                    baseKey: `firebase-combo-${id}`,
                    nome: nomeCombo,
                    preco,
                    ehPizza: false,
                    bordas: [],
                    adicionais: adicionaisDoProduto(combo)
                });
                chavesExistentes.add(nomeCombo.toLocaleLowerCase('pt-BR'));
            });
        } catch (error) {
            catalogoDinamicoDisponivel = false;
            console.error('Não foi possível carregar produtos e combos do Firebase na cozinha:', error);
        }

        // 2. Fallback opcional para itens que ainda existam estaticamente no index.html
        try {
            const resposta = await fetch('/index.html', { cache: 'no-store' });
            if (resposta.ok) {
                const documento = new DOMParser().parseFromString(await resposta.text(), 'text/html');
                documento.querySelectorAll('.menu-category').forEach((categoria, categoriaIndex) => {
                    categoria.querySelectorAll('.carousel-item').forEach((card, produtoIndex) => {
                        const titulo = card.querySelector('h3:not(.menu-category-title)')?.textContent.trim();
                        if (!titulo) return;
                        const nomeCategoria = categoria.querySelector('.menu-category-title')?.textContent
                            .toLocaleLowerCase('pt-BR') || '';
                        const categoriaEhPizza = nomeCategoria.includes('pizza');
                        const categoriaEhBebida = nomeCategoria.includes('bebida');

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
                                preco: lerPreco(opcao.dataset.price),
                                tamanho: opcao.value
                            }))
                            : [{
                                nome: titulo,
                                preco: lerPreco(card.querySelector('.select-order')?.dataset.price
                                    || card.querySelector('.add-to-cart')?.dataset.price)
                            }];

                        opcoes.forEach((opcao, opcaoIndex) => {
                            if (!Number.isFinite(opcao.preco) || opcao.preco < 0) return;
                            if (chavesExistentes.has(opcao.nome.toLocaleLowerCase('pt-BR'))) return;
                            produtos.push({
                                chave: `produto-${categoriaIndex}-${produtoIndex}-${opcaoIndex}`,
                                baseKey: `produto-${categoriaIndex}-${produtoIndex}`,
                                nome: opcao.nome,
                                preco: opcao.preco,
                                ehPizza: categoriaEhPizza,
                                sabor: categoriaEhPizza ? titulo : '',
                                tamanho: categoriaEhPizza ? opcao.tamanho || '' : '',
                                bordas,
                                adicionais: card.dataset.productExtras
                                    ? normalizarAdicionais(JSON.parse(card.dataset.productExtras))
                                    : categoriaEhBebida ? [] : DEFAULT_PRODUCT_EXTRAS
                            });
                            chavesExistentes.add(opcao.nome.toLocaleLowerCase('pt-BR'));
                        });
                    });
                });
            }
        } catch (htmlError) {
            console.warn('Leitura complementar do index.html ignorada:', htmlError);
        }

        if (produtos.length === 0) throw new Error('Nenhum produto com preço válido foi encontrado no cardápio.');
        catalogoCardapio = produtos;
        if (status) {
            status.textContent = `${produtos.length} opções do cardápio disponíveis para pedidos e comandas.` +
                (catalogoDinamicoDisponivel ? '' : ' O catálogo dinâmico não pôde ser carregado.');
        }
        renderizarComandas();
        renderizarPedidos();
    } catch (error) {
        console.error('Erro ao carregar catálogo para as comandas:', error);
        if (status) status.textContent = 'Não foi possível carregar o cardápio. Atualize a página ou tente novamente.';
    }
}

/**
 * Executa a rotina da função lerPreco, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function lerPreco(valor) {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : Number.NaN;
    if (typeof valor !== 'string' || !valor.trim()) return Number.NaN;
    return Number.parseFloat(valor.trim().replace(',', '.'));
}

/**
 * Executa a rotina da função normalizarAdicionais, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function normalizarAdicionais(valor) {
    const registros = Array.isArray(valor)
        ? valor
        : valor && typeof valor === 'object'
            ? Object.values(valor)
            : [];
    return registros.flatMap(adicional => {
        const nome = String(adicional?.nome || '').trim();
        const preco = Number(adicional?.preco);
        return nome && Number.isFinite(preco) && preco >= 0
            ? [{ nome, preco }]
            : [];
    });
}

/**
 * Executa a rotina da função adicionaisDoProduto, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} produto Dado utilizado pela função.
 * @param {unknown} ehBebida Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function adicionaisDoProduto(produto, ehBebida = false) {
    if (ehBebida) return [];
    const definidos = produto.adicionaisDefinidos === true || produto.adicionais !== undefined;
    return normalizarAdicionais(definidos ? produto.adicionais : DEFAULT_PRODUCT_EXTRAS);
}

/**
 * Executa a rotina da função chaveMesa, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesa Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function chaveMesa(mesa) {
    return `mesa-${Array.from(String(mesa).trim())
        .map(caractere => caractere.codePointAt(0).toString(16))
        .join('_')}`;
}

/**
 * Executa a rotina da função pedidoJaIncluido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedidoKey Dado utilizado pela função.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function pedidoJaIncluido(pedidoKey, pedido) {
    const mesa = String(pedido?.mesa || '').trim();
    if (!mesa || !ultimasComandas) return false;
    const sessoes = ultimasComandas[chaveMesa(mesa)]?.sessoes || {};
    return Object.values(sessoes).some(sessao => sessao?.pedidos?.[pedidoKey] === true);
}

/**
 * Executa a rotina da função detalhesItemHtml, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} item Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function detalhesItemHtml(item) {
    const adicionais = Array.isArray(item?.adicionais)
        ? item.adicionais.map(adicional => String(adicional?.nome || '').trim()).filter(Boolean)
        : [];
    const observacao = String(item?.observacao || item?.note || '').trim();
    const linhas = [];
    if (adicionais.length) linhas.push(`Adicionais: ${adicionais.map(escaparHtml).join(', ')}`);
    if (observacao) linhas.push(`Obs.: ${escaparHtml(observacao)}`);
    return linhas.length
        ? `<span class="command-item-details">${linhas.join('<br>')}</span>`
        : '';
}

/**
 * Executa a rotina da função camposSaboresComandaHtml, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} idPrefix Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function camposSaboresComandaHtml(idPrefix) {
    const prefixo = escaparHtml(idPrefix);
    return `<div class="command-flavor-fields">
        <div class="command-flavor-field command-flavor-mode-field" hidden>
            <label for="${prefixo}-quantidade-sabores">Sabores da pizza</label>
            <select class="form-select command-flavor-mode" id="${prefixo}-quantidade-sabores" name="quantidadeSabores">
                <option value="1" selected>1 sabor (pizza inteira)</option>
                <option value="2">2 sabores (meio a meio)</option>
            </select>
        </div>
        <div class="command-flavor-field command-second-flavor-field" hidden>
            <label for="${prefixo}-segundo-sabor">Segundo sabor (mesmo tamanho)</label>
            <select class="form-select command-second-flavor" id="${prefixo}-segundo-sabor" name="segundoSabor">
                <option value="" selected disabled>Selecione o segundo sabor...</option>
            </select>
        </div>
    </div>`;
}

/**
 * Executa a rotina da função capturarRascunhosComandas, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} container Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function capturarRascunhosComandas(container) {
    const rascunhos = new Map();
    const elementoAtivo = document.activeElement;

    container.querySelectorAll('form[data-command-draft-key]').forEach(form => {
        const key = form.dataset.commandDraftKey;
        if (!key) return;
        const fields = Array.from(form.elements)
            .filter(field => field.name)
            .map(field => ({
                name: field.name,
                type: field.type,
                value: field.value,
                checked: field.type === 'checkbox' ? field.checked : undefined
            }));

        rascunhos.set(key, {
            fields,
            customizationOpen: form.querySelector('.command-customization')?.open || false,
            addFormOpen: form.closest('.command-add-collapsible')?.open || false,
            focusedName: elementoAtivo?.form === form ? elementoAtivo.name : ''
        });
    });

    return rascunhos;
}

/**
 * Executa a rotina da função restaurarRascunhosComandas, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} container Dado utilizado pela função.
 * @param {unknown} rascunhos Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function restaurarRascunhosComandas(container, rascunhos) {
    container.querySelectorAll('form[data-command-draft-key]').forEach(form => {
        const rascunho = rascunhos.get(form.dataset.commandDraftKey);
        if (!rascunho) return;

        const produtoSalvo = rascunho.fields.find(field => field.name === 'produto');
        const selectProduto = Array.from(form.elements).find(field => field.name === 'produto');
        if (selectProduto && produtoSalvo) {
            selectProduto.value = produtoSalvo.value;
            if (selectProduto.value) {
                selectProduto.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }

        const modoSaboresSalvo = rascunho.fields.find(field => field.name === 'quantidadeSabores');
        const modoSabores = Array.from(form.elements).find(field => field.name === 'quantidadeSabores');
        if (modoSabores && modoSaboresSalvo) {
            modoSabores.value = modoSaboresSalvo.value;
            modoSabores.dispatchEvent(new Event('change', { bubbles: true }));
        }

        rascunho.fields.forEach(savedField => {
            if (savedField.name === 'produto' || savedField.name === 'quantidadeSabores') return;
            const matchingFields = Array.from(form.elements).filter(field =>
                field.name === savedField.name && field.type === savedField.type
            );
            if (savedField.type === 'checkbox') {
                const checkbox = matchingFields.find(field => field.value === savedField.value);
                if (checkbox) checkbox.checked = savedField.checked;
                return;
            }
            if (matchingFields[0]) matchingFields[0].value = savedField.value;
        });

        const tamanhoRestaurado = rascunho.fields.find(field => field.name === 'tamanho');
        if (tamanhoRestaurado?.value) {
            form.elements.tamanho?.dispatchEvent(new Event('change', { bubbles: true }));
        }

        const customization = form.querySelector('.command-customization');
        if (customization) customization.open = rascunho.customizationOpen;
        const addForm = form.closest('.command-add-collapsible');
        if (addForm) addForm.open = rascunho.addFormOpen;

        const searchField = Array.from(form.elements).find(field => field.name === 'buscaProduto');
        if (searchField) atualizarBuscaCatalogoComanda(form, searchField.value);
        atualizarPreviaPrecoComanda(form);

        if (rascunho.focusedName) {
            Array.from(form.elements).find(field => field.name === rascunho.focusedName)?.focus();
        }
    });
}

/**
 * Executa a rotina da função atualizarBuscaCatalogoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} consulta Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarBuscaCatalogoComanda(form, consulta) {
    const selectProduto = Array.from(form.elements).find(field => field.name === 'produto');
    const mensagemVazia = form.querySelector('.command-product-search-empty');
    if (!selectProduto) return;

    const consultaNormalizada = normalizarTextoBusca(consulta || '');
    let resultados = 0;
    Array.from(selectProduto.options).forEach(option => {
        if (!option.value) {
            option.hidden = false;
            return;
        }
        const corresponde = normalizarTextoBusca(option.textContent).includes(consultaNormalizada);
        option.hidden = Boolean(consultaNormalizada) && !corresponde && option.value !== selectProduto.value;
        if (corresponde) resultados += 1;
    });
    if (mensagemVazia) mensagemVazia.hidden = !consultaNormalizada || resultados > 0;
}

/**
 * Executa a rotina da função atualizarPreviaPrecoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarPreviaPrecoComanda(form) {
    const preview = form.querySelector('[data-command-price-preview]');
    if (!preview) return;

    const produto = obterProdutoSelecionadoComanda(form);
    if (!produto) {
        preview.textContent = 'Subtotal estimado: —';
        return;
    }

    const selecaoSabores = obterSelecaoSaboresComanda(form, produto);
    if (!selecaoSabores) {
        preview.textContent = 'Selecione o segundo sabor para calcular o subtotal.';
        return;
    }

    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);
    const adicionais = obterAdicionaisSelecionados(form, produto);
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 || adicionais === null) {
        preview.textContent = 'Confira a quantidade e as opções selecionadas.';
        return;
    }

    const total = (selecaoSabores.preco + adicionalBorda +
        adicionais.reduce((soma, adicional) => soma + adicional.preco, 0)) * quantidade;
    preview.textContent = `Subtotal estimado: R$ ${formatarMoeda(total)}`;
}

/**
 * Executa a rotina da função atualizarPersonalizacaoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterProdutosBaseComanda() {
    const produtosBase = [];
    const chaves = new Set();
    catalogoCardapio.forEach(produto => {
        const baseKey = produto.baseKey || produto.chave;
        if (chaves.has(baseKey)) return;
        chaves.add(baseKey);
        const nomeBase = produto.tamanho
            ? String(produto.nome).replace(/\s*\([^)]*\)\s*$/, '').trim()
            : produto.nome;
        produtosBase.push({
            chave: baseKey,
            nome: nomeBase || produto.nome
        });
    });
    return produtosBase;
}

function atualizarOpcoesTamanhoComanda(form, produtoBaseKey) {
    const sizeField = form.querySelector('.command-size-field');
    const sizeSelect = form.elements.tamanho;
    if (!sizeField || !sizeSelect) return [];

    const itens = catalogoCardapio.filter(produto =>
        (produto.baseKey || produto.chave) === produtoBaseKey
    );
    const tamanhos = [];
    const tamanhosVistos = new Set();
    itens.forEach(produto => {
        if (!produto.tamanho || tamanhosVistos.has(produto.tamanho)) return;
        tamanhosVistos.add(produto.tamanho);
        tamanhos.push({ nome: produto.tamanho, chave: produto.tamanho });
    });

    sizeSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecione o tamanho...';
    placeholder.disabled = true;
    placeholder.selected = true;
    sizeSelect.appendChild(placeholder);
    tamanhos.forEach(tamanho => {
        const option = document.createElement('option');
        option.value = tamanho.chave;
        option.textContent = tamanho.nome;
        sizeSelect.appendChild(option);
    });
    sizeField.hidden = tamanhos.length === 0;
    sizeSelect.required = tamanhos.length > 0;
    if (tamanhos.length === 0) sizeSelect.value = '';
    return itens;
}

function obterProdutoSelecionadoComanda(form) {
    const produtoBaseKey = form.elements.produto?.value;
    if (!produtoBaseKey) return null;
    const itens = catalogoCardapio.filter(produto =>
        (produto.baseKey || produto.chave) === produtoBaseKey
    );
    if (!itens.length) return null;
    if (itens.length === 1 && !itens[0].tamanho) return itens[0];
    const tamanho = form.elements.tamanho?.value;
    if (!tamanho) return null;
    return itens.find(produto => produto.tamanho === tamanho) || null;
}

function atualizarPersonalizacaoComanda(form, produto) {
    const customization = form.querySelector('.command-customization');
    if (!customization) return;
    customization.hidden = !produto;
    if (!produto) {
        customization.open = false;
        return;
    }

    customization.open = Boolean(
        produto.ehPizza ||
        produto.bordas?.length ||
        produto.adicionais?.length
    );
}

/**
 * Executa a rotina da função limparFormularioComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function limparFormularioComanda(form) {
    const key = form.dataset.commandDraftKey;
    const container = document.getElementById('lista-comandas');
    const currentForm = Array.from(container?.querySelectorAll('form[data-command-draft-key]') || [])
        .find(candidate => candidate.dataset.commandDraftKey === key);
    if (!currentForm) return;

    currentForm.reset();
    const selectProduto = Array.from(currentForm.elements).find(field => field.name === 'produto');
    if (selectProduto) {
        selectProduto.value = '';
        selectProduto.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const customization = currentForm.querySelector('.command-customization');
    if (customization) customization.open = false;
    const addForm = currentForm.closest('.command-add-collapsible');
    if (addForm) addForm.open = false;
    atualizarPreviaPrecoComanda(currentForm);
}

/**
 * Executa a rotina da função renderizarComandas, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderizarComandas() {
    const container = document.getElementById('lista-comandas');
    if (!container) {
        renderizarHistoricoComandas();
        return;
    }
    const rascunhos = capturarRascunhosComandas(container);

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
    const opcoesCatalogo = obterProdutosBaseComanda().map(produto =>
        `<option value="${escaparHtml(produto.chave)}">${escaparHtml(produto.nome)}</option>`
    ).join('');
    const formularioNovaComanda = `<div class="col-12">
        <form class="command-create-form" data-action="criar-comanda" data-command-draft-key="nova-comanda">
            <h3 class="command-add-title">Lançar pedido para uma mesa</h3>
            <div class="command-create-field command-create-mesa">
                <label for="nova-comanda-mesa">Mesa</label>
                <input class="form-control" id="nova-comanda-mesa" name="mesa" type="text" maxlength="12" placeholder="Número ou identificação" required>
            </div>
            <div class="command-create-field command-create-search">
                <label for="nova-comanda-busca-produto">Buscar produto</label>
                <input class="form-control command-product-search" id="nova-comanda-busca-produto" name="buscaProduto" type="search" placeholder="Digite o nome do item..." autocomplete="off">
                <p class="command-product-search-empty" role="status" hidden>Nenhum produto encontrado.</p>
            </div>
            <div class="command-create-field command-create-product">
                <label for="nova-comanda-produto">Produto</label>
                <select class="form-select command-add-product" id="nova-comanda-produto" name="produto" required ${catalogoCardapio.length ? '' : 'disabled'}>
                    <option value="" selected disabled>Selecione um produto...</option>${opcoesCatalogo}
                </select>
            </div>
            <div class="command-size-field" hidden>
                <label for="nova-comanda-tamanho">Tamanho</label>
                <select class="form-select command-size" id="nova-comanda-tamanho" name="tamanho">
                    <option value="" selected disabled>Selecione o tamanho...</option>
                </select>
            </div>
            <div class="command-create-field command-create-quantity">
                <label for="nova-comanda-quantidade">Quantidade</label>
                <input class="form-control" id="nova-comanda-quantidade" name="quantidade" type="number" min="1" max="99" value="1" required>
            </div>
            <details class="command-customization" hidden>
                <summary>Personalização e observação <span>(opcional)</span></summary>
                <div class="command-customization-content">
                    ${camposSaboresComandaHtml('nova-comanda')}
                    <div class="command-create-field command-create-crust">
                        <label class="command-add-crust-label" for="nova-comanda-borda" hidden>Borda</label>
                        <select class="form-select command-add-crust" id="nova-comanda-borda" name="borda" hidden>
                            <option value="0" selected>Sem borda</option>
                        </select>
                    </div>
                    <fieldset class="command-add-extras command-create-extras" hidden>
                        <legend>Adicionais</legend>
                        <div class="command-add-extra-options" aria-live="polite">
                            <p class="command-add-extra-empty">Selecione um produto para ver os adicionais.</p>
                        </div>
                    </fieldset>
                    <div class="command-create-field command-create-note">
                        <label for="nova-comanda-observacao">Observação (opcional)</label>
                        <textarea class="form-control" id="nova-comanda-observacao" name="observacao" maxlength="180" rows="2" placeholder="Ex.: sem cebola"></textarea>
                    </div>
                </div>
            </details>
            <p class="command-price-preview" data-command-price-preview aria-live="polite">Subtotal estimado: —</p>
            <button class="btn btn-danger command-create-submit" type="submit" ${catalogoCardapio.length ? '' : 'disabled'}>Lançar na mesa</button>
        </form>
    </div>`;
    const comandasAbertasHtml = comandasAbertas.map(({ mesaKey, sessao }) => {
        const itens = Array.isArray(sessao.itens) ? sessao.itens : [];
        const itensHtml = itens.length
            ? itens.map(item => `<li>${escaparHtml(item.nome)} × ${escaparHtml(item.quantidade)} <span class="command-item-note">— R$ ${formatarMoeda(Number(item.preco) * Number(item.quantidade))}</span>${detalhesItemHtml(item)}</li>`).join('')
            : '<li class="text-muted">Nenhum item lançado.</li>';
        const controlesHtml = catalogoCardapio.length
            ? `<details class="command-add-collapsible">
                <summary>Adicionar produto à comanda</summary>
                <form class="command-add-form" data-action="adicionar-item-comanda" data-mesa-key="${escaparHtml(mesaKey)}" data-command-draft-key="adicionar-${escaparHtml(mesaKey)}">
                    <h4 class="command-add-title">Adicionar mais produtos à comanda</h4>
                    <div class="command-product-search-field">
                        <label for="busca-produto-${escaparHtml(mesaKey)}">Buscar produto</label>
                        <input class="form-control command-product-search" id="busca-produto-${escaparHtml(mesaKey)}" name="buscaProduto" type="search" placeholder="Digite o nome do item..." autocomplete="off">
                        <p class="command-product-search-empty" role="status" hidden>Nenhum produto encontrado.</p>
                    </div>
                    <label class="command-add-product-label" for="produto-${escaparHtml(mesaKey)}">Produto do cardápio</label>
                    <select class="form-select command-add-product" id="produto-${escaparHtml(mesaKey)}" name="produto" required>
                        <option value="" selected disabled>Adicionar item do cardápio...</option>${opcoesCatalogo}
                    </select>
                    <div class="command-size-field" hidden>
                        <label for="tamanho-${escaparHtml(mesaKey)}">Tamanho</label>
                        <select class="form-select command-size" id="tamanho-${escaparHtml(mesaKey)}" name="tamanho">
                            <option value="" selected disabled>Selecione o tamanho...</option>
                        </select>
                    </div>
                    <label class="command-add-quantity-label" for="quantidade-${escaparHtml(mesaKey)}">Qtd.</label>
                    <input class="form-control command-add-quantity" id="quantidade-${escaparHtml(mesaKey)}" name="quantidade" type="number" min="1" max="99" value="1" required>
                    <details class="command-customization" hidden>
                        <summary>Personalização e observação <span>(opcional)</span></summary>
                        <div class="command-customization-content">
                            ${camposSaboresComandaHtml(`comanda-${mesaKey}`)}
                            <div class="command-add-crust-field">
                                <label class="command-add-crust-label" for="borda-${escaparHtml(mesaKey)}" hidden>Borda</label>
                                <select class="form-select command-add-crust" id="borda-${escaparHtml(mesaKey)}" name="borda" hidden>
                                    <option value="0" selected>Sem borda</option>
                                </select>
                            </div>
                            <fieldset class="command-add-extras" hidden>
                                <legend>Adicionais</legend>
                                <div class="command-add-extra-options" aria-live="polite">
                                    <p class="command-add-extra-empty">Selecione um produto para ver os adicionais.</p>
                                </div>
                            </fieldset>
                            <div class="command-add-note">
                                <label for="observacao-${escaparHtml(mesaKey)}">Observação (opcional)</label>
                                <textarea class="form-control" id="observacao-${escaparHtml(mesaKey)}" name="observacao" maxlength="180" rows="2" placeholder="Ex.: sem cebola"></textarea>
                            </div>
                        </div>
                    </details>
                    <p class="command-price-preview" data-command-price-preview aria-live="polite">Subtotal estimado: —</p>
                    <button class="btn btn-danger command-add-submit" type="submit">Adicionar à comanda</button>
                </form>
            </details>`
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
    restaurarRascunhosComandas(container, rascunhos);
    renderizarHistoricoComandas();
}

/**
 * Executa a rotina da função renderizarHistoricoComandas, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
        atualizarOpcoesAdicionais(form, produto);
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
    containerPedidos?.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;

        if (button.dataset.action === 'status') {
            const pedidoId = button.dataset.pedidoId;
            const status = button.dataset.status;
            if (pedidosComStatusEmAtualizacao.has(pedidoId)) return;
            if (status === 'Cancelado' && !await confirmarAcao(
                'O pedido será marcado como cancelado. Deseja continuar?',
                { titulo: 'Cancelar pedido?', textoConfirmar: 'Cancelar pedido', tom: 'danger' }
            )) return;

            pedidosComStatusEmAtualizacao.set(pedidoId, status);
            button.disabled = true;
            window.mudarStatus(pedidoId, status).finally(() => {
                if (pedidosComStatusEmAtualizacao.get(pedidoId) === status) {
                    pedidosComStatusEmAtualizacao.delete(pedidoId);
                }
                if (button.isConnected) button.disabled = false;
            });
        } else if (button.dataset.action === 'imprimir') {
            imprimirComanda(button.dataset.pedidoId);
        } else if (button.dataset.action === 'excluir') {
            excluirPedido(button.dataset.pedidoId);
        } else if (button.dataset.action === 'incorporar-comanda') {
            incorporarPedidoNaComanda(button.dataset.pedidoId);
        } else if (button.dataset.action === 'compartilhar-mapa') {
            await compartilharLocalizacao(button);
        }
    });
});

const activeOrderFilters = document.getElementById('activeOrderFilters');
const activeOrderFiltersToggle = document.getElementById('activeOrderFiltersToggle');
const quickOrderFilters = document.getElementById('quickOrderFilters');
function atualizarFiltrosRapidos() {
    const status = document.getElementById('activeOrderStatusFilter')?.value || 'todos';
    quickOrderFilters?.querySelectorAll('[data-quick-status]').forEach(button => {
        const selected = button.dataset.quickStatus === status;
        button.setAttribute('aria-pressed', String(selected));
        button.classList.toggle('is-active', selected);
    });
}
quickOrderFilters?.addEventListener('click', event => {
    const button = event.target.closest('[data-quick-status]');
    const statusFilter = document.getElementById('activeOrderStatusFilter');
    if (!button || !statusFilter) return;
    statusFilter.value = button.dataset.quickStatus;
    atualizarFiltrosRapidos();
    renderizarPedidos();
});
atualizarFiltrosRapidos();
activeOrderFiltersToggle?.addEventListener('click', () => {
    const mostrarFiltros = activeOrderFilters.hidden;
    activeOrderFilters.hidden = !mostrarFiltros;
    activeOrderFiltersToggle.setAttribute('aria-expanded', String(mostrarFiltros));
    activeOrderFiltersToggle.textContent = mostrarFiltros ? 'Ocultar filtros' : 'Filtrar';
});
activeOrderFilters?.addEventListener('input', (event) => {
    if (event.target.id === 'activeOrderSearch') renderizarPedidos();
});
activeOrderFilters?.addEventListener('change', (event) => {
    if (['activeOrderTypeFilter', 'activeOrderStatusFilter'].includes(event.target.id)) {
        atualizarFiltrosRapidos();
        renderizarPedidos();
    }
});
document.getElementById('clearActiveOrderFilters')?.addEventListener('click', () => {
    document.getElementById('activeOrderSearch').value = '';
    document.getElementById('activeOrderTypeFilter').value = 'todos';
    document.getElementById('activeOrderStatusFilter').value = 'todos';
    atualizarFiltrosRapidos();
    renderizarPedidos();
});

const containerComandas = document.getElementById('lista-comandas');
containerComandas?.addEventListener('change', (event) => {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    if (event.target.matches('.command-flavor-mode')) {
        atualizarVisibilidadeSegundoSabor(form);
        atualizarPreviaPrecoComanda(form);
        return;
    }

    if (event.target.matches('.command-size')) {
        const produto = obterProdutoSelecionadoComanda(form);
        atualizarOpcoesBorda(form, produto);
        atualizarOpcoesAdicionais(form, produto);
        atualizarOpcoesSabores(form, produto);
        atualizarPersonalizacaoComanda(form, produto);
        atualizarPreviaPrecoComanda(form);
        return;
    }

    const selectProduto = event.target.closest('select[name="produto"]');
    if (selectProduto) {
        const searchField = form.querySelector('.command-product-search');
        if (searchField) {
            searchField.value = '';
            atualizarBuscaCatalogoComanda(form, '');
        }
        atualizarOpcoesTamanhoComanda(form, selectProduto.value);
        const produto = obterProdutoSelecionadoComanda(form);
        atualizarOpcoesBorda(form, produto);
        atualizarOpcoesAdicionais(form, produto);
        atualizarOpcoesSabores(form, produto);
        atualizarPersonalizacaoComanda(form, produto);
    }
    atualizarPreviaPrecoComanda(form);
});
containerComandas?.addEventListener('input', (event) => {
    const form = event.target.closest('form[data-command-draft-key]');
    if (!form) return;
    if (event.target.matches('.command-product-search')) {
        atualizarBuscaCatalogoComanda(form, event.target.value);
        return;
    }
    atualizarPreviaPrecoComanda(form);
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

/**
 * Executa a rotina da função atualizarFiltroDataHistorico, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarFiltroDataHistorico() {
    renderizarPedidos();
    renderizarHistoricoComandas();
}

const historyFiltersToggle = document.getElementById('historyFiltersToggle');
const historyDateFilters = document.querySelectorAll('.history-date-filters');
historyFiltersToggle?.addEventListener('click', () => {
    const mostrarFiltros = historyFiltersToggle.getAttribute('aria-expanded') !== 'true';
    historyDateFilters.forEach(filtros => {
        filtros.hidden = !mostrarFiltros;
    });
    historyFiltersToggle.setAttribute('aria-expanded', String(mostrarFiltros));
    historyFiltersToggle.textContent = mostrarFiltros ? 'Ocultar filtros' : 'Filtrar';
});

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
window.setInterval(atualizarTemposEspera, 60_000);

/**
 * Executa a rotina da função sincronizarDataPadraoHistorico, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função escaparHtml, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function escaparHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, caractere => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[caractere]);
}

/**
 * Executa a rotina da função obterDataPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} timestamp Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função formatarMoeda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function formatarMoeda(valor) {
    const numero = Number(valor);
    return (Number.isFinite(numero) ? numero : 0).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

/**
 * Executa a rotina da função detalhesCupomHtml, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function detalhesCupomHtml(pedido) {
    const cupom = typeof pedido?.cupom === 'string' ? pedido.cupom.trim() : '';
    const desconto = Number(pedido?.desconto);
    const cupomHtml = cupom
        ? `<div class="linha-resumo"><span>Cupom:</span><strong>${escaparHtml(cupom)}</strong></div>`
        : '';
    const descontoHtml = Number.isFinite(desconto) && desconto > 0
        ? `<div class="linha-resumo"><span>Desconto:</span><strong>- R$ ${formatarMoeda(desconto)}</strong></div>`
        : '';
    return cupomHtml + descontoHtml;
}

/**
 * Executa a rotina da função dataAtualRecife, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} timestamp Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função diaCaixaFechado, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} data Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function diaCaixaFechado(data = dataAtualRecife()) {
    const caixa = ultimosCaixas?.[data];
    return Boolean(caixa?.fechadoEm && caixa.emEdicao !== true);
}

/**
 * Executa a rotina da função caixaEmEdicao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} data Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function caixaEmEdicao(data) {
    return ultimosCaixas?.[data]?.emEdicao === true;
}

/**
 * Executa a rotina da função pagamentoComandaArquivado, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesaKey Dado utilizado pela função.
 * @param {unknown} sessao Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função pagamentoPedidoArquivado, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedidoKey Dado utilizado pela função.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função obterPagamentosDoDia, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} data Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função renderizarCaixa, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função mostrarFeedbackCaixa, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} erro Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function mostrarFeedbackCaixa(mensagem, erro = false) {
    const feedback = document.getElementById('cashFeedback');
    if (!feedback) return;
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

/**
 * Executa a rotina da função registrarPagamentoPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função registrarPagamentoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função corrigirPagamentoPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função corrigirPagamentoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função mostrarFeedbackHistorico, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} erro Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function mostrarFeedbackHistorico(mensagem, erro = false) {
    const feedback = document.getElementById('commandHistoryFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

/**
 * Executa a rotina da função fecharCaixaDoDia, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
    if (!await confirmarAcao(confirmacao, {
        titulo: editando ? 'Atualizar fechamento do caixa?' : 'Fechar caixa?',
        textoConfirmar: editando ? 'Salvar fechamento' : 'Fechar caixa'
    })) return;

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

/**
 * Executa a rotina da função reabrirCaixaDoDia, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
    if (!await confirmarAcao(
        `Reabrir o caixa de ${data} para lançar pagamentos pendentes? O fechamento atual ficará preservado no histórico e será necessário fechar novamente.`,
        { titulo: 'Reabrir caixa?', textoConfirmar: 'Reabrir caixa', tom: 'warning' }
    )) return;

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

/**
 * Executa a rotina da função renderizarPedidos, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderizarPedidos() {
    const container = document.getElementById(filtroAtual === 'historico' ? 'lista-pedidos-historico' : 'lista-pedidos');
    if (!container) return;

    if (!ultimosDadosRecebidos || typeof ultimosDadosRecebidos !== 'object') {
        container.innerHTML = `<div class="col-12 text-center text-muted py-5"><h4>Nenhum pedido no momento.</h4></div>`;
        return;
    }
    const openOrderSections = new Set(
        Array.from(container.querySelectorAll('details[data-order-section][open]'))
            .map(details => `${details.dataset.orderKey}:${details.dataset.orderSection}`)
    );

    const activeOrderSearch = normalizarTextoBusca(document.getElementById('activeOrderSearch')?.value || '');
    const activeOrderType = document.getElementById('activeOrderTypeFilter')?.value || 'todos';
    const activeOrderStatus = document.getElementById('activeOrderStatusFilter')?.value || 'todos';
    const pedidosExibidos = Object.entries(ultimosDadosRecebidos).filter(([key, pedido]) => {
        if (!pedido || typeof pedido !== 'object') return false;

        const status = pedido.status || 'Recebido';
        const isConcluido = pedidoConcluido(status);
        if (filtroAtual === 'ativos' && isConcluido) return false;
        if (filtroAtual === 'historico' && !isConcluido) return false;

        if (filtroAtual === 'historico' && (dataInicial || dataFinal)) {
            const dataPedido = obterDataPedido(pedido.concluidoEm || pedido.timestamp);
            if (!dataPedido ||
                (dataInicial && dataPedido.filtro < dataInicial) ||
                (dataFinal && dataPedido.filtro > dataFinal)) return false;
        }

        if (filtroAtual === 'ativos') {
            if (activeOrderType !== 'todos' && pedido.entrega !== activeOrderType) return false;
            if (activeOrderStatus !== 'todos' && status !== activeOrderStatus) return false;
            if (activeOrderSearch) {
                const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
                const textoBusca = normalizarTextoBusca([
                    key,
                    pedido.id,
                    pedido.cliente,
                    pedido.entrega,
                    pedido.mesa,
                    pedido.endereco,
                    pedido.contato,
                    String(pedido.contato || '').replace(/\D/g, ''),
                    status,
                    ...itens.flatMap(item => [item?.nome, item?.observacao, item?.note])
                ].join(' '));
                if (!textoBusca.includes(activeOrderSearch)) return false;
            }
        }
        return true;
    });

    if (filtroAtual === 'ativos') {
        pedidosExibidos.sort(([idA, pedidoA], [idB, pedidoB]) => {
            const prioridadeA = (pedidoA.status || 'Recebido') === 'Recebido' ? 0 : 1;
            const prioridadeB = (pedidoB.status || 'Recebido') === 'Recebido' ? 0 : 1;
            const timestampA = obterTimestampPedido(pedidoA);
            const timestampB = obterTimestampPedido(pedidoB);
            return (Number.isFinite(timestampA) ? timestampA : Number.POSITIVE_INFINITY) -
                (Number.isFinite(timestampB) ? timestampB : Number.POSITIVE_INFINITY) ||
                prioridadeA - prioridadeB ||
                idA.localeCompare(idB);
        });
    }

    const opcoesCatalogo = catalogoCardapio.map(produto =>
        `<option value="${escaparHtml(produto.chave)}">${escaparHtml(produto.nome)} — R$ ${formatarMoeda(produto.preco)}</option>`
    ).join('');

    container.innerHTML = pedidosExibidos.map(([key, pedido]) => {
        const status = pedido.status || "Recebido";
        const isConcluido = pedidoConcluido(status);
        const dataPedido = obterDataPedido(isConcluido ? (pedido.concluidoEm || pedido.timestamp) : pedido.timestamp);
        const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
        const itensHtml = itens.map(item =>
            `<li>${escaparHtml(item.nome)} (x${escaparHtml(item.quantidade)})${detalhesItemHtml(item)}</li>`
        ).join('');

        let badgeClass = "bg-warning text-dark";
        if (status === "Em preparação") badgeClass = "bg-info text-dark";
        else if (status === "Pronto / Retirada") badgeClass = "bg-primary";
        else if (status === "Saiu para entrega" || status === "Pronto / Consumir no local") badgeClass = "bg-success";
        else if (status === "Cancelado") badgeClass = "bg-danger";

        const numeroMesa = String(pedido.mesa || '').trim();
        const pedidoDeMesa = pedido.entrega === 'Consumir no local' && Boolean(numeroMesa);
        const jaIncluidoNaComanda = pedidoDeMesa && pedidoJaIncluido(key, pedido);
        const pedidoEncerrado = pedidoDeMesa && isConcluido && !jaIncluidoNaComanda;
        const proximaAcao = {
            Delivery: {
                Recebido: { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Iniciar preparo' },
                'Em preparação': { status: 'Saiu para entrega', classe: 'btn-success', texto: '🛵 Saiu para entrega' }
            },
            Retirada: {
                Recebido: { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Iniciar preparo' },
                'Em preparação': { status: 'Pronto / Retirada', classe: 'btn-primary', texto: '🔔 Avisar: pronto para viagem' }
            },
            'Consumir no local': {
                Recebido: { status: 'Em preparação', classe: 'btn-info', texto: '👨‍🍳 Iniciar preparo' },
                'Em preparação': { status: 'Pronto / Consumir no local', classe: 'btn-warning', texto: '🔔 Avisar: mesa pronta' }
            }
        }[pedido.entrega]?.[status];
        const atualizandoStatus = pedidosComStatusEmAtualizacao.has(key);
        const botaoProximaAcaoHtml = proximaAcao
            ? `<button class="btn btn-sm ${proximaAcao.classe} w-100 fw-bold" type="button" data-action="status" data-pedido-id="${escaparHtml(key)}" data-status="${escaparHtml(proximaAcao.status)}" ${atualizandoStatus ? 'disabled' : ''}>${atualizandoStatus ? 'Atualizando...' : proximaAcao.texto}</button>`
            : '';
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
                ? '<p class="small text-muted mt-3 mb-0">Pedido pago: não é possível adicionar produtos.</p>'
                : catalogoCardapio.length
                    ? `<details class="order-add-product" data-order-section="add" data-order-key="${escaparHtml(key)}">
                            <summary>Adicionar produto ao pedido</summary>
                            <form class="command-add-form" data-action="adicionar-item-pedido" data-pedido-id="${escaparHtml(key)}">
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
                            </form>
                        </details>`
                    : `<details class="order-add-product" data-order-section="add" data-order-key="${escaparHtml(key)}">
                            <summary>Adicionar produto ao pedido</summary>
                            <p class="small text-muted mb-0">Carregando o cardápio para adicionar produtos...</p>
                        </details>`;
        const destino = pedidoDeMesa
            ? `Mesa ${numeroMesa}`
            : pedido.entrega === 'Retirada'
                ? 'Para viagem / retirada'
                : pedido.entrega === 'Delivery'
                    ? 'Entrega'
                    : pedido.entrega || 'Destino não informado';
        const contato = String(pedido.contato || '').trim();
        const telefone = contato.replace(/[^\d+]/g, '');
        const telefoneWhatsAppDigitos = contato.replace(/\D/g, '');
        const telefoneWhatsApp = telefoneWhatsAppDigitos.length >= 12 && telefoneWhatsAppDigitos.length <= 15
            ? telefoneWhatsAppDigitos
            : telefoneWhatsAppDigitos.length === 10 || telefoneWhatsAppDigitos.length === 11
                ? `55${telefoneWhatsAppDigitos}`
                : '';
        const contatoHtml = telefone
            ? `<a href="tel:${escaparHtml(telefone)}">${escaparHtml(contato)}</a>${telefoneWhatsApp
                ? ` <a class="btn btn-success btn-sm ms-2" href="https://wa.me/${telefoneWhatsApp}?text=${encodeURIComponent(`Olá, ${pedido.cliente || 'cliente'}! Recebemos seu pedido ${pedido.id || ''}. Podemos confirmar os detalhes?`)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`
                : ''}`
            : '<span class="text-muted">Não informado</span>';
        const endereco = String(pedido.endereco || '').trim();
        const enderecoHtml = endereco && pedido.entrega === 'Delivery'
            ? `<a href="${escaparHtml(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco)}`)}" target="_blank" rel="noopener noreferrer">${escaparHtml(endereco)}</a>`
            : '<span class="text-muted">Não informado</span>';
        const enderecoLinhaHtml = pedido.entrega === 'Delivery'
            ? `<p><strong>Endereço:</strong> ${enderecoHtml}</p>`
            : '';
        const referencia = String(pedido.referencia || '').trim();
        const referenciaLinhaHtml = pedido.entrega === 'Delivery' && referencia
            ? `<p><strong>Referência:</strong> ${escaparHtml(referencia)}</p>`
            : '';
            const zonaEntrega = String(pedido.zonaEntrega || '').trim();
        const zonaLinhaHtml = pedido.entrega === 'Delivery' && zonaEntrega
            ? `<p><strong>Zona:</strong> ${escaparHtml(zonaEntrega)}</p>`
            : '';
        const linkMapaLinhaHtml = pedido.entrega === 'Delivery' && pedido.localizacaoMaps
            ? `<div class="d-flex flex-wrap gap-2 mb-2">
            <a class="btn btn-sm btn-outline-primary" href="${escaparHtml(pedido.localizacaoMaps)}" target="_blank" rel="noopener noreferrer">Abrir localização no Maps</a>
            <button class="btn btn-sm btn-outline-success" type="button" data-action="compartilhar-mapa" data-url="${escaparHtml(pedido.localizacaoMaps)}" data-pedido="${escaparHtml(pedido.id || '')}" data-endereco="${escaparHtml(pedido.endereco || '')}">Compartilhar</button>
            </div>`
            : '';
        const trocoPara = Number(pedido.trocoPara);
        const trocoLinhaHtml = Number.isFinite(trocoPara) && trocoPara > 0
            ? `<p class="small fw-bold text-dark mb-2"><strong>Troco p/:</strong> R$ ${formatarMoeda(trocoPara)} (Devolver: R$ ${formatarMoeda(Math.max(0, trocoPara - Number(pedido.total || 0)))})</p>`
            : '';
        const timestamp = obterTimestampPedido(pedido);
        const esperaHtml = filtroAtual === 'ativos' && Number.isFinite(timestamp)
            ? `<span class="order-wait-time ${classeTempoEspera(timestamp)}" data-order-timestamp="${escaparHtml(timestamp)}">${formatarTempoEspera(timestamp)}</span>`
            : '';
        const pedidoNovo = filtroAtual === 'ativos' && idsPedidosNovos.has(key);
        const classePedidoNovo = pedidoNovo ? ' order-card-new' : '';
        const cardHtml = `
            <div class="col-12 col-md-6 col-xl-4 mb-4">
                <article class="card order-card shadow-sm h-100 border-0${classePedidoNovo}">
                    <header class="card-header order-card-header bg-dark text-white">
                        <div class="order-card-title">
                            <h5 class="mb-0">Pedido ${escaparHtml(pedido.id || `#${key}`)}</h5>
                            ${esperaHtml}
                        </div>
                        <div class="order-card-badges">
                            ${pedidoNovo ? '<span class="badge text-bg-danger">Novo</span>' : ''}
                            <span class="badge ${badgeClass}">${escaparHtml(status)}</span>
                        </div>
                    </header>
                    <div class="card-body">
                        <h6 class="fw-bold text-danger">${escaparHtml(pedido.cliente || 'Cliente não informado')}</h6>
                        <p class="order-destination"><strong>Destino:</strong> ${escaparHtml(destino)}</p>
                        <details class="order-details" data-order-section="info" data-order-key="${escaparHtml(key)}">
                            <summary>Contato, entrega e pagamento</summary>
                            <div class="order-details-content">
                                <div class="order-contact-details">
                                    <p><strong>Contato:</strong> ${contatoHtml}</p>
                                    ${enderecoLinhaHtml}
                                    ${referenciaLinhaHtml}
                                    ${zonaLinhaHtml}
                                    ${linkMapaLinhaHtml}
                                </div>
                                <p class="small text-muted mb-0"><strong>Pagamento:</strong> ${escaparHtml(pedido.pagamento || 'Não informado')}</p>
                                ${trocoLinhaHtml}
                                <p class="small text-muted mb-0"><strong>Pedido recebido:</strong> ${dataPedido ? escaparHtml(dataPedido.exibicao) : 'Data não informada'}</p>
                            </div>
                        </details>

                        <hr class="my-2">
                        <p class="small fw-bold mb-1">Itens:</p>
                        <ul class="small ps-3 text-secondary mb-3">
                            ${itensHtml || '<li>Itens não informados.</li>'}
                        </ul>
                        ${detalhesCupomHtml(pedido)}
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
                            ${botaoProximaAcaoHtml}
                            <button class="btn btn-sm btn-outline-danger w-100 fw-bold" type="button" data-action="status" data-pedido-id="${escaparHtml(key)}" data-status="Cancelado" ${atualizandoStatus ? 'disabled' : ''}>Cancelar pedido</button>
                        ` : ''}
                    </div>
                </article>
            </div>
        `;
        return cardHtml;
    }).join('');
    container.querySelectorAll('details[data-order-section]').forEach(details => {
        details.open = openOrderSections.has(`${details.dataset.orderKey}:${details.dataset.orderSection}`);
    });

    if (pedidosExibidos.length === 0) {
        const filtrosAtivos = filtroAtual === 'ativos' &&
            (activeOrderSearch || activeOrderType !== 'todos' || activeOrderStatus !== 'todos');
        container.innerHTML = filtrosAtivos
            ? '<div class="col-12 text-center text-muted py-5"><h4>Nenhum pedido corresponde à busca ou aos filtros.</h4><p>Tente alterar os filtros ou limpar a busca.</p></div>'
            : `<div class="col-12 text-center text-muted py-5"><h4>Nenhum pedido encontrado nesta aba.</h4></div>`;
    }
    if (filtroAtual === 'ativos') {
        const totalAtivos = Object.values(ultimosDadosRecebidos)
            .filter(pedido => pedido && typeof pedido === 'object' && !pedidoConcluido(pedido.status || 'Recebido'))
            .length;
        const resumo = document.getElementById('activeOrderFilterSummary');
        if (resumo) resumo.textContent = `Exibindo ${pedidosExibidos.length} de ${totalAtivos} pedidos ativos.`;
    }
    atualizarTemposEspera();
}

/**
 * Executa a rotina da função normalizarTextoBusca, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function normalizarTextoBusca(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('pt-BR')
        .trim();
}

/**
 * Executa a rotina da função minutosDeEspera, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} timestamp Dado utilizado pela função.
 * @param {unknown} agora Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function minutosDeEspera(timestamp, agora = Date.now()) {
    return Math.max(0, Math.floor((agora - Number(timestamp)) / 60000));
}

/**
 * Executa a rotina da função obterTimestampPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterTimestampPedido(pedido) {
    if (pedido.timestamp === null || pedido.timestamp === undefined || pedido.timestamp === '') return Number.NaN;
    const timestamp = Number(pedido.timestamp);
    return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

/**
 * Executa a rotina da função formatarTempoEspera, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} timestamp Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function formatarTempoEspera(timestamp) {
    const minutos = minutosDeEspera(timestamp);
    if (minutos < 1) return 'Agora';
    if (minutos < 60) return `Há ${minutos} min`;
    const horas = Math.floor(minutos / 60);
    const minutosRestantes = minutos % 60;
    return minutosRestantes ? `Há ${horas} h ${minutosRestantes} min` : `Há ${horas} h`;
}

/**
 * Executa a rotina da função classeTempoEspera, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} timestamp Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function classeTempoEspera(timestamp) {
    const minutos = minutosDeEspera(timestamp);
    if (minutos >= 30) return 'is-late';
    if (minutos >= 15) return 'is-warning';
    return '';
}

/**
 * Executa a rotina da função atualizarTemposEspera, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarTemposEspera() {
    document.querySelectorAll('.order-wait-time[data-order-timestamp]').forEach(elemento => {
        const timestamp = Number(elemento.dataset.orderTimestamp);
        if (!Number.isFinite(timestamp)) return;
        const classe = classeTempoEspera(timestamp);
        const tempo = formatarTempoEspera(timestamp);
        elemento.textContent = classe === 'is-late' ? `Atenção: ${tempo}` : classe === 'is-warning' ? `Espera: ${tempo}` : tempo;
        elemento.classList.toggle('is-warning', classe === 'is-warning');
        elemento.classList.toggle('is-late', classe === 'is-late');
        const card = elemento.closest('.order-card');
        card?.classList.toggle('order-wait-warning', classe === 'is-warning');
        card?.classList.toggle('order-wait-late', classe === 'is-late');
    });
}

/**
 * Executa a rotina da função definirRetornoComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} erro Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function definirRetornoComanda(mensagem, erro = false) {
    const feedback = document.getElementById('commandActionFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

/**
 * Executa a rotina da função definirRetornoPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} erro Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function definirRetornoPedido(mensagem, erro = false) {
    const feedback = document.getElementById('orderActionFeedback');
    feedback.textContent = mensagem;
    feedback.classList.toggle('is-error', erro);
    feedback.hidden = false;
}

/**
 * Executa a rotina da função valorTotalItens, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} itens Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function valorTotalItens(itens) {
    return itens.reduce((total, item) => total + Number(item.preco) * Number(item.quantidade), 0);
}

/**
 * Executa a rotina da função atualizarVisibilidadeSegundoSabor, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarVisibilidadeSegundoSabor(form) {
    const modo = form.elements.quantidadeSabores;
    const segundoSabor = form.elements.segundoSabor;
    const campoSegundoSabor = form.querySelector('.command-second-flavor-field');
    if (!modo || !segundoSabor || !campoSegundoSabor) return;

    const meioAMeio = modo.value === '2';
    campoSegundoSabor.hidden = !meioAMeio;
    segundoSabor.required = meioAMeio;
}

/**
 * Executa a rotina da função atualizarOpcoesSabores, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarOpcoesSabores(form, produto) {
    const campoModo = form.querySelector('.command-flavor-mode-field');
    const modo = form.elements.quantidadeSabores;
    const segundoSabor = form.elements.segundoSabor;
    const campoSegundoSabor = form.querySelector('.command-second-flavor-field');
    if (!campoModo || !modo || !segundoSabor || !campoSegundoSabor) return;

    const saboresDisponiveis = produto?.ehPizza && produto.tamanho
        ? catalogoCardapio.filter(opcao =>
            opcao.ehPizza &&
            opcao.tamanho === produto.tamanho &&
            opcao.sabor &&
            opcao.sabor !== produto.sabor
        )
        : [];
    const opcaoMeioAMeio = modo.querySelector('option[value="2"]');
    opcaoMeioAMeio.disabled = saboresDisponiveis.length === 0;
    campoModo.hidden = !produto?.ehPizza;
    modo.value = '1';
    segundoSabor.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = saboresDisponiveis.length
        ? 'Selecione o segundo sabor...'
        : 'Não há outro sabor disponível para este tamanho';
    placeholder.disabled = true;
    placeholder.selected = true;
    segundoSabor.appendChild(placeholder);

    saboresDisponiveis.forEach(sabor => {
        const option = document.createElement('option');
        option.value = sabor.chave;
        option.textContent = `${sabor.sabor} — R$ ${formatarMoeda(sabor.preco)}`;
        segundoSabor.appendChild(option);
    });
    atualizarVisibilidadeSegundoSabor(form);
}

/**
 * Executa a rotina da função obterSelecaoSaboresComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterSelecaoSaboresComanda(form, produto) {
    if (!produto.ehPizza) return { nome: produto.nome, preco: produto.preco };

    const modo = form.elements.quantidadeSabores?.value || '1';
    if (modo === '1') return { nome: produto.nome, preco: produto.preco };
    if (modo !== '2') return null;

    const segundoSabor = catalogoCardapio.find(item => item.chave === form.elements.segundoSabor?.value);
    if (!segundoSabor?.ehPizza ||
        !segundoSabor.tamanho ||
        segundoSabor.tamanho !== produto.tamanho ||
        segundoSabor.sabor === produto.sabor) return null;

    return {
        nome: `1/2 ${produto.sabor} + 1/2 ${segundoSabor.sabor} (${produto.tamanho})`,
        preco: Math.max(produto.preco, segundoSabor.preco)
    };
}

/**
 * Executa a rotina da função atualizarOpcoesBorda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função atualizarOpcoesAdicionais, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarOpcoesAdicionais(form, produto) {
    const fieldset = form.querySelector('.command-add-extras');
    const container = fieldset?.querySelector('.command-add-extra-options');
    if (!fieldset || !container) return;

    const adicionais = Array.isArray(produto?.adicionais) ? produto.adicionais : [];
    container.replaceChildren();
    if (!produto || adicionais.length === 0) {
        fieldset.hidden = true;
        return;
    }

    adicionais.forEach((adicional, index) => {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'adicionais';
        checkbox.value = String(index);
        label.append(
            checkbox,
            document.createTextNode(` ${adicional.nome} (+ R$ ${formatarMoeda(adicional.preco)})`)
        );
        container.appendChild(label);
    });
    fieldset.hidden = false;
}

/**
 * Executa a rotina da função obterAdicionaisSelecionados, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @param {unknown} produto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterAdicionaisSelecionados(form, produto) {
    const adicionais = Array.isArray(produto.adicionais) ? produto.adicionais : [];
    const indices = Array.from(form.querySelectorAll('input[name="adicionais"]:checked'), input => Number(input.value));
    if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= adicionais.length)) return null;
    return indices.map(index => adicionais[index]);
}

/**
 * Executa a rotina da função adicionarProdutoAoPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função normalizarMesaAtual, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valorAtual Dado utilizado pela função.
 * @param {unknown} mesa Dado utilizado pela função.
 * @param {unknown} novaSessaoId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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

/**
 * Executa a rotina da função incorporarPedidoNaComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedidoKey Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
            const novosItens = itensOriginais.map((item, index) => {
                const adicionais = normalizarAdicionais(item.adicionais);
                const observacao = String(item.observacao || item.note || '').trim();
                return {
                    id: `${pedidoKey}-${index}`,
                    nome: String(item.nome || 'Item'),
                    preco: Number(item.preco) || 0,
                    quantidade: Math.max(1, Number(item.quantidade) || 1),
                    ...(adicionais.length ? { adicionais } : {}),
                    ...(observacao ? { observacao } : {}),
                    pedidoId: pedido.id || pedidoKey
                };
            });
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

/**
 * Executa a rotina da função lancarPedidoInicialMesa, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function lancarPedidoInicialMesa(form) {
    const mesa = String(form.elements.mesa.value || '').trim();
    const produto = obterProdutoSelecionadoComanda(form);
    const selecaoSabores = produto ? obterSelecaoSaboresComanda(form, produto) : null;
    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);
    const adicionais = produto ? obterAdicionaisSelecionados(form, produto) : null;
    const observacao = String(form.elements.observacao.value || '').trim();

    if (!auth.currentUser || !mesa || mesa.length > 12 || !produto ||
        !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 ||
        !Number.isFinite(adicionalBorda) || adicionalBorda < 0 ||
        (!produto.bordas.some(opcao => opcao.adicional === adicionalBorda) && adicionalBorda !== 0) ||
        !selecaoSabores ||
        adicionais === null || observacao.length > 180) {
        definirRetornoComanda('Confira a mesa, o produto, os sabores, a quantidade, os adicionais e a observação.', true);
        return;
    }

    const bordaEscolhida = produto.bordas.find(opcao => opcao.adicional === adicionalBorda);
    const nomeItem = adicionalBorda && bordaEscolhida
        ? `${selecaoSabores.nome} — borda ${bordaEscolhida.nome}`
        : selecaoSabores.nome;
    const precoItem = selecaoSabores.preco + adicionalBorda + adicionais.reduce((total, adicional) => total + adicional.preco, 0);
    if (!Number.isFinite(precoItem) || precoItem <= 0 || precoItem > 50000 || precoItem * quantidade > 1000000) {
        definirRetornoComanda('O preço ou o total do item está fora do limite permitido.', true);
        return;
    }
    const detalhesItem = {
        ...(adicionais.length ? { adicionais } : {}),
        ...(observacao ? { observacao } : {})
    };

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
                ...detalhesItem,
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
                        itens: [{ nome: nomeItem, preco: precoItem, quantidade, ...detalhesItem }],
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

        limparFormularioComanda(form);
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

/**
 * Executa a rotina da função adicionarItemCardapioNaComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} form Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function adicionarItemCardapioNaComanda(form) {
    const mesaKey = form.dataset.mesaKey;
    const sessao = obterComandaAberta(mesaKey);
    const produto = obterProdutoSelecionadoComanda(form);
    const selecaoSabores = produto ? obterSelecaoSaboresComanda(form, produto) : null;
    const quantidade = Number(form.elements.quantidade.value);
    const adicionalBorda = Number(form.elements.borda.value || 0);
    const adicionais = produto ? obterAdicionaisSelecionados(form, produto) : null;
    const observacao = String(form.elements.observacao.value || '').trim();

    if (!sessao || !produto || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99 ||
        !Number.isFinite(adicionalBorda) || adicionalBorda < 0 ||
        (!produto.bordas.some(opcao => opcao.adicional === adicionalBorda) && adicionalBorda !== 0) ||
        !selecaoSabores ||
        adicionais === null || observacao.length > 180) {
        definirRetornoComanda('Confira o produto, os sabores, a quantidade, os adicionais e a observação.', true);
        return;
    }

    const bordaEscolhida = produto.bordas.find(opcao => opcao.adicional === adicionalBorda);
    const nomeItem = adicionalBorda && bordaEscolhida
        ? `${selecaoSabores.nome} — borda ${bordaEscolhida.nome}`
        : selecaoSabores.nome;
    const precoItem = selecaoSabores.preco + adicionalBorda + adicionais.reduce((total, adicional) => total + adicional.preco, 0);
    if (!Number.isFinite(precoItem) || precoItem <= 0 || precoItem > 50000 || precoItem * quantidade > 1000000) {
        definirRetornoComanda('O preço ou o total do item está fora do limite permitido.', true);
        return;
    }
    const detalhesItem = {
        ...(adicionais.length ? { adicionais } : {}),
        ...(observacao ? { observacao } : {})
    };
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
                ...detalhesItem,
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
                        itens: [{ nome: nomeItem, preco: precoItem, quantidade, ...detalhesItem }],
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
        limparFormularioComanda(form);
        definirRetornoComanda(produto.ehPizza
            ? `${nomeItem} adicionado à comanda da mesa ${sessao.mesa} e enviado para produção.`
            : `${nomeItem} adicionado à comanda da mesa ${sessao.mesa}.`);
    } catch (error) {
        console.error('Erro ao adicionar item à comanda:', error);
        definirRetornoComanda('Não foi possível adicionar o item. Verifique a conexão e tente novamente.', true);
    }
}

/**
 * Executa a rotina da função obterComandaAberta, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesaKey Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterComandaAberta(mesaKey) {
    const dadosMesa = ultimasComandas?.[mesaKey];
    const sessao = dadosMesa?.ativaId ? dadosMesa.sessoes?.[dadosMesa.ativaId] : null;
    return sessao?.status === 'aberta' ? sessao : null;
}

/**
 * Executa a rotina da função fecharComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesaKey Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function fecharComanda(mesaKey) {
    const sessao = obterComandaAberta(mesaKey);
    if (!sessao) {
        definirRetornoComanda('Esta comanda já foi encerrada.', true);
        return;
    }
    if (!await confirmarAcao(
        `Fechar a comanda da mesa ${sessao.mesa}? Ela ficará disponível no histórico.`,
        { titulo: 'Fechar comanda?', textoConfirmar: 'Fechar comanda', tom: 'warning' }
    )) return;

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

/**
 * Executa a rotina da função excluirComandaFechada, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesaKey Dado utilizado pela função.
 * @param {unknown} sessaoId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
    if (!await confirmarAcao(
        `Apagar a comanda fechada da mesa ${sessao.mesa}, no valor de R$ ${formatarMoeda(sessao.total)}?${avisoPagamento} Esta ação não pode ser desfeita.`,
        { titulo: 'Apagar comanda?', textoConfirmar: 'Apagar comanda', tom: 'danger' }
    )) return;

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

/**
 * Executa a rotina da função imprimirComandaMesa, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mesaKey Dado utilizado pela função.
 * @param {unknown} sessaoId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function imprimirComandaMesa(mesaKey, sessaoId = null) {
    const sessao = sessaoId
        ? ultimasComandas?.[mesaKey]?.sessoes?.[sessaoId]
        : obterComandaAberta(mesaKey);
    if (!sessao) {
        definirRetornoComanda('A comanda não foi encontrada. Atualize o painel e tente novamente.', true);
        return;
    }

    abrirDialogoMetodoImpressao({
        tipoImpressao: 'comandaMesa',
        mesa: sessao.mesa,
        timestamp: sessao.criadaEm,
        fechadaEm: sessao.fechadaEm,
        itens: Array.isArray(sessao.itens) ? sessao.itens : [],
        total: Number(sessao.total) || 0,
        pagamento: sessao.pagamentoConfirmado
            ? sessao.formaPagamentoReal || 'Confirmado'
            : 'Pendente'
    });
}

/**
 * Executa a rotina da função pedidoConcluido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} status Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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
    if (['Pronto / Retirada', 'Pronto / Consumir no local'].includes(novoStatus)) {
        const alertaId = push(ref(db, `pedidos/${idPedido}/alertaPronto`)).key;
        if (!alertaId) {
            console.error('Não foi possível gerar o identificador do alerta de pedido pronto.');
            mostrarAviso('Não foi possível preparar o aviso para os outros painéis. Tente novamente.', 'error');
            return Promise.resolve(false);
        }
        atualizacoes[`pedidos/${idPedido}/alertaPronto`] = {
            id: alertaId,
            origem: kitchenInstanceId,
            status: novoStatus,
            enviadoEm: Date.now()
        };
    }
    return update(ref(db), atualizacoes)
        .then(() => true)
        .catch((error) => {
            console.error('Erro ao atualizar status do pedido:', error);
            definirRetornoPedido('Não foi possível atualizar o status do pedido. Verifique a conexão e tente novamente.', true);
            return false;
        });
};

/**
 * Executa a rotina da função excluirPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} idPedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function excluirPedido(idPedido) {
    const pedido = ultimosDadosRecebidos?.[idPedido];
    if (!pedido) {
        mostrarAviso('Este pedido não foi encontrado. Atualize a tela e tente novamente.', 'error');
        return;
    }
    if (pedido.pagamentoConfirmado === true && !pagamentoPedidoArquivado(idPedido, pedido)) {
        mostrarAviso('Para preservar o registro financeiro, feche primeiro o caixa da data desse pagamento.', 'warning');
        return;
    }

    const identificador = pedido.id || `#${idPedido}`;
    if (!await confirmarAcao(
        `Excluir o pedido ${identificador}? Esta ação não pode ser desfeita.`,
        { titulo: 'Excluir pedido?', textoConfirmar: 'Excluir pedido', tom: 'danger' }
    )) return;

    try {
        await update(ref(db), {
            [`pedidos/${idPedido}`]: null,
            [`rastreamento/${idPedido}`]: null
        });
    } catch (error) {
        console.error('Erro ao excluir pedido:', error);
        mostrarAviso('Erro ao excluir o pedido. Tente novamente.', 'error');
    }
}

/**
 * Executa a rotina da função normalizarTextoCP860, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} valor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function normalizarTextoCP860(valor) {
    let texto = String(valor ?? '').normalize('NFC');
    texto = texto
        .replace(/[\u2013\u2014\u2212]/g, '-')
        .replace(/\u00D7/g, 'x');

    let resultado = '';
    for (const caractere of texto) {
        const codigo = caractere.codePointAt(0);
        if (CP860_BYTES.has(caractere) || (codigo >= 0x20 && codigo <= 0x7E)) {
            resultado += caractere;
        } else if (/\s/.test(caractere)) {
            resultado += ' ';
        } else {
            const fallback = [...caractere.normalize('NFD').replace(/[\u0300-\u036f]/g, '')]
                .filter(letra => {
                    const ponto = letra.codePointAt(0);
                    return ponto >= 0x20 && ponto <= 0x7E;
                })
                .join('');
            resultado += fallback || '?';
        }
    }
    return resultado.replace(/\s+/g, ' ').trim();
}

/**
 * Executa a rotina da função codificarTextoCP860, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} texto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function codificarTextoCP860(texto) {
    return Uint8Array.from([...normalizarTextoCP860(texto)].map(caractere =>
        CP860_BYTES.get(caractere) ?? caractere.charCodeAt(0)
    ));
}

/**
 * Executa a rotina da função quebrarTexto32Colunas, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} texto Dado utilizado pela função.
 * @param {unknown} largura Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function quebrarTexto32Colunas(texto, largura = LARGURA_COMANDA) {
    const palavras = normalizarTextoCP860(texto).split(' ').filter(Boolean);
    const linhas = [];
    let linha = '';

    palavras.forEach(palavra => {
        while (palavra.length > largura) {
            if (linha) {
                linhas.push(linha);
                linha = '';
            }
            linhas.push(palavra.slice(0, largura));
            palavra = palavra.slice(largura);
        }

        if (!palavra) return;
        if (!linha) {
            linha = palavra;
        } else if (linha.length + palavra.length + 1 <= largura) {
            linha += ` ${palavra}`;
        } else {
            linhas.push(linha);
            linha = palavra;
        }
    });

    if (linha) linhas.push(linha);
    return linhas;
}

/**
 * Executa a rotina da função textoDetalhesItemParaImpressao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} item Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function textoDetalhesItemParaImpressao(item) {
    const nomeOriginal = String(item?.nome || 'Produto').trim();
    const tamanho = String(item?.size || item?.tamanho || '').trim();
    const borda = String(item?.crust || item?.borda || '').trim();
    const observacao = String(item?.observacao || item?.note || '').trim();
    const bordaPreco = Number(item?.bordaPreco);
    const adicionais = Array.isArray(item?.adicionais)
        ? item.adicionais.map(adicional => ({
            nome: String(typeof adicional === 'string' ? adicional : adicional?.nome || '').trim(),
            preco: Number(typeof adicional === 'string' ? Number.NaN : adicional?.preco)
        })).filter(adicional => adicional.nome)
        : [];
    const nomeComSufixo = nomeOriginal.match(/^(.*) \((.+)\)$/);
    let sufixo = '';
    let nome = nomeOriginal;
    let sufixoComDetalhes = false;
    if (nomeComSufixo) {
        sufixo = nomeComSufixo[2];
        const valoresDetalhe = [tamanho, borda, observacao, ...adicionais.map(adicional => adicional.nome)]
            .filter(Boolean);
        const temDetalhesEstruturados = valoresDetalhe.some(valor =>
            normalizarTextoCP860(sufixo).toLowerCase().includes(normalizarTextoCP860(valor).toLowerCase())
        ) || /(?:\bborda\b|\badicionais\s*:|\bobs\.?\s*:)/i.test(sufixo);
        if (temDetalhesEstruturados) {
            nome = nomeComSufixo[1];
            sufixoComDetalhes = true;
        }
    }

    const detalhes = [];
    if (tamanho) detalhes.push(`Tamanho: ${tamanho}`);
    if (borda) {
        const precoBorda = Number.isFinite(bordaPreco) && bordaPreco > 0
            ? ` (+ R$ ${formatarMoeda(bordaPreco)}/un)`
            : '';
        detalhes.push(`Borda: ${borda}${precoBorda}`);
    }

    adicionais.forEach(adicional => {
        const precoAdicional = Number.isFinite(adicional.preco) && adicional.preco >= 0
            ? ` + R$ ${formatarMoeda(adicional.preco)}/un`
            : '';
        detalhes.push(`Adic.: ${adicional.nome}${precoAdicional}`);
    });

    if (!adicionais.length && sufixoComDetalhes) {
        const trechoAdicionais = sufixo.match(/\badicionais\s*:\s*(.+)/i)?.[1];
        if (trechoAdicionais) {
            let nomesAdicionais = trechoAdicionais.trim();
            if (observacao && nomesAdicionais.endsWith(`, ${observacao}`)) {
                nomesAdicionais = nomesAdicionais.slice(0, -observacao.length - 2).trim();
            }
            if (nomesAdicionais) {
                detalhes.push(tamanho || borda || observacao
                    ? `Adic.: ${nomesAdicionais} (valor incluso no item)`
                    : `Opções: ${sufixo}`);
            }
        } else if (nome === nomeOriginal && detalhes.length === 0) {
            detalhes.push(`Opções: ${sufixo}`);
        }
    }

    if (observacao) detalhes.push(`Obs.: ${observacao}`);
    if (!detalhes.length && sufixoComDetalhes) {
        detalhes.push(`Opções: ${sufixo}`);
    }
    return { nome, detalhes };
}

/**
 * Executa a rotina da função adicionarLinhaTicket, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} linhas Dado utilizado pela função.
 * @param {unknown} texto Dado utilizado pela função.
 * @param {unknown} negrito Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function adicionarLinhaTicket(linhas, texto, negrito = false, largura = LARGURA_COMANDA) {
    quebrarTexto32Colunas(texto, largura).forEach(linha => linhas.push({ texto: linha, negrito }));
}

/**
 * Executa a rotina da função adicionarDetalheItemTicket, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} linhas Dado utilizado pela função.
 * @param {unknown} detalhe Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function adicionarDetalheItemTicket(linhas, detalhe, largura = LARGURA_COMANDA) {
    const texto = normalizarTextoCP860(detalhe);
    const larguraInterna = largura - 2;
    const valor = texto.match(/^(.*?)( \(\+ R\$ .+\/un\)| \+ R\$ .+\/un)$/);
    if (valor && valor[1].length + valor[2].length > larguraInterna) {
        quebrarTexto32Colunas(valor[1], larguraInterna).forEach(linha =>
            linhas.push({ texto: `  ${linha}`, negrito: false })
        );
        quebrarTexto32Colunas(valor[2].trim(), larguraInterna).forEach(linha =>
            linhas.push({ texto: `  ${linha.padStart(larguraInterna)}`, negrito: false })
        );
        return;
    }

    quebrarTexto32Colunas(texto, larguraInterna).forEach(linha =>
        linhas.push({ texto: `  ${linha}`, negrito: false })
    );
}

/**
 * Executa a rotina da função centralizarTexto32Colunas, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} texto Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function centralizarTexto32Colunas(texto, largura = LARGURA_COMANDA) {
    const normalizado = normalizarTextoCP860(texto).slice(0, largura);
    const espacos = Math.max(0, Math.floor((largura - normalizado.length) / 2));
    return `${' '.repeat(espacos)}${normalizado}`;
}

/**
 * Executa a rotina da função adicionarLinhaValorTicket, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} linhas Dado utilizado pela função.
 * @param {unknown} rotulo Dado utilizado pela função.
 * @param {unknown} valor Dado utilizado pela função.
 * @param {unknown} negrito Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function adicionarLinhaValorTicket(linhas, rotulo, valor, negrito = false, largura = LARGURA_COMANDA) {
    const texto = normalizarTextoCP860(`${rotulo}: ${valor}`);
    const partes = quebrarTexto32Colunas(texto, largura);
    partes.forEach((linha, indice) => linhas.push({
        texto: indice === partes.length - 1 ? linha.padStart(largura) : linha,
        negrito
    }));
}

/**
 * Executa a rotina da função obterTaxaEntregaComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @param {unknown} itens Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function obterTaxaEntregaComanda(pedido, itens) {
    const taxaSalva = Number(pedido.taxaEntrega);
    if (pedido.taxaEntrega !== undefined && pedido.taxaEntrega !== null &&
        Number.isFinite(taxaSalva) && taxaSalva >= 0) {
        return taxaSalva;
    }
    if (pedido.entrega !== 'Delivery') return 0;

    const subtotal = itens.reduce((total, item) =>
        total + Number(item?.preco) * Number(item?.quantidade), 0);
    const desconto = Number(pedido.desconto);
    const descontoValido = Number.isFinite(desconto) && desconto > 0 ? desconto : 0;
    const taxaInferida = Number(pedido.total) - subtotal + descontoValido;
    return Number.isFinite(taxaInferida) && taxaInferida >= 0
        ? Math.round(taxaInferida * 100) / 100
        : 0;
}

/**
 * Executa a rotina da função criarLinhasComanda32Colunas, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function criarLinhasComanda32Colunas(pedido, largura = LARGURA_COMANDA) {
    const adicionarLinha = (linhas, texto, negrito = false) => adicionarLinhaTicket(linhas, texto, negrito, largura);
    const adicionarDetalhe = (linhas, detalhe) => adicionarDetalheItemTicket(linhas, detalhe, largura);
    const adicionarValor = (linhas, rotulo, valor, negrito = false) => adicionarLinhaValorTicket(linhas, rotulo, valor, negrito, largura);
    const separador = '-'.repeat(largura);
    const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    const comandaMesa = pedido.tipoImpressao === 'comandaMesa';
    const linhas = [{
        texto: centralizarTexto32Colunas("MATOS'SOFT", largura),
        negrito: true
    }];
    adicionarLinha(linhas, separador);
    if (comandaMesa) {
        adicionarLinha(linhas, `Comanda: Mesa ${pedido.mesa}`);
        const abertura = obterDataPedido(pedido.timestamp);
        adicionarLinha(linhas, `Aberta: ${abertura?.exibicao || 'Nao informada'}`);
        if (pedido.fechadaEm) {
            const fechamento = obterDataPedido(pedido.fechadaEm);
            adicionarLinha(linhas, `Fechada: ${fechamento?.exibicao || 'Nao informada'}`);
        }
    } else {
        adicionarLinha(linhas, `Pedido: ${pedido.id || 'Nao informado'}`);

        const dataPedido = obterDataPedido(pedido.timestamp);
        adicionarLinha(linhas, `Data: ${dataPedido?.exibicao || 'Nao informada'}`);
        adicionarLinha(linhas, `Cliente: ${pedido.cliente || 'Nao informado'}`);
        adicionarLinha(linhas, `Telefone: ${pedido.contato || 'Nao informado'}`);
        const tipoPedido = pedido.mesa
            ? `Mesa ${pedido.mesa}`
            : pedido.entrega === 'Retirada'
                ? 'Balcao'
                : pedido.entrega || 'Nao informado';
        adicionarLinha(linhas, `Tipo: ${tipoPedido}`);
        adicionarLinha(linhas, `Endereco: ${pedido.endereco || 'Nao informado'}`);

        const referencia = String(pedido.referencia || '').trim();
        if (referencia) adicionarLinha(linhas, `Referencia: ${referencia}`);
        if (pedido.zonaEntrega) adicionarLinha(linhas, `Zona: ${pedido.zonaEntrega}`);
    }

    adicionarLinha(linhas, separador);
    itens.forEach(item => {
        const detalhes = textoDetalhesItemParaImpressao(item);
        const quantidade = Number(item?.quantidade);
        const quantidadeTexto = Number.isFinite(quantidade)
            ? quantidade.toLocaleString('pt-BR')
            : '1';
        adicionarLinha(linhas, `${quantidadeTexto}x ${detalhes.nome}`, true);
        detalhes.detalhes.forEach(detalhe => adicionarDetalhe(linhas, detalhe));
        adicionarValor(
            linhas,
            'Valor',
            `R$ ${formatarMoeda(Number(item?.preco) * quantidade)}`
        );
    });

    adicionarLinha(linhas, separador);
    const quantidadeTotal = itens.reduce((total, item) => {
        const quantidade = Number(item?.quantidade);
        return total + (Number.isFinite(quantidade) ? quantidade : 0);
    }, 0);
    adicionarLinha(
        linhas,
        `Qtd. itens: ${quantidadeTotal.toLocaleString('pt-BR')}`,
        true
    );

    const subtotalItens = itens.reduce((total, item) =>
        total + Number(item?.preco) * Number(item?.quantidade), 0);
    adicionarValor(linhas, 'Subtotal', `R$ ${formatarMoeda(subtotalItens)}`);
    const desconto = Number(pedido.desconto);
    if (Number.isFinite(desconto) && desconto > 0) {
        adicionarValor(linhas, 'Desconto', `- R$ ${formatarMoeda(desconto)}`);
    }
    if (pedido.cupom) adicionarLinha(linhas, `Cupom: ${pedido.cupom}`);
    if (pedido.entrega === 'Delivery') {
        const taxaEntrega = obterTaxaEntregaComanda(pedido, itens);
        adicionarValor(linhas, 'Taxa entrega', `R$ ${formatarMoeda(taxaEntrega)}`);
    }
    adicionarLinha(linhas, `Pagamento: ${pedido.pagamento || 'Nao informado'}`, true);
    const trocoPara = Number(pedido.trocoPara);
    if (Number.isFinite(trocoPara) && trocoPara > 0) {
        const totalPedido = Number(pedido.total || 0);
        const devolver = Math.max(0, trocoPara - totalPedido);
        adicionarValor(linhas, 'Troco p/', `R$ ${formatarMoeda(trocoPara)}`, true);
        adicionarValor(linhas, 'Devolver', `R$ ${formatarMoeda(devolver)}`, true);
    }
    adicionarLinha(linhas, separador);
    adicionarValor(linhas, 'TOTAL', `R$ ${formatarMoeda(pedido.total)}`, true);
    adicionarLinha(linhas, separador);
    linhas.push({
        texto: centralizarTexto32Colunas('Obrigado pela preferencia!', largura),
        negrito: false
    });
    return linhas;
}

/**
 * Executa a rotina da função obterCaracteristicaEscritaBluetooth, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function obterCaracteristicaEscritaBluetooth() {
    if (!window.isSecureContext || typeof navigator.bluetooth?.requestDevice !== 'function') {
        throw new Error('Web Bluetooth indisponível. Use a impressão do navegador ou Chrome/Edge em uma página HTTPS.');
    }

    if (caracteristicaBluetooth && impressoraBluetooth?.gatt?.connected) {
        return caracteristicaBluetooth;
    }

    if (!impressoraBluetooth) {
        impressoraBluetooth = await navigator.bluetooth.requestDevice({
            filters: [
                { namePrefix: 'POS58' },
                ...BLE_PRINTER_SERVICE_UUIDS.map(uuid => ({ services: [uuid] }))
            ],
            optionalServices: BLE_PRINTER_SERVICE_UUIDS
        });
        impressoraBluetooth.addEventListener('gattserverdisconnected', () => {
            caracteristicaBluetooth = null;
        });
    }

    const servidor = impressoraBluetooth.gatt;
    if (!servidor) {
        impressoraBluetooth = null;
        throw new Error('A impressora selecionada não oferece conexão GATT.');
    }
    if (!servidor.connected) await servidor.connect();

    for (const uuid of BLE_PRINTER_SERVICE_UUIDS) {
        let servico;
        try {
            servico = await servidor.getPrimaryService(uuid);
        } catch (error) {
            if (error?.name === 'NotFoundError') continue;
            throw error;
        }

        const caracteristicas = await servico.getCharacteristics();
        const gravavel = caracteristicas.find(caracteristica =>
            caracteristica.properties.write || caracteristica.properties.writeWithoutResponse
        );
        if (gravavel) {
            caracteristicaBluetooth = gravavel;
            return caracteristicaBluetooth;
        }
    }

    impressoraBluetooth = null;
    caracteristicaBluetooth = null;
    throw new Error('Não encontrei uma característica Bluetooth gravável nos serviços de impressão compatíveis.');
}

/**
 * Executa a rotina da função criarDadosESCPOS, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function criarDadosESCPOS(pedido) {
    const linhas = criarLinhasComanda32Colunas(pedido);
    const bytes = [];
    /**
     * Define a função constante comando, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const comando = (...valores) => bytes.push(...valores);
    /**
     * Define a função constante escreverLinha, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const escreverLinha = texto => {
        bytes.push(...codificarTextoCP860(texto), 0x0A);
    };

    comando(0x1B, 0x40);
    comando(0x1B, 0x74, 0x03);
    comando(0x1B, 0x61, 0x01);
    comando(0x1B, 0x45, 0x01);
    comando(0x1D, 0x21, 0x11);
    escreverLinha("MATOS'SOFT");
    escreverLinha('PIZZARIA');
    comando(0x1D, 0x21, 0x00);
    comando(0x1B, 0x45, 0x00);
    comando(0x1B, 0x61, 0x00);

    let negritoAtivo = false;
    linhas.slice(1).forEach((linha, indice) => {
        if (linha.negrito !== negritoAtivo) {
            comando(0x1B, 0x45, linha.negrito ? 0x01 : 0x00);
            negritoAtivo = linha.negrito;
        }
        bytes.push(...codificarTextoCP860(linha.texto));
        if (indice === linhas.length - 2) {
            comando(0x0A, 0x0A, 0x0A, 0x0A);
        } else {
            comando(0x0A);
        }
    });
    if (negritoAtivo) comando(0x1B, 0x45, 0x00);
    return Uint8Array.from(bytes);
}

/**
 * Executa a rotina da função imprimirTermicaESCPOS, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function imprimirTermicaESCPOS(pedido) {
    if (impressaoBluetoothEmAndamento) {
        throw new Error('Já existe uma impressão Bluetooth em andamento.');
    }
    impressaoBluetoothEmAndamento = true;
    try {
        const caracteristica = await obterCaracteristicaEscritaBluetooth();
        const dados = criarDadosESCPOS(pedido);
        const gravaSemResposta = caracteristica.properties.writeWithoutResponse &&
            typeof caracteristica.writeValueWithoutResponse === 'function';
        const gravar = gravaSemResposta
            ? trecho => caracteristica.writeValueWithoutResponse(trecho)
            : typeof caracteristica.writeValueWithResponse === 'function'
                ? trecho => caracteristica.writeValueWithResponse(trecho)
                : typeof caracteristica.writeValue === 'function'
                    ? trecho => caracteristica.writeValue(trecho)
                    : null;
        if (!gravar) throw new Error('A característica da impressora não permite enviar dados.');

        for (let inicio = 0; inicio < dados.length; inicio += 20) {
            await gravar(dados.slice(inicio, inicio + 20));
            if (gravaSemResposta) await new Promise(resolve => window.setTimeout(resolve, 10));
        }
        mostrarAviso('Comanda enviada para a impressora térmica Bluetooth.', 'success');
    } finally {
        impressaoBluetoothEmAndamento = false;
    }
}

/**
 * Executa a rotina da função imprimirComandaNavegador, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function imprimirComandaNavegador(pedido) {
    return new Promise((resolve) => {
        const linhas = criarLinhasComanda32Colunas(pedido, LARGURA_COMANDA_NAVEGADOR);
        const textoComanda = `${linhas.map(linha => linha.negrito
            ? `<strong>${escaparHtml(linha.texto)}</strong>`
            : escaparHtml(linha.texto)
        ).join('\n')}\n\n\n\n`;

        const iframeAnterior = document.getElementById('iframeImpressaoComanda');
        if (iframeAnterior) iframeAnterior.remove();

        const iframe = document.createElement('iframe');
        iframe.id = 'iframeImpressaoComanda';
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(`<!doctype html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8">
                <title>Comanda</title>
                <style>
                    @page {
                        size: 80mm auto;
                        margin: 0mm;
                    }
                    html, body {
                        width: 80mm;
                        margin: 0;
                        box-sizing: border-box;
                        background: #fff;
                    }
                    body {
                        padding: 2mm 3mm;
                        color: #000;
                        font-family: "Courier New", Courier, monospace;
                        font-size: 14.5px;
                        font-weight: 700;
                        line-height: 1.35;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                    .comprovante {
                        width: 125%;
                        margin: 0;
                        font: inherit;
                        white-space: pre;
                        transform: scaleX(0.8);
                        transform-origin: top left;
                    }
                    .comprovante strong {
                        font-weight: 900;
                    }
                    @media print {
                        @page {
                            size: 80mm auto;
                            margin: 0mm;
                        }
                    }
                </style>
            </head>
            <body><pre class="comprovante">${textoComanda}</pre></body>
            </html>`);
        doc.close();

        let finalizado = false;
        /**
         * Define a função constante concluir, usada como operação do fluxo da aplicação.
         * @returns {unknown} Resultado produzido pela função.
         */
        const concluir = () => {
            if (finalizado) return;
            finalizado = true;
            window.setTimeout(() => iframe.remove(), 1000);
            resolve();
        };

        iframe.contentWindow.onafterprint = concluir;
        window.setTimeout(() => {
            try {
                iframe.contentWindow.focus();
                iframe.contentWindow.print();
            } catch (err) {
                console.error('Erro ao disparar impressão automática:', err);
            }
            window.setTimeout(concluir, 2500);
        }, 250);
    });
}

/**
 * Executa a rotina da função abrirDialogoMetodoImpressao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function abrirDialogoMetodoImpressao(pedido) {
    const apiBluetoothDisponivel = typeof navigator.bluetooth?.requestDevice === 'function';
    const bluetoothDisponivel = window.isSecureContext && apiBluetoothDisponivel;
    pedidoSelecionadoParaImpressao = pedido;
    printBluetoothButton.disabled = !bluetoothDisponivel;
    printBluetoothStatus.textContent = bluetoothDisponivel
        ? 'A conexão direta requer uma impressora Bluetooth BLE com serviço GATT de impressão.'
        : !apiBluetoothDisponivel
            ? 'Este navegador não disponibiliza Web Bluetooth. Use Chrome ou Edge atualizados, ou escolha a impressão do navegador.'
            : 'Para usar Bluetooth, abra o sistema por HTTPS ou por localhost. A impressão do navegador continua disponível.';
    printMethodDialog.showModal();
}

/**
 * Executa a rotina da função imprimirComanda, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} idPedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function imprimirComanda(idPedido) {
    const pedido = ultimosDadosRecebidos?.[idPedido];
    if (!pedido) {
        mostrarAviso('Este pedido não foi encontrado. Atualize a tela e tente novamente.', 'error');
        return;
    }

    abrirDialogoMetodoImpressao({
        ...pedido,
        id: pedido.id || `#${idPedido}`
    });
}

/**
 * Executa a rotina da função selecionarAbaPainel, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} aba Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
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