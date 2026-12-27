// O ID da URL é a chave aleatória do registro mínimo de rastreamento.
import { db } from './firebase.js';
import { ref, onValue } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import './tema.js';

const urlParams = new URLSearchParams(window.location.search);
const pedidoId = urlParams.get('id');
const chavePix = '407.967.014-15';

function mostrarOrientacaoRastreio() {
    const help = document.getElementById('trackingLinkHelp');
    const details = document.getElementById('trackingDetails');
    if (help) help.hidden = false;
    if (details) details.hidden = true;
}

function atualizarEtapas(status, timeline) {
    if (!timeline) return;
    const indices = {
        'Recebido': 0,
        'Em preparação': 1,
        'Pronto / Retirada': 2,
        'Pronto / Consumir no local': 2,
        'Saiu para entrega': 2
    };
    const index = Object.prototype.hasOwnProperty.call(indices, status) ? indices[status] : undefined;
    const final = timeline.querySelector('#orderTimelineFinal');
    final.textContent = index === 2 ? status : 'Pronto ou em entrega';
    timeline.hidden = false;
    timeline.classList.toggle('is-cancelled', status === 'Cancelado');
    timeline.querySelectorAll('li').forEach((step, stepIndex) => {
        step.classList.toggle('is-complete', Number.isInteger(index) && stepIndex < index);
        step.classList.toggle('is-current', stepIndex === index);
        if (stepIndex === index) step.setAttribute('aria-current', 'step');
        else step.removeAttribute('aria-current');
    });
}

if (!pedidoId || !/^[A-Za-z0-9_-]{20}$/.test(pedidoId)) {
    mostrarOrientacaoRastreio();
} else {
    iniciarRastreio(pedidoId);
}

// Teste de tema

/**
 * Executa a rotina da função iniciarRastreio, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} chavePedido Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function iniciarRastreio(chavePedido) {
    const numeroPedido = document.getElementById('num-pedido');
    const statusTexto = document.getElementById('status-texto');
    const detalhesPedido = document.getElementById('detalhes-pedido');
    const barra = document.getElementById('barra-progresso');
    const timeline = document.getElementById('orderTimeline');
    const whatsappButton = document.getElementById('sendOrderWhatsApp');
    const pixSection = document.getElementById('pixPaymentSection');
    const pixKeyInput = document.getElementById('pixKey');
    const pixAmount = document.getElementById('pixAmount');
    const copyPixButton = document.getElementById('copyPixButton');
    const pixCopyFeedback = document.getElementById('pixCopyFeedback');

    if (pixKeyInput) {
        pixKeyInput.value = chavePix;
    }

    copyPixButton?.addEventListener('click', async function() {
        try {
            await navigator.clipboard.writeText(chavePix);
        } catch (error) {
            if (!pixKeyInput) {
                console.error('Não foi possível copiar a chave Pix:', error);
                if (pixCopyFeedback) pixCopyFeedback.textContent = 'Não foi possível copiar. Selecione e copie a chave manualmente.';
                return;
            }

            pixKeyInput.focus();
            pixKeyInput.select();
            if (!document.execCommand('copy')) {
                console.error('O navegador não conseguiu copiar a chave Pix:', error);
                if (pixCopyFeedback) pixCopyFeedback.textContent = 'Não foi possível copiar. Selecione e copie a chave manualmente.';
                return;
            }
        }

        if (pixCopyFeedback) pixCopyFeedback.textContent = 'Chave Pix copiada.';
    });

    try {
        const orderMessage = sessionStorage.getItem(`whatsappOrder:${chavePedido}`);
        if (whatsappButton && orderMessage) {
            whatsappButton.href = `https://wa.me/5587991683831?text=${encodeURIComponent(orderMessage)}`;
            whatsappButton.classList.remove('d-none');
        }
    } catch (error) {
        console.error('Não foi possível recuperar a mensagem do pedido para o WhatsApp:', error);
    }

    numeroPedido.innerText = 'Carregando pedido...';

    onValue(ref(db, `rastreamento/${chavePedido}`), snapshot => {
        const rastreio = snapshot.val();
        if (!rastreio) {
            numeroPedido.innerText = '';
            statusTexto.innerText = 'Pedido não encontrado no sistema.';
            detalhesPedido.innerText = 'Confira o link ou entre em contato com a pizzaria.';
            if (timeline) timeline.hidden = true;
            barra.parentElement.hidden = true;
            pixSection?.classList.add('d-none');
            return;
        }

        numeroPedido.innerText = `Pedido ${rastreio.id || ''}`;
        const status = rastreio.status || 'Recebido';
        statusTexto.innerText = status;
        atualizarEtapas(status, timeline);
        if (pixSection && pixAmount && rastreio.pagamento === 'Pix') {
            pixSection.classList.remove('d-none');
            pixAmount.textContent = Number.isFinite(rastreio.total)
                ? `R$ ${rastreio.total.toFixed(2).replace('.', ',')}`
                : 'Confira o valor informado no pedido.';
        } else if (pixSection) {
            pixSection.classList.add('d-none');
        }

        const estados = {
            'Recebido': {
                progresso: 50,
                classe: 'progress-bar progress-bar-striped progress-bar-animated bg-warning text-dark fw-bold',
                texto: 'Recebido / Na Fila'
            },
            'Em preparação': {
                progresso: 75,
                classe: 'progress-bar progress-bar-striped progress-bar-animated bg-info text-dark fw-bold',
                texto: 'Em Preparação na Cozinha'
            },
            'Pronto / Retirada': {
                progresso: 100,
                classe: 'progress-bar progress-bar-striped progress-bar-animated bg-primary fw-bold',
                texto: 'Pedido Pronto'
            },
            'Pronto / Consumir no local': {
                progresso: 100,
                classe: 'progress-bar progress-bar-striped progress-bar-animated bg-primary fw-bold',
                texto: 'Pedido Pronto'
            },
            'Saiu para entrega': {
                progresso: 100,
                classe: 'progress-bar bg-success fw-bold',
                texto: 'Saiu para Entrega'
            },
            'Cancelado': {
                progresso: 100,
                classe: 'progress-bar bg-danger fw-bold',
                texto: 'Pedido Cancelado'
            }
        };
        const estado = (Object.prototype.hasOwnProperty.call(estados, status) && estados[status]) || {
            progresso: 0,
            classe: 'progress-bar bg-secondary fw-bold',
            texto: 'Status não reconhecido'
        };
        barra.parentElement.hidden = !Object.prototype.hasOwnProperty.call(estados, status);
        barra.style.width = `${estado.progresso}%`;
        barra.setAttribute('aria-valuenow', String(estado.progresso));
        barra.className = estado.classe;
        barra.innerText = estado.texto;
        detalhesPedido.innerText =
            'Por privacidade, os dados pessoais e os valores do pedido não são exibidos nesta página.';
    }, error => {
        console.error('Erro ao acompanhar pedido:', error);
        statusTexto.innerText = 'Não foi possível carregar o pedido. Verifique o link e tente novamente.';
        detalhesPedido.innerText = '';
        if (timeline) timeline.hidden = true;
        barra.parentElement.hidden = true;
        pixSection?.classList.add('d-none');
    });
}