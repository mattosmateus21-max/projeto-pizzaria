// Importações e Inicialização do Firebase
import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, onValue, push, ref, update } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";
import { inicializarMapaEntrega } from './entrega-zona.js';
import { aplicarTema, atualizarCorTemaNavegador, calcularTemaImagem } from './tema.js';

const auth = getAuth(app);
const DELIVERY_ESTIMATE = '30 a 45 minutos';

let entregaAtual = {
    disponivel: true,
    zona: 'Linha Roxa',
    taxa: 8.00,
    lat: null,
    lng: null,
    bairro: '',
    origem: 'mapa'
};
let controleMapazona = null;

/**
 * Executa a rotina da função getDeliveryFee, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getDeliveryFee() {
    return entregaAtual.disponivel ? Number(entregaAtual.taxa || 0) : 0;
}

/**
 * Executa a rotina da função getDeliveryFeeCents, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getDeliveryFeeCents() {
    return Math.round(getDeliveryFee() * 100);
}
const DEFAULT_PRODUCT_EXTRAS = [
    { nome: 'Bacon', preco: 4 },
    { nome: 'Catupiry', preco: 3 },
    { nome: 'Cheddar', preco: 3 },
    { nome: 'Milho', preco: 2 },
    { nome: 'Azeitona', preco: 2.5 }
];
let dynamicDrinkComplements = [];
let activeCheckoutCoupon = null;

// Aguarda o catálogo inicial antes de liberar a página quando ele está presente.
let paginaLiberada = false;
let cardapioInicialCarregado = true;
/**
 * Executa a rotina da função finalizarCarregamentoPagina, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function finalizarCarregamentoPagina() {
    if (paginaLiberada || !cardapioInicialCarregado) return;
    paginaLiberada = true;
    const loader = document.getElementById('pageLoader');
    const appContent = document.getElementById('appContent');
    if (loader) loader.hidden = true;
    if (appContent) appContent.hidden = false;
}

// Lê os parâmetros enviados na URL para recuperar o nome e o preço do produto selecionado.
/**
 * Executa a rotina da função parseQuery, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function parseQuery() {
    const params = new URLSearchParams(location.search);
    return {
        nome: params.get('nome') || '',
        preco: params.get('preco') ? parseFloat(params.get('preco')) : 0
    };
}

// Busca o carrinho salvo no armazenamento local do navegador.
/**
 * Executa a rotina da função getCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getCart() {
    try {
        return JSON.parse(localStorage.getItem('cart') || '[]');
    } catch (e) {
        return [];
    }
}

// Salva o estado atual do carrinho no armazenamento local.
/**
 * Executa a rotina da função saveCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} cart Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function saveCart(cart) {
    localStorage.setItem('cart', JSON.stringify(cart));
}

// Adiciona um item ao carrinho ou aumenta a quantidade caso ele já exista.
/**
 * Executa a rotina da função addToCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} item Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function addToCart(item) {
    const cart = getCart();
    const existing = cart.find(i =>
        i.nome === item.nome &&
        i.size === item.size &&
        i.crust === item.crust &&
        i.note === item.note &&
        Number(i.quantidade) + Number(item.quantidade) <= 20 &&
        Number(i.bordaPreco || 0) === Number(item.bordaPreco || 0) &&
        JSON.stringify(i.adicionais || []) === JSON.stringify(item.adicionais || [])
    );
    if (existing) {
        existing.quantidade = Number(existing.quantidade) + Number(item.quantidade);
    } else {
        cart.push(item);
    }
    saveCart(cart);
}

// Remove todos os itens do carrinho do armazenamento local.
/**
 * Executa a rotina da função clearCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function clearCart() {
    localStorage.removeItem('cart');
}

// Calcula o valor total do carrinho com base no preço e na quantidade de cada item.
/**
 * Executa a rotina da função getCartTotal, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} cart Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getCartTotal(cart) {
    return cart.reduce((s, it) => s + (it.preco * it.quantidade), 0);
}

// Formata um valor numérico para o padrão monetário brasileiro.
/**
 * Executa a rotina da função formatPrice, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} num Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function formatPrice(num) {
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Executa a rotina da função metadadosAdicionaisPedido, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} item Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function metadadosAdicionaisPedido(item) {
    const adicionais = Array.isArray(item?.adicionais)
        ? item.adicionais.map(adicional => ({
            nome: typeof adicional?.nome === 'string' ? adicional.nome.trim() : '',
            preco: Number(adicional?.preco)
        }))
        : [];
    const bordaPreco = Number(item?.bordaPreco);
    return {
        ...(adicionais.length ? { adicionais } : {}),
        ...(Number.isFinite(bordaPreco) && bordaPreco > 0
            ? { bordaPreco: Math.round(bordaPreco * 100) / 100 }
            : {})
    };
}

// Renderiza a tabela do carrinho na página de checkout com os itens e o total.
/**
 * Executa a rotina da função renderCartTable, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} tableBodyId Dado utilizado pela função.
 * @param {unknown} totalId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderCartTable(tableBodyId, totalId) {
    const cart = getCart();
    const tbody = document.getElementById(tableBodyId);
    const totalEl = document.getElementById(totalId);
    if (!tbody) return;
    tbody.innerHTML = '';
    cart.forEach(item => {
        const tr = document.createElement('tr');
        const name = String(item.nome || '');
        const nameLower = name.toLocaleLowerCase('pt-BR');
        const details = [
            typeof item.size === 'string' ? item.size : '',
            typeof item.crust === 'string' && item.crust ? `Borda ${item.crust}` : '',
            typeof item.note === 'string' ? item.note : ''
        ].filter(detail => {
            return detail && !nameLower.includes(detail.toLocaleLowerCase('pt-BR'));
        });
        const productCell = document.createElement('td');
        productCell.dataset.label = 'Produto';
        productCell.textContent = name;
        if (details.length) {
            productCell.appendChild(document.createElement('br'));
            const description = document.createElement('small');
            description.textContent = details.join(' • ');
            productCell.appendChild(description);
        }

        const quantityCell = document.createElement('td');
        quantityCell.dataset.label = 'Quantidade';
        quantityCell.textContent = String(item.quantidade);

        const priceCell = document.createElement('td');
        priceCell.dataset.label = 'Preço';
        priceCell.textContent = `R$ ${formatPrice(Number(item.preco))}`;

        const subtotalCell = document.createElement('td');
        subtotalCell.dataset.label = 'Subtotal';
        subtotalCell.textContent = `R$ ${formatPrice(Number(item.preco) * Number(item.quantidade))}`;

        tr.append(productCell, quantityCell, priceCell, subtotalCell);
        tbody.appendChild(tr);
    });
    const subtotal = getCartTotal(cart);
    const deliveryOption = document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery';
    const isDelivery = deliveryOption === 'delivery';
    const deliveryFee = isDelivery ? getDeliveryFee() : 0;
    const subtotalEl = document.getElementById('cartSubtotal');
    const deliveryFeeRow = document.getElementById('cartDeliveryFeeRow');
    const deliveryFeeEl = document.getElementById('cartDeliveryFee');
    if (subtotalEl) subtotalEl.textContent = `R$ ${formatPrice(subtotal)}`;
    if (deliveryFeeRow) deliveryFeeRow.classList.toggle('hidden', !isDelivery);
    if (deliveryFeeEl) deliveryFeeEl.textContent = `R$ ${formatPrice(deliveryFee)}`;
    const discount = calculateCouponDiscount(subtotal);
    if (totalEl) totalEl.textContent = `R$ ${formatPrice(subtotal - discount + deliveryFee)}`;
    const discountRow = document.getElementById('couponDiscountRow');
    const discountAmount = document.getElementById('couponDiscountAmount');
    if (discountRow) discountRow.hidden = discount <= 0;
    if (discountAmount) discountAmount.textContent = `R$ ${formatPrice(discount)}`;
}

/**
 * Executa a rotina da função calculateCouponDiscount, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} subtotal Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function calculateCouponDiscount(subtotal) {
    if (!activeCheckoutCoupon || !Number.isFinite(subtotal) || subtotal <= 0) return 0;
    const coupon = activeCheckoutCoupon;
    const amount = coupon.tipo === 'percentual'
        ? subtotal * Math.min(Number(coupon.valor), 100) / 100
        : Number(coupon.valor);
    return Math.min(Math.max(0, subtotal - 0.01), Math.max(0, Math.round(amount * 100) / 100));
}

// Redireciona para a página do carrinho.
/**
 * Executa a rotina da função goToCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function goToCart() {
    location.href = 'cart.html';
}

// Salva as informações de pagamento no armazenamento local.
/**
 * Executa a rotina da função savePaymentInfo, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} info Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function savePaymentInfo(info) {
    try {
        localStorage.setItem('paymentInfo', JSON.stringify(info));
    } catch (e) {
        console.error('Falha ao salvar paymentInfo', e);
    }
}

// Recupera as informações de pagamento previamente salvas.
/**
 * Executa a rotina da função getPaymentInfo, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getPaymentInfo() {
    try {
        return JSON.parse(localStorage.getItem('paymentInfo') || 'null');
    } catch (e) {
        return null;
    }
}

// Salva o produto selecionado para exibição na página de checkout.
/**
 * Executa a rotina da função saveSelectedProduct, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} product Dado utilizado pela função.
 * @param {unknown} price Dado utilizado pela função.
 * @param {unknown} image Dado utilizado pela função.
 * @param {unknown} size Dado utilizado pela função.
 * @param {unknown} crust Dado utilizado pela função.
 * @param {unknown} note Dado utilizado pela função.
 * @param {unknown} quantity Dado utilizado pela função.
 * @param {unknown} adicionais Dado utilizado pela função.
 * @param {unknown} bordaPreco Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function saveSelectedProduct(product, price, image, size, crust, note, quantity, adicionais, bordaPreco) {
    const description = [size, crust ? 'Borda ' + crust : '', note, `Quantidade: ${quantity}`]
        .filter(Boolean)
        .join(' • ');
    localStorage.setItem('selectedProduct', JSON.stringify({
        product: product || 'Pizza',
        price: price || '',
        image: image || '',
        size: size || '',
        crust: crust || '',
        note: note || '',
        quantity: quantity || 1,
        ...metadadosAdicionaisPedido({ adicionais, bordaPreco }),
        description
    }));
}

// Recupera o produto selecionado armazenado no navegador.
/**
 * Executa a rotina da função getSelectedProduct, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getSelectedProduct() {
    try {
        return JSON.parse(localStorage.getItem('selectedProduct') || 'null');
    } catch (e) {
        return null;
    }
}

// Constrói a URL completa de uma imagem a partir do nome ou caminho informado.
/**
 * Executa a rotina da função getImageUrl, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} imageFile Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getImageUrl(imageFile) {
    if (!imageFile) return '';
    if (imageFile.startsWith('http://') || imageFile.startsWith('https://')) {
        return imageFile;
    }
    const baseUrl = window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : window.location.href.replace(/\/[^/]*$/, '/');
    const normalized = imageFile.startsWith('/') ? imageFile.slice(1) : imageFile;
    return `${baseUrl}${baseUrl.endsWith('/') ? '' : '/'}${normalized}`;
}

// Mantém imagens padrão apenas para produtos estáticos do cardápio antigo.
/**
 * Executa a rotina da função getProductImageFallback, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} productName Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getProductImageFallback(productName) {
    const map = {
        'Calabresa': 'pizzacala.webp',
        'Portuguesa': 'pizzaportuguesa.webp',
        'Moda da Casa': 'pizzamodacasa.webp',
        'Frango com Catupiry': 'pizzafrangocatupiry.webp',
        'Calabresa Especial': 'pizzacalabresaespecial.webp',
        'Fanta': 'imagens/fanta.webp',
        'Coca': 'imagens/coca.webp'
    };
    return map[productName] || 'pizzacala.webp';
}

// Coleta automaticamente todas as pizzas disponíveis na tela (estáticas e do Firebase) com seus preços por tamanho.
/**
 * Executa a rotina da função getAvailablePizzaFlavors, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getAvailablePizzaFlavors() {
    const flavors = [];
    const seen = new Set();

    document.querySelectorAll('.menu-category .carousel-item').forEach(item => {
        const sizeSelect = item.querySelector('.pizza-size');
        if (!sizeSelect) return;

        const name = item.querySelector('h3')?.textContent.trim();
        if (!name || seen.has(name.toLocaleLowerCase('pt-BR'))) return;
        seen.add(name.toLocaleLowerCase('pt-BR'));

        const category = item.closest('.menu-category')?.querySelector('.menu-category-title')?.textContent.trim() || 'Pizzas';
        const prices = {};
        sizeSelect.querySelectorAll('option[value]').forEach(opt => {
            if (opt.value) {
                prices[opt.value] = Number(opt.dataset.price || 0);
            }
        });

        flavors.push({
            name,
            category,
            prices,
            allowsHalfAndHalf: item.dataset.halfAndHalf !== 'false'
        });
    });

    return flavors;
}

// Calcula o preço base da pizza (inteira ou o maior valor entre os 2 sabores no tamanho escolhido).
/**
 * Executa a rotina da função getSelectedPizzaBasePrice, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} optionsContainer Dado utilizado pela função.
 * @param {unknown} fallbackPrice Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getSelectedPizzaBasePrice(optionsContainer, fallbackPrice = 0) {
    const sizeSelect = optionsContainer?.querySelector('.pizza-size, .product-size, .esfirra-size, .esfirra-doce-size, .batata-frita-size, .hamburguer-size');
    const selectedSize = sizeSelect?.value || '';
    const firstFlavorPrice = Number(sizeSelect?.selectedOptions[0]?.dataset.price ?? fallbackPrice);
    let basePrice = Number.isFinite(firstFlavorPrice) ? firstFlavorPrice : 0;

    const flavorMode = optionsContainer?.querySelector('.pizza-flavor-mode')?.value;
    const secondFlavorSelect = optionsContainer?.querySelector('.pizza-second-flavor');

    if (flavorMode === 'half' && secondFlavorSelect?.value && selectedSize) {
        const selectedOpt = secondFlavorSelect.selectedOptions[0];
        let pricesMap = {};
        try {
            pricesMap = JSON.parse(selectedOpt?.dataset.prices || '{}');
        } catch (e) {}
        const secondFlavorPrice = Number(pricesMap[selectedSize] || 0);
        if (Number.isFinite(secondFlavorPrice) && secondFlavorPrice > basePrice) {
            basePrice = secondFlavorPrice;
        }
    }

    return basePrice;
}

// Resolve os dados de um produto a partir de um elemento da interface.
/**
 * Executa a rotina da função resolveProductInfo, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} element Dado utilizado pela função.
 * @param {unknown} fallbackProduct Dado utilizado pela função.
 * @param {unknown} optionContainer Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function resolveProductInfo(element, fallbackProduct, optionContainer) {
    const firstFlavorName = element.closest('.carousel-item')?.querySelector('h3')?.textContent.trim()
        || element.getAttribute('data-product')
        || fallbackProduct
        || 'Produto';
    const baseAttrPrice = element.getAttribute('data-price') || '';
    let image = (element.getAttribute('data-image') || '').trim();
    const itemContainer = element.closest('.carousel-item');
    const options = optionContainer || itemContainer;
    const sizeSelect = options?.querySelector('.pizza-size, .product-size, .esfirra-size, .esfirra-doce-size, .batata-frita-size, .hamburguer-size');
    const crustSelect = options?.querySelector('.pizza-crust');
    const crustLabel = crustSelect?.closest('.mb-2')?.querySelector('.form-label')?.textContent.replace(/:$/, '').trim();
    const noteInput = options?.querySelector('.pizza-note');
    const extras = options?.querySelectorAll('input[name="productExtra"]:checked') || [];

    const flavorMode = options?.querySelector('.pizza-flavor-mode')?.value;
    const secondFlavorName = options?.querySelector('.pizza-second-flavor')?.value || '';
    const product = (flavorMode === 'half' && secondFlavorName)
        ? `1/2 ${firstFlavorName} + 1/2 ${secondFlavorName}`
        : firstFlavorName;

    const size = sizeSelect?.value || '';
    const crust = crustSelect?.value || '';
    const crustExtra = parseFloat(crustSelect?.selectedOptions[0]?.getAttribute('data-extra') || '0');
    const note = noteInput?.value.trim() || '';
    const selectedExtras = Array.from(extras).map(function(input) {
        return { name: input.value, price: Number(input.dataset.price) };
    });

    let numericPrice = getSelectedPizzaBasePrice(options, parseFloat(String(baseAttrPrice || '0').replace(',', '.')));
    if (!isNaN(crustExtra)) {
        numericPrice += crustExtra;
    }
    selectedExtras.forEach(function(extra) {
        numericPrice += extra.price;
    });

    if (!image) {
        const imgEl = itemContainer?.querySelector('img');
        image = imgEl ? (imgEl.getAttribute('src') || '') : '';
    }

    if (!image && !itemContainer?.dataset.productId) {
        image = getProductImageFallback(firstFlavorName);
    }

    const extrasDescription = selectedExtras.length
        ? `adicionais: ${selectedExtras.map(extra => extra.name).join(', ')}`
        : '';
    const selections = [size, crust ? `${crustLabel || 'Borda'} ${crust}` : '', extrasDescription, note].filter(Boolean);
    const displayName = selections.length ? `${product} (${selections.join(', ')})` : product;

    return {
        product: displayName,
        price: numericPrice.toFixed(2),
        image,
        size,
        crust,
        note,
        adicionais: selectedExtras.map(extra => ({
            nome: extra.name,
            preco: extra.price
        })),
        bordaPreco: Number.isFinite(crustExtra) ? crustExtra : 0
    };
}

/**
 * Executa a rotina da função updateProductCustomizerPrice, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} dialog Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updateProductCustomizerPrice(dialog) {
    const fields = document.getElementById('productCustomizerFields');
    const sourceButton = dialog._sourceButton;
    const priceOutput = document.getElementById('productCustomizerPrice');
    if (!fields || !sourceButton || !priceOutput) return;

    const basePrice = getSelectedPizzaBasePrice(fields, Number(sourceButton.dataset.price || 0));
    const crustExtra = Number(fields.querySelector('.pizza-crust')?.selectedOptions[0]?.dataset.extra || 0);
    const additions = Array.from(dialog.querySelectorAll('input[name="productExtra"]:checked'))
        .reduce((sum, input) => sum + Number(input.dataset.price || 0), 0);
    const quantity = Math.min(20, Math.max(1, Number(document.getElementById('productQuantity')?.value) || 1));
    const drinkTotal = Array.from(dialog.querySelectorAll('input[name="complementDrink"]:checked'))
        .reduce((sum, input) => sum + Number(input.dataset.price || 0), 0);
    const total = (basePrice + crustExtra + additions) * quantity + drinkTotal;
    priceOutput.textContent = `Total estimado: R$ ${formatPrice(total)}`;
}

/**
 * Executa a rotina da função updateDynamicDrinkComplements, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} products Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updateDynamicDrinkComplements(products) {
    const optionsContainer = document.getElementById('drinkComplementProductOptions');
    if (!optionsContainer) return;

    dynamicDrinkComplements = products
        .filter(product => String(product.categoria || '').toLocaleLowerCase('pt-BR').includes('bebida'))
        .flatMap(product => {
            const productName = String(product.nome || '').trim();
            if (!productName) return [];

            const image = String(product.imagemUrl || '').trim();
            const pricedGroup = (Array.isArray(product.opcoes) ? product.opcoes : []).find(group =>
                Array.isArray(group?.opcoes) && group.opcoes.some(option =>
                    option && option.valor && option.desabilitada !== true &&
                    Number.isFinite(Number(option.preco)) && Number(option.preco) > 0
                )
            );
            const pricedOptions = pricedGroup
                ? pricedGroup.opcoes
                    .filter(option => option && option.valor && option.desabilitada !== true)
                    .map(option => ({
                        nome: `${productName} (${String(option.rotulo || option.valor).trim()})`,
                        preco: Number(option.preco)
                    }))
                    .filter(option => Number.isFinite(option.preco) && option.preco > 0)
                : [];

            if (pricedOptions.length) {
                return pricedOptions.map(option => ({ ...option, imagem: image }));
            }

            const preco = Number(product.preco);
            return Number.isFinite(preco) && preco > 0
                ? [{ nome: productName, preco, imagem: image }]
                : [];
        });

    optionsContainer.replaceChildren();
    dynamicDrinkComplements.forEach(drink => {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'complementDrink';
        checkbox.value = drink.nome;
        checkbox.dataset.price = String(drink.preco);
        checkbox.dataset.image = drink.imagem;

        const price = document.createElement('span');
        price.textContent = `+ R$ ${formatPrice(drink.preco)}`;
        label.append(checkbox, document.createTextNode(` ${drink.nome} `), price);
        optionsContainer.append(label);
    });
}

// Adiciona o bloco de endereço à mensagem do WhatsApp.
/**
 * Executa a rotina da função appendAddressInfo, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} lines Dado utilizado pela função.
 * @param {unknown} addressInfo Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function appendAddressInfo(lines, addressInfo) {
    if (!addressInfo) return;

    if (addressInfo.mesa) {
        lines.push('', 'Local:');
        lines.push(`- Mesa: ${addressInfo.mesa}`);
        return;
    }

    lines.push('', 'Endereço:');
    lines.push(`- Rua: ${addressInfo.rua}`);
    lines.push(`- Número: ${addressInfo.numero}`);
    lines.push(`- Bairro: ${addressInfo.bairro}`);
    if (addressInfo.referencia) lines.push(`- Referência: ${addressInfo.referencia}`);
}

// Adiciona a forma de pagamento à mensagem do WhatsApp.
/**
 * Executa a rotina da função appendPaymentMethod, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} lines Dado utilizado pela função.
 * @param {unknown} paymentMethod Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function appendPaymentMethod(lines, paymentMethod) {
    if (!paymentMethod) return;

    lines.push('', `Forma de pagamento: ${paymentMethod}`);
}

// Codifica o texto da mensagem para ser usado corretamente na URL do WhatsApp.
/**
 * Executa a rotina da função encodeWhatsappText, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} message Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function encodeWhatsappText(message) {
    return encodeURIComponent(message).replace(/%20/g, '+');
}

// Monta a mensagem que será enviada ao WhatsApp para um produto isolado.
/**
 * Executa a rotina da função buildWhatsAppMessage, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} productName Dado utilizado pela função.
 * @param {unknown} price Dado utilizado pela função.
 * @param {unknown} addressInfo Dado utilizado pela função.
 * @param {unknown} paymentMethod Dado utilizado pela função.
 * @param {unknown} imageFile Dado utilizado pela função.
 * @param {unknown} customerName Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function buildWhatsAppMessage(productName, price, addressInfo, paymentMethod, imageFile, customerName) {
    const imageUrl = getImageUrl(imageFile);
    const greeting = customerName ? `Cliente: ${customerName}!` : 'Cliente!';
    const lines = [
        greeting,
        '',
        'Pedido:',
        `- Produto: ${productName}`
    ];

    if (price) {
        lines.push(`- Valor: R$ ${price}`);
    }

    appendAddressInfo(lines, addressInfo);
    appendPaymentMethod(lines, paymentMethod);

    if (imageUrl) {
        lines.push('', `Imagem do produto: ${imageUrl}`);
    }

    return lines.join('\n');
}

// Monta a mensagem que será enviada ao WhatsApp com base no carrinho completo.
/**
 * Executa a rotina da função buildWhatsAppMessageFromCart, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} cart Dado utilizado pela função.
 * @param {unknown} addressInfo Dado utilizado pela função.
 * @param {unknown} paymentMethod Dado utilizado pela função.
 * @param {unknown} customerName Dado utilizado pela função.
 * @param {unknown} isDelivery Dado utilizado pela função.
 * @param {unknown} discount Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function buildWhatsAppMessageFromCart(cart, addressInfo, paymentMethod, customerName, isDelivery, discount = 0) {
    const greeting = customerName ? `Cliente: ${customerName}!` : 'Cliente!';
    const lines = [
        greeting,
        '',
        'Pedido:'
    ];

    cart.forEach(item => {
        const subtotal = formatPrice(item.preco * item.quantidade);
        lines.push(`- ${item.nome} x${item.quantidade} — R$ ${subtotal}`);
    });

    const deliveryFee = isDelivery ? getDeliveryFee() : 0;
    if (isDelivery) {
        lines.push(`- Taxa de entrega: R$ ${formatPrice(getDeliveryFee())}`);
        lines.push(`- Previsão de entrega: ${DELIVERY_ESTIMATE}`);
    }
    if (discount > 0) lines.push(`- Desconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}`);
    lines.push('', `Total: R$ ${formatPrice(getCartTotal(cart) - discount + deliveryFee)}`);
    appendAddressInfo(lines, addressInfo);
    appendPaymentMethod(lines, paymentMethod);

    return lines.join('\n');
}

// Remove o produto selecionado do armazenamento local.
/**
 * Executa a rotina da função clearSelectedProduct, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function clearSelectedProduct() {
    localStorage.removeItem('selectedProduct');
}

/**
 * Executa a rotina da função getProductOptionsError, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} itemContainer Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getProductOptionsError(itemContainer) {
    if (!itemContainer) return 'Não foi possível identificar as opções do produto.';

    const sizeSelect = itemContainer.querySelector('.pizza-size, .product-size, .esfirra-size, .esfirra-doce-size, .batata-frita-size, .hamburguer-size');
    if (sizeSelect && !sizeSelect.value) {
        return 'Selecione uma opção do produto antes de continuar.';
    }
    const missingRequiredOption = Array.from(itemContainer.querySelectorAll('select[required]'))
        .find(select => !select.value);
    if (missingRequiredOption) {
        const label = missingRequiredOption.closest('.mb-2')?.querySelector('.form-label')?.textContent.trim();
        return `Selecione ${label || 'uma opção do produto'} antes de continuar.`;
    }

    const flavorMode = itemContainer.querySelector('.pizza-flavor-mode')?.value;
    const secondFlavor = itemContainer.querySelector('.pizza-second-flavor');
    if (flavorMode === 'half' && secondFlavor && !secondFlavor.value) {
        return 'Selecione o 2º sabor para a pizza meio a meio.';
    }

    if (sizeSelect) {
        const price = getSelectedPizzaBasePrice(itemContainer);
        if (!Number.isFinite(price) || price <= 0) {
            return 'Defina um preço válido para o tamanho selecionado antes de continuar.';
        }
    }

    return '';
}

/**
 * Executa a rotina da função completePizzaOrder, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} pizza Dado utilizado pela função.
 * @param {unknown} action Dado utilizado pela função.
 * @param {unknown} drinks Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function completePizzaOrder(pizza, action, drinks) {
    if (action === 'checkout' && drinks.length === 0) {
        saveSelectedProduct(
            pizza.product,
            pizza.price,
            pizza.image,
            pizza.size,
            pizza.crust,
            pizza.note,
            pizza.quantity,
            pizza.adicionais,
            pizza.bordaPreco
        );
        window.location.href = '/endepagam.html';
        return;
    }

    const pizzaItem = {
        nome: pizza.product,
        preco: parseFloat(pizza.price || '0'),
        quantidade: pizza.quantity,
        image: pizza.image,
        size: pizza.size,
        crust: pizza.crust,
        note: pizza.note,
        adicionais: pizza.adicionais,
        bordaPreco: pizza.bordaPreco
    };
    addToCart(pizzaItem);
    drinks.forEach(function(drink) {
        addToCart({
            nome: drink.nome,
            preco: drink.preco,
            quantidade: 1,
            image: drink.image
        });
    });

    if (action === 'checkout') {
        clearSelectedProduct();
        window.location.href = '/endepagam.html';
        return;
    }

    updateCartSummary();
    showToast(`${pizza.product} adicionado ao carrinho.`);
}

/**
 * Executa a rotina da função openProductCustomizer, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} button Dado utilizado pela função.
 * @param {unknown} action Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function openProductCustomizer(button, action) {
    const dialog = document.getElementById('productCustomizerDialog');
    const itemContainer = button.closest('.carousel-item');
    const fields = document.getElementById('productCustomizerFields');
    const hero = document.getElementById('productCustomizerHero');
    const title = document.getElementById('productCustomizerTitle');
    const description = document.getElementById('productCustomizerDescription');
    const image = document.getElementById('productCustomizerImage');
    const extras = document.getElementById('productExtras');
    const extraOptions = document.getElementById('productExtraOptions');
    const drinkComplementOptions = document.getElementById('drinkComplementOptions');
    const quantity = document.getElementById('productQuantity');
    const confirmButton = document.getElementById('confirmProductCustomizer');

    if (!dialog || !itemContainer || !fields || !title || !image || !extras || !extraOptions || !quantity || !confirmButton) {
        console.error('Não foi possível abrir a personalização do produto.');
        showToast('Não foi possível abrir as opções deste produto. Tente novamente.');
        return;
    }

    const productName = button.dataset.product || itemContainer.querySelector('h3')?.textContent.trim() || 'Produto';
    const displayTitle = itemContainer.querySelector('h3')?.textContent.trim() || productName;
    const categoryContainer = itemContainer.closest('.menu-category');
    const categoryName = String(categoryContainer?.dataset.category || categoryContainer?.id || '')
        .toLocaleLowerCase('pt-BR');
    const configuredImage = button.dataset.image || itemContainer.querySelector('img')?.getAttribute('src') || '';
    let fallbackImage = '/imagens/pizza.webp';
    if (/combo|destaque|oferta/.test(`${categoryName} ${productName.toLocaleLowerCase('pt-BR')}`)) {
        fallbackImage = '/imagens/combo.webp';
    } else if (categoryName.includes('batata')) {
        fallbackImage = '/imagens/batatafrita.webp';
    } else if (categoryName.includes('esfirra')) {
        fallbackImage = '/imagens/esfirra.webp';
    } else if (categoryName.includes('hamburg')) {
        fallbackImage = '/imagens/hamburguer.webp';
    } else if (categoryName.includes('bebida')) {
        const drinkName = productName.toLocaleLowerCase('pt-BR');
        fallbackImage = drinkName.includes('coca')
            ? '/imagens/coca.webp'
            : drinkName.includes('fanta')
                ? '/imagens/fanta.webp'
                : drinkName.includes('guaran') || drinkName.includes('antarctica')
                    ? '/imagens/guarana.webp'
                    : '/imagens/refrigerantes.webp';
    } else if (/doce|chocolate/.test(productName.toLocaleLowerCase('pt-BR'))) {
        fallbackImage = '/imagens/pizzadoce.webp';
    }
    const configuredImageIsLogo = /(?:^|\/)logo-(?:teste|inicio)\.png(?:[?#]|$)/i.test(configuredImage);
    const productImage = configuredImage && !configuredImageIsLogo ? configuredImage : fallbackImage;

    const productOptions = itemContainer.querySelector('.product-options');
    fields.replaceChildren();
    if (productOptions) {
        const clone = productOptions.cloneNode(true);
        clone.classList.remove('hidden');
        const variation = clone.querySelector('.product-size[aria-label^="Quantidade de"]');
        if (variation) {
            const label = variation.closest('.mb-2')?.querySelector('.form-label');
            if (label) label.textContent = 'Apresentação:';
        }
        const crust = clone.querySelector('.pizza-crust');
        const crustLabel = crust?.closest('.mb-2')?.querySelector('.form-label')?.textContent.trim() || '';
        if (crust && !crust.value && /^borda\b/i.test(crustLabel)) crust.value = 'Sem borda';

        const sizeSelect = clone.querySelector('.pizza-size');
        if (sizeSelect && itemContainer.dataset.halfAndHalf !== 'false') {
            const allPizzas = getAvailablePizzaFlavors().filter(
                pizza => pizza.allowsHalfAndHalf &&
                    pizza.name.toLocaleLowerCase('pt-BR') !== displayTitle.toLocaleLowerCase('pt-BR')
            );

            if (allPizzas.length > 0) {
                const modeWrapper = document.createElement('div');
                modeWrapper.className = 'mb-2';
                modeWrapper.innerHTML = `
                    <label class="form-label">Quantidade de sabores:</label>
                    <select class="form-select pizza-flavor-mode" aria-label="Quantidade de sabores">
                        <option value="whole" selected>Pizza inteira (1 sabor)</option>
                        <option value="half">Meio a meio (2 sabores)</option>
                    </select>
                `;

                const secondWrapper = document.createElement('div');
                secondWrapper.className = 'mb-2 hidden';
                secondWrapper.innerHTML = `
                    <label class="form-label">2º Sabor (prevalece o de maior valor):</label>
                    <select class="form-select pizza-second-flavor" aria-label="Segundo sabor da pizza">
                        <option value="" selected disabled>Escolha o 2º sabor</option>
                    </select>
                `;

                const modeSelect = modeWrapper.querySelector('.pizza-flavor-mode');
                const secondSelect = secondWrapper.querySelector('.pizza-second-flavor');

                const byCategory = {};
                allPizzas.forEach(pizza => {
                    if (!byCategory[pizza.category]) byCategory[pizza.category] = [];
                    byCategory[pizza.category].push(pizza);
                });

                Object.entries(byCategory).forEach(([catName, list]) => {
                    const group = document.createElement('optgroup');
                    group.label = catName;
                    list.forEach(pizza => {
                        const opt = document.createElement('option');
                        opt.value = pizza.name;
                        opt.dataset.name = pizza.name;
                        opt.dataset.prices = JSON.stringify(pizza.prices);
                        opt.textContent = pizza.name;
                        group.appendChild(opt);
                    });
                    secondSelect.appendChild(group);
                });

                /**
                 * Define a função constante refreshSecondFlavorLabels, usada como operação do fluxo da aplicação.
                 * @returns {unknown} Resultado produzido pela função.
                 */
                const refreshSecondFlavorLabels = () => {
                    const currentSize = sizeSelect.value;
                    secondSelect.querySelectorAll('option[data-name]').forEach(opt => {
                        const prices = JSON.parse(opt.dataset.prices || '{}');
                        const p = Number(prices[currentSize]);
                        opt.textContent = (currentSize && Number.isFinite(p) && p > 0)
                            ? `${opt.dataset.name} - R$ ${formatPrice(p)}`
                            : opt.dataset.name;
                    });
                };

                modeSelect.addEventListener('change', () => {
                    const isHalf = modeSelect.value === 'half';
                    secondWrapper.classList.toggle('hidden', !isHalf);
                    if (!isHalf) secondSelect.value = '';
                    refreshSecondFlavorLabels();
                });

                sizeSelect.addEventListener('change', refreshSecondFlavorLabels);

                clone.insertBefore(secondWrapper, clone.firstChild);
                clone.insertBefore(modeWrapper, clone.firstChild);
            }
        }

        fields.appendChild(clone);
    }
    fields.appendChild(extras);

    title.textContent = displayTitle;
    if (description) {
        description.textContent = Array.from(itemContainer.querySelectorAll('p'))
            .find(paragraph => !paragraph.classList.contains('price'))
            ?.textContent.trim()
            || 'Escolha as opções e personalize seu pedido.';
    }
    if (hero) hero.classList.toggle('is-empty', !productImage);
    dialog.classList.toggle('has-no-product-image', !productImage);
    if (productImage) image.src = productImage;
    else image.removeAttribute('src');
    image.alt = displayTitle;
    image.classList.toggle('hidden', !productImage);

    let choiceGroupIndex = 0;
    fields.querySelectorAll('.product-options select').forEach(select => {
        const options = Array.from(select.options).filter(option => !option.disabled && option.value);
        if (options.length < 2 || options.length > 6) return;

        const field = select.closest('.mb-2') || select.parentElement;
        const groupLabel = field?.querySelector('.form-label')?.textContent.trim()
            || select.getAttribute('aria-label')
            || 'Escolha uma opção';
        const choiceGroup = document.createElement('div');
        choiceGroup.className = 'product-choice-options';
        choiceGroup.setAttribute('role', 'radiogroup');
        choiceGroup.setAttribute('aria-label', groupLabel);
        const radioName = `product-choice-${choiceGroupIndex++}`;

        options.forEach(option => {
            const label = document.createElement('label');
            label.className = 'product-choice-option';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = radioName;
            radio.value = option.value;
            radio.checked = option.value === select.value;
            radio.required = select.required;
            const text = document.createElement('span');
            text.textContent = option.textContent.trim();
            label.classList.toggle('is-selected', radio.checked);
            label.append(radio, text);
            radio.addEventListener('change', () => {
                if (!radio.checked) return;
                select.value = radio.value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
                choiceGroup.querySelectorAll('.product-choice-option').forEach(choice => {
                    choice.classList.toggle('is-selected', choice.contains(radio));
                });
            });
            choiceGroup.appendChild(label);
        });

        select.classList.add('product-option-source');
        select.tabIndex = -1;
        select.setAttribute('aria-hidden', 'true');
        select.insertAdjacentElement('afterend', choiceGroup);
    });

    const scrollContent = dialog.querySelector('.product-customizer-scroll');
    if (scrollContent) scrollContent.scrollTop = 0;

    const isDrink = categoryName.includes('bebida');
    let availableExtras = DEFAULT_PRODUCT_EXTRAS;
    if (itemContainer.dataset.productExtras) {
        try {
            const configuredExtras = JSON.parse(itemContainer.dataset.productExtras);
            availableExtras = Array.isArray(configuredExtras)
                ? configuredExtras
                : Object.values(configuredExtras || {});
        } catch (error) {
            console.error('Não foi possível ler os adicionais deste produto:', error);
            showToast('Não foi possível carregar os adicionais deste produto.');
            return;
        }
    }
    extraOptions.replaceChildren();
    availableExtras.forEach(additional => {
        if (!additional || typeof additional !== 'object') return;
        const name = String(additional.nome || '').trim();
        const price = Number(additional.preco);
        if (!name || !Number.isFinite(price) || price < 0) return;
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'productExtra';
        checkbox.value = name;
        checkbox.dataset.price = String(price);
        const amount = document.createElement('span');
        amount.textContent = `+ R$ ${formatPrice(price)}`;
        label.append(checkbox, document.createTextNode(` ${name} `), amount);
        extraOptions.append(label);
    });
    extras.classList.toggle('hidden', isDrink || !extraOptions.children.length);
    const isPizza = Boolean(itemContainer.querySelector('.pizza-size'));
    if (drinkComplementOptions) {
        drinkComplementOptions.classList.toggle('hidden', !isPizza || isDrink || !dynamicDrinkComplements.length);
        drinkComplementOptions.open = false;
        drinkComplementOptions.querySelectorAll('input[name="complementDrink"]').forEach(input => {
            input.checked = false;
        });
    }
    quantity.value = '1';
    confirmButton.textContent = action === 'checkout' ? 'Continuar para finalizar' : 'Adicionar ao carrinho';
    dialog.dataset.action = action;
    dialog.dataset.product = productName;
    dialog.dataset.image = productImage;
    dialog._itemContainer = itemContainer;
    dialog._sourceButton = button;
    updateProductCustomizerPrice(dialog);
    document.body.classList.add('cart-dialog-open');
    dialog.showModal();
}

/**
 * Executa a rotina da função initProductCustomizer, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initProductCustomizer() {
    const dialog = document.getElementById('productCustomizerDialog');
    const fields = document.getElementById('productCustomizerFields');
    const quantity = document.getElementById('productQuantity');
    const confirmButton = document.getElementById('confirmProductCustomizer');
    const closeButton = document.getElementById('closeProductCustomizer');
    const cancelButton = document.getElementById('cancelProductCustomizer');
    const decreaseButton = document.getElementById('decreaseProductQuantity');
    const increaseButton = document.getElementById('increaseProductQuantity');
    if (!dialog || !fields || !quantity || !confirmButton) return;

    dialog.addEventListener('close', function() {
        if (!document.querySelector('dialog[open]')) {
            document.body.classList.remove('cart-dialog-open');
        }
    });

    document.addEventListener('click', function(event) {
        const button = event.target.closest('.select-order, .add-to-cart');
        if (!button) return;
        event.preventDefault();
        openProductCustomizer(button, button.classList.contains('select-order') ? 'checkout' : 'cart');
    });

    /**
     * Define a função constante closeDialog, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const closeDialog = function() {
        if (dialog.open) dialog.close();
    };
    closeButton?.addEventListener('click', closeDialog);
    cancelButton?.addEventListener('click', closeDialog);
    decreaseButton?.addEventListener('click', function() {
        quantity.value = String(Math.max(1, Number(quantity.value || 1) - 1));
    });
    increaseButton?.addEventListener('click', function() {
        quantity.value = String(Math.min(20, Number(quantity.value || 1) + 1));
        updateProductCustomizerPrice(dialog);
    });
    quantity.addEventListener('change', function() {
        quantity.value = String(Math.min(20, Math.max(1, Math.floor(Number(quantity.value) || 1))));
        updateProductCustomizerPrice(dialog);
    });
    quantity.addEventListener('input', () => updateProductCustomizerPrice(dialog));
    fields.addEventListener('change', () => updateProductCustomizerPrice(dialog));
    fields.addEventListener('input', () => updateProductCustomizerPrice(dialog));
    document.getElementById('productExtras')?.addEventListener('change', () => updateProductCustomizerPrice(dialog));
    document.getElementById('drinkComplementOptions')?.addEventListener('change', () => updateProductCustomizerPrice(dialog));
    decreaseButton?.addEventListener('click', () => updateProductCustomizerPrice(dialog));

    confirmButton.addEventListener('click', function() {
        const itemContainer = dialog._itemContainer;
        const sourceButton = dialog._sourceButton;
        if (!itemContainer || !sourceButton) {
            showToast('Não foi possível identificar o produto selecionado.');
            return;
        }
        const optionsError = getProductOptionsError(fields);
        if (optionsError) {
            showToast(optionsError);
            return;
        }

        const selectedQuantity = Number(quantity.value);
        if (!Number.isInteger(selectedQuantity) || selectedQuantity < 1 || selectedQuantity > 20) {
            showToast('Selecione uma quantidade entre 1 e 20.');
            quantity.focus();
            return;
        }

        const productInfo = resolveProductInfo(sourceButton, dialog.dataset.product, fields);
        productInfo.quantity = selectedQuantity;
        const action = dialog.dataset.action;
        const drinks = itemContainer.querySelector('.pizza-size')
            ? Array.from(dialog.querySelectorAll('input[name="complementDrink"]:checked')).map(function(input) {
                return {
                    nome: input.value,
                    preco: Number(input.dataset.price),
                    image: input.dataset.image
                };
            })
            : [];
        dialog.close();
        completePizzaOrder(productInfo, action, drinks);
    });
}

// Atualiza o resumo do carrinho exibido na interface.
/**
 * Executa a rotina da função updateCartSummary, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updateCartSummary() {
    const cart = getCart();
    const cartBanner = document.querySelector('.cart-banner');
    const cartItemCount = document.getElementById('cartItemCount');
    const cartButtonTotal = document.getElementById('cartButtonTotal');
    const viewCartButton = document.getElementById('viewCartButton');
    const totalItems = cart.reduce((sum, item) => sum + item.quantidade, 0);
    const countLabel = `${totalItems} ${totalItems === 1 ? 'item' : 'itens'}`;
    const totalPrice = `R$ ${formatPrice(getCartTotal(cart))}`;

    if (cartItemCount) cartItemCount.textContent = String(totalItems);
    if (cartButtonTotal) cartButtonTotal.textContent = totalPrice;
    if (viewCartButton) viewCartButton.setAttribute('aria-label', `Ver carrinho: ${countLabel}, total ${totalPrice}`);
    cartBanner?.classList.toggle('is-empty', totalItems === 0);
}

// Inicializa o botão que leva para a página do carrinho.
/**
 * Executa a rotina da função initCartButton, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initCartButton() {
    const viewCartButton = document.getElementById('viewCartButton');
    const dialog = document.getElementById('quickCartDialog');
    const items = document.getElementById('quickCartItems');
    const total = document.getElementById('quickCartTotal');
    const checkout = document.getElementById('quickCartCheckout');
    if (!viewCartButton || !dialog || !items || !total || !checkout) return;

    const renderCart = () => {
        const cart = getCart();
        items.replaceChildren();
        total.textContent = `R$ ${formatPrice(getCartTotal(cart))}`;
        checkout.hidden = cart.length === 0;
        if (!cart.length) {
            const empty = document.createElement('p');
            empty.className = 'quick-cart-empty';
            empty.tabIndex = -1;
            empty.textContent = 'Seu carrinho está vazio. Escolha um produto no cardápio.';
            items.append(empty);
        }
        cart.forEach((item, index) => {
            const row = document.createElement('article');
            row.className = 'quick-cart-item';
            const title = document.createElement('strong');
            title.textContent = item.nome;
            const details = document.createElement('p');
            details.className = 'quick-cart-item-details';
            details.textContent = [
                item.size,
                item.crust ? `Borda: ${item.crust}` : '',
                Array.isArray(item.adicionais) && item.adicionais.length
                    ? `Adicionais: ${item.adicionais.map(extra => extra.nome).join(', ')}` : '',
                item.note ? `Observação: ${item.note}` : ''
            ].filter(Boolean).join(' • ');
            const price = document.createElement('p');
            price.textContent = `R$ ${formatPrice(Number(item.preco))} por unidade`;
            const actions = document.createElement('div');
            actions.className = 'quick-cart-item-actions';
            [['decrease', '−', 'Diminuir quantidade'], ['increase', '+', 'Aumentar quantidade'], ['remove', 'Remover', 'Remover']].forEach(([action, label, description]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = label;
                button.dataset.action = action;
                button.dataset.index = String(index);
                button.setAttribute('aria-label', `${description}: ${item.nome}`);
                if (action === 'decrease') button.disabled = Number(item.quantidade) <= 1;
                if (action === 'increase') button.disabled = Number(item.quantidade) >= 20;
                actions.append(button);
                if (action === 'decrease') {
                    const quantity = document.createElement('span');
                    quantity.textContent = String(item.quantidade);
                    quantity.setAttribute('aria-label', `Quantidade: ${item.quantidade}`);
                    actions.append(quantity);
                }
            });
            row.append(title, details, price, actions);
            items.append(row);
        });
    };

    viewCartButton.addEventListener('click', () => {
        renderCart();
        document.body.classList.add('cart-dialog-open');
        dialog.showModal();
    });
    document.getElementById('closeQuickCart')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (!document.querySelector('dialog[open]')) document.body.classList.remove('cart-dialog-open');
        if (viewCartButton.offsetParent) viewCartButton.focus();
        else document.getElementById('menuSearch')?.focus();
    });
    items.addEventListener('click', event => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        const cart = getCart();
        const index = Number(button.dataset.index);
        if (!Number.isInteger(index) || !cart[index]) return;
        if (button.dataset.action === 'remove') cart.splice(index, 1);
        else if (button.dataset.action === 'decrease' && cart[index].quantidade > 1) cart[index].quantidade--;
        else if (button.dataset.action === 'increase' && cart[index].quantidade < 20) cart[index].quantidade++;
        else return;
        saveCart(cart);
        renderCart();
        updateCartSummary();
        const focusTarget = button.dataset.action === 'remove'
            ? items.querySelector(`button[data-index="${Math.min(index, cart.length - 1)}"][data-action="remove"]`) || items.querySelector('.quick-cart-empty')
            : items.querySelector(`button[data-index="${index}"][data-action="${button.dataset.action}"]:not(:disabled)`) || items.querySelector(`button[data-index="${index}"][data-action="remove"]`);
        focusTarget?.focus();
    });
}

// Inicializa os botões de envio direto para o WhatsApp.
/**
 * Executa a rotina da função initWhatsAppButtons, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initWhatsAppButtons() {
    document.querySelectorAll('.whats').forEach(function(button) {
        button.addEventListener('click', function() {
            const product = button.getAttribute('data-product') || 'pizza';
            const price = button.getAttribute('data-price') || '';
            const image = button.getAttribute('data-image') || '';
            const message = buildWhatsAppMessage(product, price, null, null, image);
            const url = `https://wa.me/5587991683831?text=${encodeWhatsappText(message)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
        });
    });
}

function criarLinkDeRastreio(chaveRastreio) {
    const url = new URL('/rastreio.html', window.location.origin);
    url.searchParams.set('id', chaveRastreio);
    return url.href;
}

// Exibe uma mensagem temporária na tela para feedback do usuário.
/**
 * Executa a rotina da função showToast, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} message Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function showToast(message) {
    let toast = document.getElementById('toastNotification');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toastNotification';
        toast.className = 'toast-notification';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    if (toast.hideTimeout) {
        window.clearTimeout(toast.hideTimeout);
    }
    toast.hideTimeout = window.setTimeout(function() {
        toast.classList.remove('show');
    }, 3200);
}

// Atualiza o preview do pedido que aparece na página de checkout.
/**
 * Executa a rotina da função updateOrderPreview, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} text Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updateOrderPreview(text) {
    const preview = document.getElementById('orderPreview');
    const previewText = document.getElementById('previewText');
    if (!preview || !previewText) return;
    previewText.textContent = text;
    preview.classList.remove('hidden');
}

// Marca visualmente a opção de pagamento selecionada pelo usuário.
/**
 * Executa a rotina da função updatePaymentSelection, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updatePaymentSelection() {
    const trocoContainer = document.getElementById('trocoContainer');
    const trocoInput = document.getElementById('trocoPara');

    /**
     * Executa a rotina da função toggleTroco, responsável pela parte correspondente ao fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela execução da rotina.
     */
    function toggleTroco() {
        const pagamento = document.querySelector('input[name="pagamentos"]:checked')?.value;
        const isDinheiro = pagamento === 'À vista';
        if (trocoContainer) trocoContainer.classList.toggle('hidden', !isDinheiro);
        if (!isDinheiro && trocoInput) trocoInput.value = '';
    }

    document.querySelectorAll('.payment-option').forEach(function(option) {
        const input = option.querySelector('input');
        if (!input) return;
        option.classList.toggle('selected', input.checked);
        option.addEventListener('click', function() {
            input.checked = true;
            document.querySelectorAll('.payment-option').forEach(function(other) {
                other.classList.toggle('selected', other === option);
            });
            toggleTroco();
        });
    });

    toggleTroco();
}

// Controla a exibição do formulário conforme a opção de entrega escolhida.
/**
 * Executa a rotina da função initDeliverySelection, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initDeliverySelection() {
    const deliveryOptions = document.querySelectorAll('input[name="deliveryOption"]');
    const formCard = document.getElementById('checkoutFormCard');
    const formTitle = document.getElementById('formTitle');
    const addressFields = document.getElementById('addressFields');
    const ruaInput = document.getElementById('rua');
    const numeroInput = document.getElementById('numero');
    const bairroInput = document.getElementById('bairro');
    const deliveryDetails = document.getElementById('deliveryDetails');

    if (!deliveryOptions.length || !formCard) return;

    /**
     * Define a função constante toggleForm, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const toggleForm = () => {
        const selectedOption = document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery';
        const isDelivery = selectedOption === 'delivery';

        formCard.classList.remove('hidden');
        if (formTitle) {
            formTitle.textContent = isDelivery ? 'Dados para Delivery' : 'Dados para Retirada';
        }

        if (addressFields) {
            addressFields.classList.toggle('hidden', !isDelivery);
        }
        if (isDelivery && controleMapazona) {
            setTimeout(() => controleMapazona.invalidarTamanho(), 150);
        }
        if (deliveryDetails) {
            deliveryDetails.classList.toggle('hidden', !isDelivery);
            if (isDelivery) {
                deliveryDetails.textContent = entregaAtual.disponivel
                    ? `Delivery (${entregaAtual.zona}): taxa de R$ ${formatPrice(getDeliveryFee())} · estimativa de ${DELIVERY_ESTIMATE}.`
                    : 'Localização fora da área de entrega da zona Entregas em Garanhuns.';
            }
        }
        if (deliveryDetails) {
            deliveryDetails.classList.toggle('hidden', !isDelivery);
        }

        [ruaInput, numeroInput, bairroInput].forEach(function(input) {
            if (!input) return;
            const parentField = input.closest('.field-row');
            if (parentField) {
                parentField.classList.toggle('hidden', !isDelivery);
            }
            input.required = isDelivery;
        });

        renderCartTable('cartTableBody', 'cartTotal');
        const selectedProduct = getSelectedProduct();
        const selectedProductPrice = document.getElementById('selectedProductPrice');
        const selectedProductDeliveryFee = document.getElementById('selectedProductDeliveryFee');
        if (selectedProduct && selectedProductPrice) {
            const quantity = Number(selectedProduct.quantity) || 1;
            const subtotal = Number(String(selectedProduct.price || '0').replace(',', '.')) * quantity;
            const deliveryFee = isDelivery ? getDeliveryFee() : 0;
            selectedProductPrice.textContent = selectedProduct.price
                ? `Subtotal: R$ ${formatPrice(subtotal)} · Total: R$ ${formatPrice(subtotal + deliveryFee)}`
                : '';
            if (selectedProductDeliveryFee) {
                selectedProductDeliveryFee.textContent = isDelivery
                    ? `Taxa de entrega: R$ ${formatPrice(getDeliveryFee())} · estimativa de ${DELIVERY_ESTIMATE}.`
                    : '';
                selectedProductDeliveryFee.classList.toggle('hidden', !isDelivery);
            }
        }
    };

    deliveryOptions.forEach(function(input) {
        input.addEventListener('change', function() {
            toggleForm();
            formCard.querySelector('form')?.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });

    toggleForm();
}

// Inicializa a página de checkout, exibindo o resumo do pedido ou o carrinho conforme o estado.
/**
 * Executa a rotina da função initCheckoutPage, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initCheckoutPage() {
    const selectedProduct = getSelectedProduct();
    const cart = getCart();
    const summaryCard = document.getElementById('checkoutSummaryCard');
    const cartSection = document.getElementById('cartSection');
    const selectedImage = document.getElementById('selectedProductImage');
    const selectedName = document.getElementById('selectedProductName');
    const selectedDesc = document.getElementById('selectedProductDesc');
    const selectedPrice = document.getElementById('selectedProductPrice');
    const noProductMessage = document.getElementById('noProductMessage');
    const form = document.getElementById('checkoutForm');

    if (!controleMapazona && document.getElementById('mapa-entrega-zona')) {
        controleMapazona = inicializarMapaEntrega({
            onTaxaCalculada: (dadosEntrega) => {
                entregaAtual = dadosEntrega;
                renderCartTable('cartTableBody', 'cartTotal');

                const isDelivery = (document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery') === 'delivery';
                const deliveryDetails = document.getElementById('deliveryDetails');
                if (deliveryDetails && isDelivery) {
                    deliveryDetails.textContent = entregaAtual.disponivel
                        ? `Delivery (${entregaAtual.zona}): taxa de R$ ${formatPrice(getDeliveryFee())} · estimativa de ${DELIVERY_ESTIMATE}.`
                        : 'Localização fora da área de entrega da zona Entregas em Garanhuns.';
                }

                const selected = getSelectedProduct();
                const selectedPriceEl = document.getElementById('selectedProductPrice');
                const selectedFeeEl = document.getElementById('selectedProductDeliveryFee');
                if (selected && selectedPriceEl) {
                    const qty = Number(selected.quantity) || 1;
                    const sub = Number(String(selected.price || '0').replace(',', '.')) * qty;
                    const disc = calculateCouponDiscount(sub);
                    const fee = isDelivery ? getDeliveryFee() : 0;
                    selectedPriceEl.textContent = `Subtotal: R$ ${formatPrice(sub)}${disc ? ` · Desconto: R$ ${formatPrice(disc)}` : ''} · Total: R$ ${formatPrice(sub - disc + fee)}`;
                }
                if (selectedFeeEl && isDelivery) {
                    selectedFeeEl.textContent = entregaAtual.disponivel
                        ? `Taxa de entrega (${entregaAtual.zona}): R$ ${formatPrice(getDeliveryFee())} · estimativa de ${DELIVERY_ESTIMATE}.`
                        : 'Fora da área de entrega da zona Entregas.';
                }

                form?.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
    }

    if (cart.length > 0) {
        if (summaryCard) {
            summaryCard.classList.add('hidden');
        }
        if (cartSection) {
            cartSection.classList.remove('hidden');
            renderCartTable('cartTableBody', 'cartTotal');
        }
        if (noProductMessage) {
            noProductMessage.classList.add('hidden');
        }
        const removeButton = document.getElementById('removeProductButton');
        if (removeButton) {
            removeButton.classList.add('hidden');
        }
    } else if (selectedProduct && selectedProduct.product) {
        if (summaryCard) {
            summaryCard.classList.remove('hidden');
        }
        if (cartSection) {
            cartSection.classList.add('hidden');
        }
        const imageSrc = selectedProduct.image || '';
        if (selectedImage) {
            selectedImage.alt = selectedProduct.product;
            selectedImage.classList.toggle('hidden', !imageSrc);
            if (imageSrc) selectedImage.src = imageSrc;
            else selectedImage.removeAttribute('src');
        }
        selectedImage?.closest('.summary-image')?.classList.toggle('hidden', !imageSrc);
        if (selectedName) {
            selectedName.textContent = selectedProduct.product;
        }
        if (selectedDesc) {
            selectedDesc.textContent = selectedProduct.description || 'Seu pedido está quase pronto. Complete o endereço e envie pelo WhatsApp.';
        }
        if (selectedPrice) {
            const quantity = Number(selectedProduct.quantity) || 1;
            const total = Number(String(selectedProduct.price || '0').replace(',', '.')) * quantity;
            selectedPrice.textContent = selectedProduct.price
                ? `Total: R$ ${formatPrice(total)} (${quantity} ${quantity === 1 ? 'unidade' : 'unidades'})`
                : '';
        }
        if (noProductMessage) {
            noProductMessage.classList.add('hidden');
        }
        const removeButton = document.getElementById('removeProductButton');
        if (removeButton) {
            removeButton.classList.remove('hidden');
        }
    } else {
        if (summaryCard) {
            summaryCard.classList.add('hidden');
        }
        if (cartSection) {
            cartSection.classList.add('hidden');
        }
        if (noProductMessage) {
            noProductMessage.classList.remove('hidden');
        }
    }

    updatePaymentSelection();
    const couponInput = document.getElementById('couponInput');
    const couponButton = document.getElementById('applyCouponButton');
    const couponFeedback = document.getElementById('couponFeedback');
    const selectedProductPrice = document.getElementById('selectedProductPrice');
    const couponDiscountRow = document.getElementById('couponDiscountRow');
    const couponDiscountAmount = document.getElementById('couponDiscountAmount');

    /**
     * Define a função constante updateSelectedProductTotal, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const updateSelectedProductTotal = () => {
        const selected = getSelectedProduct();
        if (!selected || !selectedProductPrice) return;
        const quantity = Number(selected.quantity) || 1;
        const subtotal = Number(String(selected.price || '0').replace(',', '.')) * quantity;
        const isDelivery = (document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery') === 'delivery';
        const discount = calculateCouponDiscount(subtotal);
        selectedProductPrice.textContent = `Subtotal: R$ ${formatPrice(subtotal)}${discount ? ` · Desconto: R$ ${formatPrice(discount)}` : ''} · Total: R$ ${formatPrice(subtotal - discount + (isDelivery ? getDeliveryFee() : 0))}`;
        if (couponDiscountRow) couponDiscountRow.hidden = discount <= 0;
        if (couponDiscountAmount) couponDiscountAmount.textContent = `R$ ${formatPrice(discount)}`;
    };

    if (couponButton && couponInput && couponFeedback) {
        couponButton.addEventListener('click', async () => {
            const code = couponInput.value.trim().toUpperCase().replace(/\s+/g, '');
            couponFeedback.textContent = '';
            couponFeedback.classList.remove('text-danger');
            activeCheckoutCoupon = null;
            renderCartTable('cartTableBody', 'cartTotal');
            updateSelectedProductTotal();
            if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
                couponFeedback.textContent = 'Informe um código de cupom válido.';
                return;
            }
            couponButton.disabled = true;
            try {
                const snapshot = await get(ref(db, `cupons/${code}`));
                if (couponInput.value.trim().toUpperCase().replace(/\s+/g, '') !== code) return;
                const coupon = snapshot.val();
                if (!coupon || coupon.ativo === false) {
                    couponFeedback.textContent = 'Cupom inválido ou inativo.';
                    return;
                }
                const today = new Date();
                const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                const subtotal = getCart().length
                    ? getCartTotal(getCart())
                    : Number(String(getSelectedProduct()?.price || '0').replace(',', '.')) * (Number(getSelectedProduct()?.quantity) || 1);
                if (coupon.validade && coupon.validade < localDate) {
                    couponFeedback.textContent = 'Este cupom está fora da validade.';
                    return;
                }
                if (!subtotal || subtotal < Number(coupon.pedidoMinimo || 0)) {
                    couponFeedback.textContent = `O pedido mínimo para esse cupom é R$ ${formatPrice(Number(coupon.pedidoMinimo || 0))}.`;
                    return;
                }
                if ((coupon.tipo !== 'percentual' && coupon.tipo !== 'fixo') ||
                    !Number.isFinite(Number(coupon.valor)) || Number(coupon.valor) <= 0 ||
                    (coupon.tipo === 'percentual' && Number(coupon.valor) > 100)) {
                    throw new Error('O cupom cadastrado tem uma configuração inválida.');
                }
                activeCheckoutCoupon = { ...coupon, codigo: code };
                const discount = calculateCouponDiscount(subtotal);
                couponFeedback.textContent = `Cupom aplicado. Desconto de R$ ${formatPrice(discount)}.`;
                couponFeedback.classList.remove('text-danger');
                renderCartTable('cartTableBody', 'cartTotal');
                updateSelectedProductTotal();
                form?.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (error) {
                console.error('Erro ao validar cupom:', error);
                couponFeedback.textContent = 'Não foi possível validar o cupom. Tente novamente.';
                couponFeedback.classList.add('text-danger');
            } finally {
                couponButton.disabled = false;
            }
        });
        couponInput.addEventListener('input', () => {
            if (!activeCheckoutCoupon) return;
            activeCheckoutCoupon = null;
            couponFeedback.textContent = 'Aplique novamente o código atualizado.';
            renderCartTable('cartTableBody', 'cartTotal');
            updateSelectedProductTotal();
        });
    }

    if (form) {
        form.addEventListener('input', function() {
            const nome = document.getElementById('nome').value.trim();
            const sobrenome = document.getElementById('sobrenome').value.trim();
            const rua = document.getElementById('rua').value.trim();
            const numero = document.getElementById('numero').value.trim();
            const bairro = document.getElementById('bairro').value.trim();
            const referencia = document.getElementById('referencia').value.trim();
            const pagamento = document.querySelector('input[name="pagamentos"]:checked')?.value || 'Não informado';
            const deliveryOption = document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery';
            const cart = getCart();
            const customerName = [nome, sobrenome].filter(Boolean).join(' ');
            const isDelivery = deliveryOption === 'delivery';
            const addressText = isDelivery ? `${rua || '...'}, ${numero || '...'}, ${bairro || '...'}` : 'Retirada no estabelecimento';
            const referenceDetails = isDelivery && referencia ? `\nReferência: ${referencia}` : '';
            let previewText;

            if (cart.length > 0) {
                const itemsText = cart.map(item => `- ${item.nome} x${item.quantidade} — R$ ${formatPrice(item.preco * item.quantidade)}`).join('\n');
                const deliveryDetails = isDelivery
                    ? `\nTaxa de entrega: R$ ${formatPrice(getDeliveryFee())}\nPrevisão: ${DELIVERY_ESTIMATE}`
                    : '';
                const discount = calculateCouponDiscount(getCartTotal(cart));
                const discountDetails = discount ? `\nDesconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}` : '';
                previewText = `Cliente: ${customerName || 'cliente'}!\nForma de entrega: ${isDelivery ? 'Delivery' : 'Retirada'}\nItens:\n${itemsText}${deliveryDetails}${discountDetails}\nTotal: R$ ${formatPrice(getCartTotal(cart) - discount + (isDelivery ? getDeliveryFee() : 0))}\nEndereço: ${addressText}${referenceDetails}\nPagamento: ${pagamento}`;
            } else {
                const product = selectedProduct?.product || 'Nenhum produto selecionado';
                const price = selectedProduct?.price || '';
                const quantity = Number(selectedProduct?.quantity) || 1;
                const subtotal = Number(String(price || '0').replace(',', '.')) * quantity;
                const deliveryDetails = isDelivery
                    ? `\nTaxa de entrega: R$ ${formatPrice(getDeliveryFee())}\nPrevisão: ${DELIVERY_ESTIMATE}`
                    : '';
                const discount = calculateCouponDiscount(subtotal);
                const discountDetails = discount ? `\nDesconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}` : '';
                previewText = `Cliente: ${customerName || 'cliente'}!\nForma de entrega: ${isDelivery ? 'Delivery' : 'Retirada'}\nProduto: ${product} x${quantity}${price ? `${deliveryDetails}${discountDetails}\nTotal: R$ ${formatPrice(subtotal - discount + (isDelivery ? getDeliveryFee() : 0))}` : ''}\nEndereço: ${addressText}${referenceDetails}\nPagamento: ${pagamento}`;
            }

            updateOrderPreview(previewText);
        });

        form.addEventListener('submit', async function(event) {
            event.preventDefault();
            if (form.dataset.orderSubmitting === 'true') return;
            const user = auth.currentUser;
            if (!user) {
                window.location.replace('/login.html?next=%2Fendepagam.html');
                return;
            }

            const nome = document.getElementById('nome').value.trim();
            const sobrenome = document.getElementById('sobrenome').value.trim();
            const contato = document.getElementById('contato').value.trim();
            const rua = document.getElementById('rua').value.trim();
            const numero = document.getElementById('numero').value.trim();
            const bairro = document.getElementById('bairro').value.trim();
            const referencia = document.getElementById('referencia').value.trim();
            const pagamento = document.querySelector('input[name="pagamentos"]:checked')?.value || 'Não informado';
            const deliveryOption = document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery';
            const isDelivery = deliveryOption === 'delivery';

            const trocoRaw = document.getElementById('trocoPara')?.value.trim() || '';
            let trocoPara = null;
            if (pagamento === 'À vista' && trocoRaw) {
            const parsedTroco = parseFloat(trocoRaw.replace(/\./g, '').replace(',', '.'));
            if (Number.isFinite(parsedTroco) && parsedTroco > 0) {
            trocoPara = Math.round(parsedTroco * 100) / 100;
            }
            }

            if (deliveryOption !== 'delivery' && deliveryOption !== 'retirada') {
                showToast('Selecione Delivery ou Retirada para continuar.');
                return;
            }

            if (!nome || !sobrenome || !contato) {
                showToast('Preencha nome, sobrenome e contato para concluir o pedido.');
                return;
            }

            if (isDelivery && (!rua || !numero || !bairro)) {
                showToast('Preencha rua, número e bairro para delivery.');
                return;
            }

            if (isDelivery && !entregaAtual.disponivel) {
                showToast('O ponto selecionado está fora da área de entrega da zona Entregas em Garanhuns.');
                return;
            }

            if (isDelivery && referencia.length > 120) {
                showToast('A referência do endereço deve ter no máximo 120 caracteres.');
                return;
            }

            const cart = getCart();
            const customerName = [nome, sobrenome].filter(Boolean).join(' ');
            const selectedProduct = getSelectedProduct();
            const orderItems = cart.length > 0
                ? cart.map(item => ({
                    nome: typeof item?.nome === 'string' ? item.nome : '',
                    preco: Math.round(Number(item?.preco) * 100) / 100,
                    quantidade: Number(item?.quantidade),
                    size: typeof item?.size === 'string' ? item.size : '',
                    crust: typeof item?.crust === 'string' ? item.crust : '',
                    note: typeof item?.note === 'string' ? item.note : '',
                    ...metadadosAdicionaisPedido(item)
                }))
                : selectedProduct
                    ? [{
                        nome: selectedProduct.product,
                        preco: Math.round(Number(String(selectedProduct.price || '0').replace(',', '.')) * 100) / 100,
                        quantidade: Number(selectedProduct.quantity) || 1,
                        size: typeof selectedProduct.size === 'string' ? selectedProduct.size : '',
                        crust: typeof selectedProduct.crust === 'string' ? selectedProduct.crust : '',
                        note: typeof selectedProduct.note === 'string' ? selectedProduct.note : '',
                        ...metadadosAdicionaisPedido(selectedProduct)
                    }]
                    : [];
            if (!orderItems.length || orderItems.length > 30 || orderItems.some(item =>
                typeof item.nome !== 'string' || !item.nome.trim() || item.nome.length > 180 ||
                !Number.isFinite(item.preco) || item.preco <= 0 || item.preco > 50000 ||
                !Number.isInteger(item.quantidade) || item.quantidade < 1 || item.quantidade > 20 ||
                typeof item.size !== 'string' || typeof item.crust !== 'string' || typeof item.note !== 'string' ||
                item.size.length > 40 || item.crust.length > 40 || item.note.length > 180 ||
                (item.adicionais !== undefined && (
                    !Array.isArray(item.adicionais) || item.adicionais.length > 20 ||
                    item.adicionais.some(adicional =>
                        !adicional.nome || adicional.nome.length > 80 ||
                        !Number.isFinite(adicional.preco) || adicional.preco < 0 || adicional.preco > 50000
                    )
                )) ||
                (item.bordaPreco !== undefined &&
                    (!Number.isFinite(item.bordaPreco) || item.bordaPreco < 0 || item.bordaPreco > 50000))
            )) {
                showToast('Confira os produtos e quantidades do pedido antes de continuar.');
                return;
            }

            const subtotalCentavos = orderItems.reduce(
                (sum, item) => sum + Math.round(item.preco * 100) * item.quantidade,
                0
            );
            form.dataset.orderSubmitting = 'true';
            const submitButton = form.querySelector('[type="submit"]');
            if (submitButton) submitButton.disabled = true;

            if (activeCheckoutCoupon) {
                let currentCoupon;
                try {
                    currentCoupon = (await get(ref(db, `cupons/${activeCheckoutCoupon.codigo}`))).val();
                } catch (error) {
                    delete form.dataset.orderSubmitting;
                    if (submitButton) submitButton.disabled = false;
                    console.error('Erro ao confirmar o cupom antes do pedido:', error);
                    showToast('Não foi possível confirmar o cupom. Verifique sua conexão e tente novamente.');
                    return;
                }
                const today = new Date();
                const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                if (!currentCoupon || currentCoupon.ativo === false ||
                    (currentCoupon.validade && currentCoupon.validade < localDate) ||
                    subtotalCentavos / 100 < Number(currentCoupon.pedidoMinimo || 0) ||
                    (currentCoupon.tipo !== 'percentual' && currentCoupon.tipo !== 'fixo') ||
                    !Number.isFinite(Number(currentCoupon.valor)) || Number(currentCoupon.valor) <= 0 ||
                    (currentCoupon.tipo === 'percentual' && Number(currentCoupon.valor) > 100)) {
                    activeCheckoutCoupon = null;
                    showToast('O cupom não está mais válido para este pedido. Aplique-o novamente.');
                    renderCartTable('cartTableBody', 'cartTotal');
                    updateSelectedProductTotal();
                    delete form.dataset.orderSubmitting;
                    if (submitButton) submitButton.disabled = false;
                    return;
                }
                activeCheckoutCoupon = { ...currentCoupon, codigo: activeCheckoutCoupon.codigo };
            }
            const discount = calculateCouponDiscount(subtotalCentavos / 100);
            const discountCentavos = Math.round(discount * 100);
            const totalCentavos = subtotalCentavos - discountCentavos + (isDelivery ? getDeliveryFeeCents() : 0);
            if (!Number.isSafeInteger(totalCentavos) || totalCentavos <= 0 || totalCentavos > 100000000) {
                showToast('O total do pedido está fora do limite permitido.');
                delete form.dataset.orderSubmitting;
                if (submitButton) submitButton.disabled = false;
                return;
            }

            let chaveRastreio;
            try {
                const pedidoRef = push(ref(db, 'pedidos'));
                chaveRastreio = pedidoRef.key;
                if (!chaveRastreio) throw new Error('Não foi possível gerar o código de rastreio.');
                const pedidoId = `#${chaveRastreio.slice(-10).toUpperCase()}`;

                const dadosPedido = {
                id: pedidoId,
                clienteUid: user.uid,
                cliente: customerName,
                contato: contato,
                entrega: isDelivery ? 'Delivery' : 'Retirada',
                endereco: isDelivery
                ? `${rua}, Nº ${numero}, Bairro: ${bairro}`
                : 'Retirada no estabelecimento',
                ...(isDelivery && referencia ? { referencia } : {}),
                taxaEntrega: isDelivery ? getDeliveryFeeCents() / 100 : 0,
                ...(isDelivery ? { zonaEntrega: entregaAtual.zona } : {}),
                ...(isDelivery && entregaAtual.lat && entregaAtual.lng
                ? { localizacaoMaps: `https://www.google.com/maps?q=${entregaAtual.lat},${entregaAtual.lng}` }
                : {}),
                pagamento: pagamento,
                ...(trocoPara !== null ? { trocoPara } : {}),
                itens: orderItems,
                total: totalCentavos / 100,
                ...(discount > 0 ? { cupom: activeCheckoutCoupon.codigo, desconto: discount } : {}),
                status: 'Recebido',
                timestamp: Date.now()
                };
                const addressInfo = isDelivery ? { rua, numero, bairro, referencia } : null;
                let message = buildWhatsAppMessageFromCart(orderItems, addressInfo, pagamento, customerName, isDelivery, discount);
                if (trocoPara !== null) {
                const valorDevolver = Math.max(0, trocoPara - (totalCentavos / 100));
                message += `\n- Troco para: R$ ${formatPrice(trocoPara)} (levar R$ ${formatPrice(valorDevolver)})`;
                }
                message += `\n\n*Número do Pedido:* ${pedidoId}`;
                message += '\n*Valores sujeitos à confirmação da equipe.*';
                message += '\n*Acompanhe seu pedido em tempo real:*';
                message += `\n${criarLinkDeRastreio(chaveRastreio)}`;
                sessionStorage.setItem(`whatsappOrder:${chaveRastreio}`, message);

                await update(ref(db), {
                    [`pedidos/${chaveRastreio}`]: dadosPedido,
                    [`rastreamento/${chaveRastreio}`]: {
                        id: pedidoId,
                        clienteUid: user.uid,
                        status: 'Recebido',
                        timestamp: dadosPedido.timestamp,
                        pagamento: dadosPedido.pagamento,
                        ...(dadosPedido.pagamento === 'Pix' || dadosPedido.trocoPara ? { total: dadosPedido.total } : {}),
                        ...(dadosPedido.trocoPara ? { trocoPara: dadosPedido.trocoPara } : {})
                    }
                });

                clearCart();
                clearSelectedProduct();

                window.location.href = `/rastreio.html?id=${encodeURIComponent(chaveRastreio)}`;
            } catch (error) {
                delete form.dataset.orderSubmitting;
                if (submitButton) submitButton.disabled = false;
                if (chaveRastreio) {
                    try {
                        sessionStorage.removeItem(`whatsappOrder:${chaveRastreio}`);
                    } catch (storageError) {
                        console.error('Não foi possível limpar a mensagem pendente do WhatsApp:', storageError);
                    }
                }
                console.error('Não foi possível registrar o pedido ou preparar o envio pelo WhatsApp:', error);
                showToast(/PERMISSION_DENIED|permission-denied/i.test(`${error.code || ''} ${error.message || ''}`)
                    ? 'O Firebase bloqueou este pedido. Publique as regras atualizadas do Realtime Database e tente novamente.'
                    : 'Não foi possível registrar o pedido. Verifique sua conexão e tente novamente.');
            }
        });
    }

    const clearCartButton = document.getElementById('clearCartButton');
    if (clearCartButton) {
        clearCartButton.addEventListener('click', function() {
            clearCart();
            activeCheckoutCoupon = null;
            if (couponInput) couponInput.value = '';
            if (couponFeedback) couponFeedback.textContent = '';
            if (couponDiscountRow) couponDiscountRow.hidden = true;
            if (cartSection) {
                cartSection.classList.add('hidden');
            }
            if (summaryCard && selectedProduct && selectedProduct.product) {
                summaryCard.classList.remove('hidden');
            }
            if (noProductMessage) {
                noProductMessage.classList.add('hidden');
            }
            showToast('Carrinho limpo.');
        });
    }

    const removeProductButton = document.getElementById('removeProductButton');
    if (removeProductButton) {
        removeProductButton.addEventListener('click', function() {
            clearSelectedProduct();
            location.reload();
        });
    }
}

// Inicializa todos os componentes da página quando o DOM estiver pronto.
document.addEventListener('DOMContentLoaded', function() {
    const btnHamburger = document.getElementById('btn-hamburger');
    const navMenu = document.getElementById('nav-menu');

    if (btnHamburger && navMenu) {
        /**
         * Define a função constante fecharMenu, usada como operação do fluxo da aplicação.
         * @returns {unknown} Resultado produzido pela função.
         */
        const fecharMenu = () => {
            navMenu.classList.remove('active');
            btnHamburger.setAttribute('aria-expanded', 'false');
            btnHamburger.setAttribute('aria-label', 'Abrir menu');
        };

        btnHamburger.addEventListener('click', event => {
            event.stopPropagation();
            const aberto = navMenu.classList.toggle('active');
            btnHamburger.setAttribute('aria-expanded', String(aberto));
            btnHamburger.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
        });

        document.addEventListener('click', event => {
            if (!navMenu.contains(event.target) && !btnHamburger.contains(event.target)) {
                fecharMenu();
            }
        });

        navMenu.addEventListener('click', event => {
            if (event.target.closest('a')) fecharMenu();
        });

        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !navMenu.classList.contains('active')) return;
            fecharMenu();
            btnHamburger.focus();
        });
    }

    if (document.querySelector('.menu .grid') && document.querySelector('.menu .category-navigation')) {
        cardapioInicialCarregado = false;
    }
    if (document.querySelector('.menu')) initAvailableCoupons();
    initMenuExperience();
    initDynamicFirebaseMenu();
    initProductCustomizer();
    initCartButton();
    updateCartSummary();
    initWhatsAppButtons();
    initDeliverySelection();
    if (document.getElementById('checkoutForm')) {
        onAuthStateChanged(auth, async user => {
            if (!user) {
                window.location.replace('/login.html?next=%2Fendepagam.html');
                return;
            }

            const contact = document.getElementById('contato');
            try {
                const profile = (await get(ref(db, `clientes/${user.uid}`))).val();
                if (!profile?.telefone) {
                    window.location.replace('/login.html?next=%2Fendepagam.html&mode=register');
                    return;
                }
                if (contact) contact.value = profile.telefone;
            } catch (error) {
                console.error('Não foi possível validar o telefone cadastrado:', error);
                const authError = document.getElementById('checkoutAuthError');
                if (authError) {
                    if (/PERMISSION_DENIED|permission-denied/i.test(`${error.code || ''} ${error.message || ''}`)) {
                        authError.querySelector('p').textContent =
                            'O Firebase bloqueou a leitura do seu cadastro. Publique as regras atualizadas do Realtime Database e recarregue esta página.';
                    }
                    authError.classList.remove('hidden');
                }
                return;
            }
            initCheckoutPage();
            initAvailableCoupons();
        });
    }
});

// Mantém os cupons públicos sincronizados com o painel e com a data local.
function initAvailableCoupons() {
    const section = document.getElementById('availableCoupons');
    const list = document.getElementById('availableCouponsList');
    const feedback = document.getElementById('availableCouponsFeedback');
    const count = document.getElementById('availableCouponsCount');
    if (!section || !list || !feedback || !count) return;
    if (section.dataset.initialized === 'true') return;
    section.dataset.initialized = 'true';
    const applyMode = section.dataset.couponMode === 'apply';

    let coupons = {};
    let lastDate = '';
    const localDate = () => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    };

    const render = () => {
        const today = localDate();
        lastDate = today;
        const available = Object.entries(coupons).filter(([code, coupon]) => {
            const value = Number(coupon?.valor);
            const minimum = Number(coupon?.pedidoMinimo || 0);
            return /^[A-Z0-9_-]{3,32}$/.test(code) && coupon && typeof coupon === 'object'
                && coupon.ativo !== false
                && (!coupon.validade || (typeof coupon.validade === 'string'
                    && /^\d{4}-\d{2}-\d{2}$/.test(coupon.validade) && coupon.validade >= today))
                && (coupon.tipo === 'fixo' || coupon.tipo === 'percentual')
                && Number.isFinite(value) && value > 0
                && (coupon.tipo !== 'percentual' || value <= 100)
                && Number.isFinite(minimum) && minimum >= 0;
        });

        list.replaceChildren();
        feedback.textContent = '';
        section.hidden = available.length === 0;
        count.textContent = available.length === 1 ? '1 oferta' : `${available.length} ofertas`;
        available.forEach(([code, coupon]) => {
            const card = document.createElement('article');
            card.className = 'available-coupon';

            const discount = document.createElement('p');
            discount.className = 'available-coupon-discount';
            discount.textContent = coupon.tipo === 'percentual'
                ? `${Number(coupon.valor).toLocaleString('pt-BR')}% OFF`
                : `R$ ${formatPrice(Number(coupon.valor))} OFF`;

            const codeLabel = document.createElement('p');
            codeLabel.className = 'available-coupon-code';
            codeLabel.textContent = code;

            const conditions = document.createElement('p');
            conditions.className = 'available-coupon-conditions';
            const minimum = Number(coupon.pedidoMinimo || 0);
            const details = [minimum > 0 ? `Mínimo de R$ ${formatPrice(minimum)}` : 'Sem pedido mínimo'];
            if (coupon.validade) {
                const [year, month, day] = coupon.validade.split('-');
                details.push(`Até ${day}/${month}/${year}`);
            }
            conditions.textContent = details.join(' · ');

            const copyButton = document.createElement('button');
            copyButton.type = 'button';
            copyButton.className = 'available-coupon-copy';
            copyButton.textContent = applyMode ? 'Usar cupom' : 'Copiar código';
            copyButton.setAttribute('aria-label', `${applyMode ? 'Usar' : 'Copiar'} cupom ${code}`);
            copyButton.addEventListener('click', async () => {
                if (applyMode) {
                    const input = document.getElementById('couponInput');
                    const button = document.getElementById('applyCouponButton');
                    if (!input || !button) {
                        console.error('Controles de cupom do checkout não encontrados.');
                        feedback.textContent = 'Não foi possível selecionar o cupom. Tente digitá-lo.';
                        return;
                    }
                    if (button.disabled) {
                        feedback.textContent = 'Aguarde a validação do cupom anterior.';
                        return;
                    }
                    input.value = code;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    button.click();
                    return;
                }
                try {
                    if (!navigator.clipboard?.writeText) throw new Error('Área de transferência indisponível.');
                    await navigator.clipboard.writeText(code);
                    feedback.textContent = `Cupom ${code} copiado. Aplique no fechamento do pedido.`;
                } catch (error) {
                    console.error('Não foi possível copiar o cupom:', error);
                    feedback.textContent = `Não foi possível copiar. Selecione e copie o código ${code} manualmente.`;
                }
            });
            card.append(discount, codeLabel, conditions, copyButton);
            list.append(card);
        });
    };

    onValue(ref(db, 'cupons'), snapshot => {
        const value = snapshot.val();
        coupons = value && typeof value === 'object' ? value : {};
        render();
    }, error => {
        console.error('Não foi possível carregar os cupons:', error);
        coupons = {};
        lastDate = '';
        list.replaceChildren();
        section.hidden = false;
        count.textContent = 'Indisponível no momento';
        feedback.textContent = 'Não foi possível carregar os cupons. Tente novamente mais tarde.';
    });

    window.setInterval(() => {
        if (lastDate && lastDate !== localDate()) render();
    }, 60_000);
}

/**
 * Executa a rotina da função initMenuExperience, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initMenuExperience() {
    const searchInput = document.getElementById('menuSearch');
    const emptyState = document.getElementById('menuEmptyState');
    const searchSummary = document.getElementById('menuSearchSummary');
    const categoryNavigation = document.querySelector('.category-navigation');
    let selectedCategory = '';
    const products = Array.from(document.querySelectorAll('.menu-category .carousel-item'));

    products.forEach(function(product) {
        const title = product.querySelector('h3');
        if (!title) return;
        const productName = title.textContent.trim();
        const noteInput = product.querySelector('.pizza-note');
        if (noteInput && !noteInput.hasAttribute('aria-label')) {
            noteInput.setAttribute('aria-label', `Observação para ${productName}`);
        }

        const sizeOption = product.querySelector('.pizza-size option[data-price], .product-size option[data-price], .esfirra-size option[data-price], .esfirra-doce-size option[data-price], .batata-frita-size option[data-price]');
        const hasSizeSelector = product.querySelector('.pizza-size, .product-size, .esfirra-size, .esfirras-doces-size');
        if ((sizeOption || hasSizeSelector) && !product.querySelector('.price')) {
            const price = document.createElement('p');
            price.className = 'price';
            price.textContent = sizeOption
                ? `A partir de ${new Intl.NumberFormat('pt-BR', {
                    style: 'currency',
                    currency: 'BRL'
                }).format(Number(sizeOption.dataset.price))}`
                : 'A partir de R$ 6,99';
            title.insertAdjacentElement('afterend', price);
        }

        if (product.dataset.popular === 'true') {
            const badge = document.createElement('span');
            badge.className = 'product-badge';
            badge.textContent = 'Mais vendido';
            product.prepend(badge);
        }
    });

    if (searchInput && emptyState) {
        searchInput.addEventListener('input', function() {
            const query = normalizeMenuText(searchInput.value.trim());
            let visibleCount = 0;
            const currentProducts = document.querySelectorAll('.menu-category .carousel-item');
            const categories = document.querySelectorAll('.menu-category');
            if (selectedCategory && !Array.from(categories).some(category => category.dataset.category === selectedCategory)) {
                selectedCategory = '';
            }

            currentProducts.forEach(function(product) {
                const searchableText = Array.from(product.querySelectorAll('h3, p:not(.price)'))
                    .map(element => element.textContent)
                    .join(' ');
                const category = product.closest('.menu-category');
                const matches = (!selectedCategory || category?.dataset.category === selectedCategory)
                    && (!query || normalizeMenuText(searchableText).includes(query));
                product.hidden = !matches;
                product.classList.toggle('is-search-match', Boolean(query) && matches);
                if (matches) visibleCount += 1;
            });

            categories.forEach(function(category) {
                category.hidden = !category.querySelector('.carousel-item:not([hidden])');
            });

            if (currentProducts.length === 0) {
                emptyState.textContent = 'O cardápio está sendo preparado. Volte em breve.';
                emptyState.hidden = false;
            } else {
                emptyState.textContent = 'Nenhum produto encontrado. Tente outro sabor ou ingrediente.';
                emptyState.hidden = visibleCount > 0;
            }
            if (searchSummary) {
                searchSummary.hidden = !query && !selectedCategory;
                searchSummary.textContent = `${visibleCount} ${visibleCount === 1 ? 'produto encontrado' : 'produtos encontrados'}`;
            }
            categoryNavigation?.querySelectorAll('a[data-category-filter]').forEach(link => {
                const active = link.dataset.categoryFilter === selectedCategory;
                link.classList.toggle('is-active', active);
                if (active) link.setAttribute('aria-current', 'true');
                else link.removeAttribute('aria-current');
            });
        });
    }

    categoryNavigation?.addEventListener('click', function(event) {
        const link = event.target.closest('a[data-category-filter]');
        if (!link) return;
        event.preventDefault();
        selectedCategory = link.dataset.categoryFilter;
        searchInput?.dispatchEvent(new Event('input'));
    });

    initStoreStatus();
}

/**
 * Executa a rotina da função initDynamicFirebaseMenu, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initDynamicFirebaseMenu() {
    const menu = document.querySelector('.menu');
    if (!menu) return;
    const grids = Array.from(menu.querySelectorAll('.grid'));
    const grid = grids[0];
    const navigation = menu.querySelector('.category-navigation');
    const status = document.getElementById('dynamicMenuStatus');
    if (!grids.length || !navigation) return;
    cardapioInicialCarregado = false;

    let products = {};
    let sections = {};
    let offers = {};
    let combos = {};
    /**
     * Define a função constante render, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const render = () => {
        const availableProducts = Object.entries(products || {})
            .filter(([, product]) => product && product.disponivel !== false)
            .map(([id, product]) => ({ id, ...product }));
        const availableOffers = Object.entries(offers || {})
            .filter(([, offer]) => offer && offer.disponivel !== false)
            .map(([id, offer]) => ({ id, ...offer, dynamicType: 'offer' }));
        const availableCombos = Object.entries(combos || {})
            .filter(([, combo]) => combo && combo.disponivel !== false)
            .map(([id, combo]) => ({ id, ...combo, categoria: 'Combos', dynamicType: 'combo' }));
        updateDynamicDrinkComplements(availableProducts);
        grids.forEach(menuGrid => {
            menuGrid.querySelectorAll('[data-dynamic-category]').forEach(section => section.remove());
        });
        navigation.querySelectorAll('[data-dynamic-link]').forEach(link => link.remove());
        grids.forEach(menuGrid => {
            menuGrid.querySelectorAll('.menu-category:not([data-dynamic-category])').forEach(section => section.remove());
        });
        navigation.querySelectorAll('a:not([data-dynamic-link])').forEach(link => link.remove());
        const allLink = document.createElement('a');
        allLink.href = '#menuGrid';
        allLink.textContent = 'Todas';
        allLink.dataset.dynamicLink = 'true';
        allLink.dataset.categoryFilter = '';
        navigation.append(allLink);

        const featuredItems = [...availableOffers, ...availableCombos];
        if (featuredItems.length) {
            const section = document.createElement('article');
            section.className = 'grid-carousel menu-category featured-menu-category';
            section.id = 'dynamic-featured';
            section.dataset.dynamicCategory = 'featured';
            section.dataset.category = 'Destaques';
            const title = document.createElement('h3');
            title.className = 'menu-category-title';
            title.textContent = 'Ofertas e Combos Promocionais';
            const carousel = document.createElement('div');
            carousel.className = 'carousel slide';
            const inner = document.createElement('div');
            inner.className = 'carousel-inner';
            featuredItems.forEach(item => {
                const card = document.createElement('div');
                card.className = 'carousel-item';
                card.dataset.productId = item.id;
                card.dataset.halfAndHalf = item.permiteMeioAMeio === false ? 'false' : 'true';
                if (item.adicionaisDefinidos === true || item.adicionais !== undefined) {
                    card.dataset.productExtras = JSON.stringify(item.adicionais || {});
                }
                const fallback = item.dynamicType === 'combo' ? '/imagens/combo.webp' : '';
                const imageUrl = String(item.imagemUrl || fallback).trim();
                const image = imageUrl ? document.createElement('img') : null;
                if (image) {
                    image.className = 'd-block w-100';
                    image.src = imageUrl;
                    image.alt = item.nome || 'Produto';
                    image.loading = 'lazy';
                    image.onerror = () => {
                        if (fallback && image.getAttribute('src') !== fallback) image.src = fallback;
                        else image.remove();
                    };
                }
                const name = document.createElement('h3');
                name.textContent = item.nome || 'Produto';
                const description = document.createElement('p');
                const componentNames = Array.isArray(item.componentes)
                    ? item.componentes.map(component => component.nome).filter(Boolean).join(' + ')
                    : '';
                description.textContent = item.descricao || componentNames || 'Oferta por tempo limitado.';
                if (image) card.append(image);
                if (item.dynamicType === 'offer') {
                    const oldPrice = document.createElement('p');
                    oldPrice.className = 'price original-price';
                    oldPrice.textContent = `De ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(item.precoOriginal) || 0)}`;
                    card.append(name, description, oldPrice);
                } else {
                    card.append(name, description);
                }
                const price = document.createElement('p');
                price.className = 'price featured-price';
                price.textContent = `Por ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(item.preco) || 0)}`;
                const actions = document.createElement('div');
                actions.className = 'product-actions';
                const add = document.createElement('button');
                add.type = 'button';
                add.className = 'btn btn-outline-secondary add-to-cart';
                add.textContent = 'Adicionar ao carrinho';
                add.dataset.product = item.nome || 'Produto';
                add.dataset.price = String(Number(item.preco) || 0);
                add.dataset.image = imageUrl;
                actions.append(price, add);
                card.append(actions);
                inner.append(card);
            });
            carousel.append(inner);
            section.append(title, carousel);
            grid.prepend(section);
            const link = document.createElement('a');
            link.href = '#dynamic-featured';
            link.textContent = 'Ofertas e Combos';
            link.dataset.dynamicLink = 'true';
            link.dataset.categoryFilter = 'Destaques';
            navigation.append(link);
        }

        const categories = Object.entries(sections || {})
            .filter(([, section]) => section && section.ativo !== false && typeof section.nome === 'string' && section.nome.trim())
            .map(([id, section]) => ({ key: section.nome, label: section.nome, id, order: Number(section.ordem) || 0 }));
        const inactiveNames = new Set(Object.values(sections || {})
            .filter(section => section && section.ativo === false)
            .map(section => String(section.nome || '').trim().toLocaleLowerCase('pt-BR')));
        const knownNames = new Set(categories.map(category => category.key.toLocaleLowerCase('pt-BR')));
        availableProducts.forEach(item => {
            const name = String(item.categoria || 'Outros').trim() || 'Outros';
            const normalized = name.toLocaleLowerCase('pt-BR');
            if (inactiveNames.has(normalized)) return;
            if (knownNames.has(normalized)) return;
            knownNames.add(normalized);
            categories.push({ key: name, label: name, id: name, order: Number.MAX_SAFE_INTEGER });
        });
        categories.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'));

        categories.forEach((category, index) => {
            const items = availableProducts.filter(item =>
                String(item.categoria || 'Outros').trim() === category.key
            );
            if (!items.length) return;
            const sectionId = `dynamic-category-${index}`;
            const section = document.createElement('article');
            section.className = 'grid-carousel menu-category';
            section.id = sectionId;
            section.dataset.dynamicCategory = category.key;
            section.dataset.category = category.key;
            const title = document.createElement('h3');
            title.className = 'menu-category-title';
            title.textContent = category.label;
            const carousel = document.createElement('div');
            carousel.className = 'carousel slide';
            const inner = document.createElement('div');
            inner.className = 'carousel-inner';

            items.forEach(item => {
                const card = document.createElement('div');
                card.className = 'carousel-item';
                card.dataset.productId = item.id;
                card.dataset.halfAndHalf = item.permiteMeioAMeio === false ? 'false' : 'true';
                if (item.adicionaisDefinidos === true || item.adicionais !== undefined) {
                    card.dataset.productExtras = JSON.stringify(item.adicionais || {});
                }
                if (item.popular === true) {
                    const badge = document.createElement('span');
                    badge.className = 'product-badge';
                    badge.textContent = 'Mais vendido';
                    card.append(badge);
                }
                const imageUrl = String(item.imagemUrl || '').trim();
                const image = imageUrl ? document.createElement('img') : null;
                if (image) {
                    image.className = 'd-block w-100';
                    image.src = imageUrl;
                    image.alt = item.nome || 'Produto';
                    image.loading = 'lazy';
                    image.onerror = () => image.remove();
                }
                const name = document.createElement('h3');
                name.textContent = item.nome || 'Produto';
                const description = document.createElement('p');
                const componentNames = Array.isArray(item.componentes)
                    ? item.componentes.map(component => component.nome).filter(Boolean).join(' + ')
                    : '';
                description.textContent = item.descricao || componentNames || 'Consulte os detalhes com a equipe.';
                const price = document.createElement('p');
                price.className = 'price';
                const hasPriceOptions = (item.opcoes || []).some(group =>
                    (group.opcoes || []).some(choice => Number.isFinite(Number(choice.preco)) && Number(choice.preco) > 0)
                );
                price.textContent = `${hasPriceOptions ? 'A partir de ' : ''}R$ ${formatPrice(Number(item.preco) || 0)}`;
                const productOptions = (Array.isArray(item.opcoes) && item.opcoes.length) || item.observacao
                    ? document.createElement('div')
                    : null;
                if (productOptions) {
                    productOptions.className = 'product-options mb-3 hidden';
                    (item.opcoes || []).forEach(group => {
                        const field = document.createElement('div');
                        field.className = 'mb-2';
                        const label = document.createElement('label');
                        label.className = 'form-label';
                        label.textContent = `${group.rotulo || 'Opção'}:`;
                        const select = document.createElement('select');
                        const validClass = /^(pizza-size|pizza-crust|product-size|esfirra-size|esfirra-doce-size|batata-frita-size|hamburguer-size)$/.test(group.classe)
                            ? group.classe
                            : 'product-size';
                        select.className = `form-select ${validClass}`;
                        select.setAttribute('aria-label', group.rotulo || 'Opção do produto');
                        select.required = group.obrigatorio === true;
                        const choices = group.opcoes || [];
                        if (group.obrigatorio && !choices.some(choice => !choice.valor)) {
                            const placeholder = document.createElement('option');
                            placeholder.value = '';
                            placeholder.disabled = true;
                            placeholder.selected = true;
                            placeholder.textContent = `Selecione ${String(group.rotulo || 'uma opção').toLocaleLowerCase('pt-BR')}`;
                            select.append(placeholder);
                        }
                        choices.forEach(choice => {
                            const option = document.createElement('option');
                            option.value = choice.valor || '';
                            const choicePrice = Number(choice.preco);
                            option.textContent = group.classe === 'pizza-size' && choice.valor &&
                                Number.isFinite(choicePrice) && choicePrice > 0
                                ? `${choice.valor} — R$ ${formatPrice(choicePrice)}`
                                : choice.rotulo || choice.valor || 'Selecione';
                            option.disabled = choice.desabilitada === true || (choice.valor === '' && group.obrigatorio);
                            option.selected = choice.selecionada === true;
                            if (Number.isFinite(Number(choice.preco))) option.dataset.price = String(choice.preco);
                            if (Number.isFinite(Number(choice.extra))) option.dataset.extra = String(choice.extra);
                            select.append(option);
                        });
                        field.append(label, select);
                        productOptions.append(field);
                    });
                    if (item.observacao) {
                        const noteField = document.createElement('div');
                        const noteLabel = document.createElement('label');
                        noteLabel.className = 'form-label';
                        noteLabel.textContent = 'Observação:';
                        const note = document.createElement('input');
                        note.type = 'text';
                        note.className = 'form-control pizza-note';
                        note.setAttribute('aria-label', `Observação para ${item.nome || 'produto'}`);
                        note.placeholder = item.observacaoPlaceholder || 'Ex.: sem cebola';
                        noteField.append(noteLabel, note);
                        productOptions.append(noteField);
                    }
                }
                const actions = document.createElement('div');
                actions.className = 'product-actions';
                const add = document.createElement('button');
                add.type = 'button';
                add.className = 'btn btn-outline-secondary add-to-cart';
                add.textContent = 'Adicionar ao carrinho';
                add.dataset.product = item.nome || 'Produto';
                add.dataset.price = String(Number(item.preco) || 0);
                add.dataset.image = imageUrl;
                actions.append(add);
                if (image) card.append(image);
                card.append(name, description, price);
                if (productOptions) card.append(productOptions);
                card.append(actions);
                inner.append(card);
            });

            carousel.append(inner);
            section.append(title, carousel);
            grid.append(section);

            const link = document.createElement('a');
            link.href = `#${sectionId}`;
            link.textContent = category.label;
            link.dataset.dynamicLink = 'true';
            link.dataset.categoryFilter = category.key;
            navigation.append(link);
        });
        document.getElementById('menuSearch')?.dispatchEvent(new Event('input'));
    };

    let catalogLoadTimedOut = false;
    /**
     * Define a função constante readCatalogPath, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const readCatalogPath = async (path, assign, errorMessage) => {
        try {
            const snapshot = await get(ref(db, path));
            assign(snapshot.val());
            if (catalogLoadTimedOut) {
                try {
                    render();
                } catch (error) {
                    console.error('Não foi possível atualizar o cardápio com os dados recebidos:', error);
                    if (status) {
                        status.textContent = 'Não foi possível montar o cardápio atualizado. Tente recarregar a página.';
                        status.hidden = false;
                    }
                }
            }
            return true;
        } catch (error) {
            console.error(errorMessage, error);
            return false;
        }
    };
    const catalogReads = [
        readCatalogPath('produtos', value => { products = value || {}; }, 'Não foi possível carregar os produtos dinâmicos:'),
        readCatalogPath('ofertas', value => { offers = value || {}; }, 'Não foi possível carregar as ofertas:'),
        readCatalogPath('combos', value => { combos = value || {}; }, 'Não foi possível carregar os combos promocionais:'),
        readCatalogPath('secoes', value => { sections = value || {}; }, 'Não foi possível carregar as seções do cardápio:')
    ];
    const loadTimeout = window.setTimeout(() => {
        if (cardapioInicialCarregado) return;
        catalogLoadTimedOut = true;
        try {
            render();
        } catch (error) {
            console.error('Não foi possível montar o cardápio enquanto os dados carregam:', error);
        }
        if (status) {
            status.textContent = 'Alguns dados do cardápio estão demorando. Verifique sua conexão ou tente recarregar a página.';
            status.hidden = false;
        }
        cardapioInicialCarregado = true;
        finalizarCarregamentoPagina();
    }, 10000);
    Promise.all(catalogReads).then(results => {
        try {
            render();
            if (results.some(success => !success) && status) {
                status.textContent = 'Alguns dados do cardápio não puderam ser carregados.';
                status.hidden = false;
            } else if (status) {
                status.textContent = '';
                status.hidden = true;
            }
        } catch (error) {
            console.error('Não foi possível montar o cardápio com os dados carregados:', error);
            if (status) {
                status.textContent = 'Não foi possível montar o cardápio atualizado. Tente recarregar a página.';
                status.hidden = false;
            }
        } finally {
            cardapioInicialCarregado = true;
            finalizarCarregamentoPagina();
            window.clearTimeout(loadTimeout);
        }
    });
}

/**
 * Executa a rotina da função normalizeMenuText, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} value Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function normalizeMenuText(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

// Edição do evento do horário de funcionamento e perfil do estabelecimento
/**
 * Executa a rotina da função initStoreStatus, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function initStoreStatus() {
    const status = document.getElementById('storeStatus');
    if (!status) {
        finalizarCarregamentoPagina();
        return;
    }

    const labelEl = status.querySelector('.store-status-label');
    const hoursEl = status.querySelector('.store-hours');

    const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

    let config = {
        diasAbertos: [0, 2, 3, 4, 5, 6],
        abertura: '18:00',
        fechamento: '23:00',
        textoExibicao: 'Terça a domingo, 18h às 23h. Segunda-feira fechada'
    };

    /**
     * Define a função constante updateStatus, usada como operação do fluxo da aplicação.
     * @returns {unknown} Resultado produzido pela função.
     */
    const updateStatus = function() {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/Recife',
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
        }).formatToParts(new Date());

        const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
        const currentDay = dayMap[values.weekday];
        const minutes = Number(values.hour) * 60 + Number(values.minute);

        const [hAbre, mAbre] = (config.abertura || '18:00').split(':').map(Number);
        const [hFecha, mFecha] = (config.fechamento || '23:00').split(':').map(Number);
        const openMin = hAbre * 60 + mAbre;
        const closeMin = hFecha * 60 + mFecha;
        const openDays = Array.isArray(config.diasAbertos) ? config.diasAbertos.map(Number) : [];

        let isOpen = false;
        if (openDays.length > 0 && Number.isFinite(openMin) && Number.isFinite(closeMin)) {
            if (closeMin > openMin) {
                isOpen = openDays.includes(currentDay) && minutes >= openMin && minutes < closeMin;
            } else if (closeMin < openMin) {
                const previousDay = (currentDay + 6) % 7;
                isOpen = (openDays.includes(currentDay) && minutes >= openMin) ||
                         (openDays.includes(previousDay) && minutes < closeMin);
            }
        }

        status.classList.toggle('is-open', isOpen);
        status.classList.toggle('is-closed', !isOpen);
        if (labelEl) labelEl.textContent = isOpen ? 'Aberto agora' : 'Fechado agora';
        if (hoursEl && config.textoExibicao) hoursEl.textContent = config.textoExibicao;
    };

    // Executa as alterações salvas pelo painel administrativo em tempo real
    onValue(ref(db, 'configuracoes/funcionamento'), snapshot => {
        if (snapshot.exists()) {
            config = { ...config, ...snapshot.val() };
        }
        updateStatus();
    }, error => {
        console.error('Erro ao carregar horário de funcionamento:', error);
        updateStatus();
    });

    updateStatus();
    window.setInterval(updateStatus, 60 * 1000);

    let bannerLoadId = 0;
    onValue(ref(db, 'configuracoes/perfil'), snapshot => {
        const data = snapshot.val() || {};
        const nextName = typeof data.storeName === 'string' && data.storeName.trim() ? data.storeName.trim() : "Matos'Soft";
        const headerTitle = document.querySelector('.header-title');
        if (headerTitle) {
            headerTitle.textContent = nextName;
            document.title = `Cardápio online | ${nextName}`;
        }
        const storeFooterCopyright = document.getElementById('storeFooterCopyright');
        if (storeFooterCopyright) {
            storeFooterCopyright.textContent = `© ${new Date().getFullYear()} ${nextName}. Todos os direitos reservados.`;
        }
        const nextDescription = typeof data.storeDescription === 'string' && data.storeDescription.trim()
            ? data.storeDescription.trim()
            : 'Pizzas, Esfirras, Hambúrgueres e Bebidas - Delivery rápido e atendimento especial.';
        const headerDescription = document.querySelector('.header-description');
        if (headerDescription) {
            headerDescription.textContent = nextDescription;
        }
        const headerLogo = document.querySelector('.header-logo');
        if (headerLogo) {
            const nextLogo = typeof data.logoUrl === 'string' && data.logoUrl.trim() ? data.logoUrl.trim() : 'imagens/logo-inicio.png';
            headerLogo.alt = nextName;
            headerLogo.onerror = () => {
                headerLogo.src = 'imagens/logo-inicio.png';
            };
            headerLogo.src = nextLogo;
            headerLogo.hidden = false;
        }

        const headerEl = document.querySelector('.header-pizzaria');
        const footerEl = document.querySelector('footer');
        const navMenuEl = document.getElementById('nav-menu');
        const rootStyle = document.documentElement.style;

        /**
         * Define a função constante resetBannerTheme, usada como operação do fluxo da aplicação.
         * @returns {unknown} Resultado produzido pela função.
         */
        const resetBannerTheme = () => {
            headerEl?.style.removeProperty('background-image');
            headerEl?.style.removeProperty('background-color');
            if (footerEl) {
                footerEl.style.removeProperty('background-color');
                footerEl.style.removeProperty('background-image');
            }
            if (navMenuEl) {
                navMenuEl.style.removeProperty('background-color');
                navMenuEl.style.removeProperty('background-image');
            }
            rootStyle.removeProperty('--cor-tema');
            rootStyle.removeProperty('--cor-tema-escuro');
            rootStyle.removeProperty('--cor-tema-suave');
            atualizarCorTemaNavegador();
        };

        if (headerEl) {
            const nextBanner = typeof data.bannerUrl === 'string' ? data.bannerUrl.trim() : '';
            if (nextBanner) {
                const currentLoadId = ++bannerLoadId;
                const bannerImage = new Image();
                bannerImage.crossOrigin = 'anonymous';
                headerEl.style.backgroundColor = 'transparent';
                headerEl.style.backgroundImage = `url(${JSON.stringify(nextBanner)})`;
                bannerImage.onload = () => {
                    if (currentLoadId !== bannerLoadId) return;
                    try {
                        const theme = calcularTemaImagem(bannerImage);
                        headerEl.style.backgroundColor = theme.bg;
                        aplicarTema(theme);
                    } catch (error) {
                        console.error('Não foi possível extrair a cor do banner:', error);
                    } finally {
                        finalizarCarregamentoPagina();
                    }
                };
                bannerImage.onerror = () => {
                    if (currentLoadId !== bannerLoadId) return;
                    console.error('Não foi possível carregar a imagem do banner.');
                    resetBannerTheme();
                    finalizarCarregamentoPagina();
                };
                bannerImage.src = nextBanner;
                window.setTimeout(finalizarCarregamentoPagina, 2000);
            } else {
                bannerLoadId += 1;
                resetBannerTheme();
                finalizarCarregamentoPagina();
            }
        } else {
            finalizarCarregamentoPagina();
        }
    }, error => {
        console.error('Erro ao carregar perfil da loja:', error);
        finalizarCarregamentoPagina();
    });
}

// Função auxiliar antiga para controlar a exibição do banner do carrinho.
/**
 * Executa a rotina da função atualizarInterfaceCarrinho, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} totalItens Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function atualizarInterfaceCarrinho(totalItens) {
    const cartBanner = document.querySelector('.cart-banner');

    if (totalItens === 0) {
        cartBanner.style.display = 'none';
    } else {
        cartBanner.style.display = 'block';
    }
}