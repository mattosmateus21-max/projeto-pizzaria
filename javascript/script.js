// Importações e Inicialização do Firebase
import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, onValue, push, ref, update } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";

const auth = getAuth(app);
const DELIVERY_FEE = 2;
const DELIVERY_FEE_CENTS = 200;
const DELIVERY_ESTIMATE = '30 a 45 minutos';
const DEFAULT_PRODUCT_EXTRAS = [
    { nome: 'Bacon', preco: 4 },
    { nome: 'Catupiry', preco: 3 },
    { nome: 'Cheddar', preco: 3 },
    { nome: 'Milho', preco: 2 },
    { nome: 'Azeitona', preco: 2.5 }
];
let activeCheckoutCoupon = null;

// Registra o Service Worker para permitir que a aplicação funcione com cache e offline.
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(function(registration) {
        console.log('Service Worker registrado com sucesso:', registration);
    }).catch(function(error) {
        console.log('Falha ao registrar o Service Worker:', error);
    });
} else {
    console.log('Service Workers não são disponíveis nesse navegador.');
}

// Lê os parâmetros enviados na URL para recuperar o nome e o preço do produto selecionado.
function parseQuery() {
    const params = new URLSearchParams(location.search);
    return {
        nome: params.get('nome') || '',
        preco: params.get('preco') ? parseFloat(params.get('preco')) : 0
    };
}

// Busca o carrinho salvo no armazenamento local do navegador.
function getCart() {
    try {
        return JSON.parse(localStorage.getItem('cart') || '[]');
    } catch (e) {
        return [];
    }
}

// Salva o estado atual do carrinho no armazenamento local.
function saveCart(cart) {
    localStorage.setItem('cart', JSON.stringify(cart));
}

// Adiciona um item ao carrinho ou aumenta a quantidade caso ele já exista.
function addToCart(item) {
    const cart = getCart();
    const existing = cart.find(i =>
        i.nome === item.nome &&
        i.size === item.size &&
        i.crust === item.crust &&
        i.note === item.note &&
        Number(i.bordaPreco || 0) === Number(item.bordaPreco || 0) &&
        JSON.stringify(i.adicionais || []) === JSON.stringify(item.adicionais || [])
    );
    if (existing) {
        existing.quantidade += item.quantidade;
    } else {
        cart.push(item);
    }
    saveCart(cart);
}

// Remove todos os itens do carrinho do armazenamento local.
function clearCart() {
    localStorage.removeItem('cart');
}

// Calcula o valor total do carrinho com base no preço e na quantidade de cada item.
function getCartTotal(cart) {
    return cart.reduce((s, it) => s + (it.preco * it.quantidade), 0);
}

// Formata um valor numérico para o padrão monetário brasileiro.
function formatPrice(num) {
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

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
            item.size,
            item.crust ? `Borda ${item.crust}` : '',
            item.note
        ].filter(function(detail) {
            return detail && !nameLower.includes(detail.toLocaleLowerCase('pt-BR'));
        });
        const description = details.length ? `<small>${details.join(' • ')}</small>` : '';
        tr.innerHTML = `<td data-label="Produto">${item.nome}${description ? `<br>${description}` : ''}</td><td data-label="Quantidade">${item.quantidade}</td><td data-label="Preço">R$ ${formatPrice(item.preco)}</td><td data-label="Subtotal">R$ ${formatPrice(item.preco * item.quantidade)}</td>`;
        tbody.appendChild(tr);
    });
    const subtotal = getCartTotal(cart);
    const deliveryOption = document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery';
    const isDelivery = deliveryOption === 'delivery';
    const deliveryFee = isDelivery ? DELIVERY_FEE : 0;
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

function calculateCouponDiscount(subtotal) {
    if (!activeCheckoutCoupon || !Number.isFinite(subtotal) || subtotal <= 0) return 0;
    const coupon = activeCheckoutCoupon;
    const amount = coupon.tipo === 'percentual'
        ? subtotal * Math.min(Number(coupon.valor), 100) / 100
        : Number(coupon.valor);
    return Math.min(Math.max(0, subtotal - 0.01), Math.max(0, Math.round(amount * 100) / 100));
}

// Redireciona para a página do carrinho.
function goToCart() {
    location.href = 'cart.html';
}

// Salva as informações de pagamento no armazenamento local.
function savePaymentInfo(info) {
    try {
        localStorage.setItem('paymentInfo', JSON.stringify(info));
    } catch (e) {
        console.error('Falha ao salvar paymentInfo', e);
    }
}

// Recupera as informações de pagamento previamente salvas.
function getPaymentInfo() {
    try {
        return JSON.parse(localStorage.getItem('paymentInfo') || 'null');
    } catch (e) {
        return null;
    }
}

// Salva o produto selecionado para exibição na página de checkout.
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
function getSelectedProduct() {
    try {
        return JSON.parse(localStorage.getItem('selectedProduct') || 'null');
    } catch (e) {
        return null;
    }
}

// Constrói a URL completa de uma imagem a partir do nome ou caminho informado.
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

// Retorna uma imagem padrão para produtos que não possuem imagem definida.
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
function getAvailablePizzaFlavors() {
    const flavors = [];
    const seen = new Set();

    document.querySelectorAll('.menu-category .carousel-item').forEach(item => {
        const sizeSelect = item.querySelector('.pizza-size');
        if (!sizeSelect) return; // Ignora esfirras, hambúrgueres, batatas e bebidas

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

        flavors.push({ name, category, prices });
    });

    return flavors;
}

// Calcula o preço base da pizza (inteira ou o maior valor entre os 2 sabores no tamanho escolhido).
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
            basePrice = secondFlavorPrice; // Prevalece o sabor mais caro
        }
    }

    return basePrice;
}

// Resolve os dados de um produto a partir de um elemento da interface.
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
    const noteInput = options?.querySelector('.pizza-note');
    const extras = options?.querySelectorAll('input[name="productExtra"]:checked') || [];

    // Verifica se é Meio a Meio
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

    // Usa a regra do maior valor caso seja meio a meio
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

    if (!image) {
        image = getProductImageFallback(firstFlavorName);
    }

    const extrasDescription = selectedExtras.length
        ? `adicionais: ${selectedExtras.map(extra => extra.name).join(', ')}`
        : '';
    const selections = [size, crust ? `borda ${crust}` : '', extrasDescription, note].filter(Boolean);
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

// Adiciona o bloco de endereço à mensagem do WhatsApp.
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
function appendPaymentMethod(lines, paymentMethod) {
    if (!paymentMethod) return;

    lines.push('', `Forma de pagamento: ${paymentMethod}`);
}

// Codifica o texto da mensagem para ser usado corretamente na URL do WhatsApp.
function encodeWhatsappText(message) {
    return encodeURIComponent(message).replace(/%20/g, '+');
}

// Monta a mensagem que será enviada ao WhatsApp para um produto isolado.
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

    const deliveryFee = isDelivery ? DELIVERY_FEE : 0;
    if (isDelivery) {
        lines.push(`- Taxa de entrega: R$ ${formatPrice(DELIVERY_FEE)}`);
        lines.push(`- Previsão de entrega: ${DELIVERY_ESTIMATE}`);
    }
    if (discount > 0) lines.push(`- Desconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}`);
    lines.push('', `Total: R$ ${formatPrice(getCartTotal(cart) - discount + deliveryFee)}`);
    appendAddressInfo(lines, addressInfo);
    appendPaymentMethod(lines, paymentMethod);

    return lines.join('\n');
}

// Remove o produto selecionado do armazenamento local.
function clearSelectedProduct() {
    localStorage.removeItem('selectedProduct');
}

function getProductOptionsError(itemContainer) {
    if (!itemContainer) return 'Não foi possível identificar as opções do produto.';

    const sizeSelect = itemContainer.querySelector('.pizza-size, .product-size, .esfirra-size, .esfirra-doce-size, .batata-frita-size, .hamburguer-size');
    const selectedSize = sizeSelect?.selectedOptions[0];
    if (sizeSelect && !sizeSelect.value) {
        return 'Selecione uma opção do produto antes de continuar.';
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

function openProductCustomizer(button, action) {
    const dialog = document.getElementById('productCustomizerDialog');
    const itemContainer = button.closest('.carousel-item');
    const fields = document.getElementById('productCustomizerFields');
    const title = document.getElementById('productCustomizerTitle');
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
    const productImage = button.dataset.image || itemContainer.querySelector('img')?.getAttribute('src') || '';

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
        if (crust && !crust.value) crust.value = 'Sem borda';

        // Injeta a opção de Meio a Meio apenas quando o produto for Pizza
        const sizeSelect = clone.querySelector('.pizza-size');
        if (sizeSelect) {
            const allPizzas = getAvailablePizzaFlavors().filter(
                p => p.name.toLocaleLowerCase('pt-BR') !== displayTitle.toLocaleLowerCase('pt-BR')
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

                // Agrupa os sabores por categoria (Tradicionais, Especiais, Doces)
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

                // Atualiza o texto das opções do 2º sabor com o preço do tamanho selecionado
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
    image.src = productImage;
    image.alt = displayTitle;
    image.classList.toggle('hidden', !productImage);

    const categoryContainer = itemContainer.closest('.menu-category');
    const isDrink = categoryContainer?.id === 'bebidas' || categoryContainer?.dataset.category === 'Bebidas';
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
        drinkComplementOptions.classList.toggle('hidden', !isPizza);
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
function initCartButton() {
    const viewCartButton = document.getElementById('viewCartButton');
    if (!viewCartButton) return;
    viewCartButton.addEventListener('click', function() {
        location.href = '/endepagam.html';
    });
}

// Inicializa os botões de envio direto para o WhatsApp.
function initWhatsAppButtons() {
    document.querySelectorAll('.whats').forEach(function(button) {
        button.addEventListener('click', function() {
            const product = button.getAttribute('data-product') || 'pizza';
            const price = button.getAttribute('data-price') || '';
            const image = button.getAttribute('data-image') || '';
            const message = buildWhatsAppMessage(product, price, null, null, image);
            const url = `https://wa.me/5587981818750?text=${encodeWhatsappText(message)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
        });
    });
}

// Exibe uma mensagem temporária na tela para feedback do usuário.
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
function updateOrderPreview(text) {
    const preview = document.getElementById('orderPreview');
    const previewText = document.getElementById('previewText');
    if (!preview || !previewText) return;
    previewText.textContent = text;
    preview.classList.remove('hidden');
}

// Marca visualmente a opção de pagamento selecionada pelo usuário.
function updatePaymentSelection() {
    document.querySelectorAll('.payment-option').forEach(function(option) {
        const input = option.querySelector('input');
        if (!input) return;
        option.classList.toggle('selected', input.checked);
        option.addEventListener('click', function() {
            input.checked = true;
            document.querySelectorAll('.payment-option').forEach(function(other) {
                other.classList.toggle('selected', other === option);
            });
        });
    });
}

// Controla a exibição do formulário conforme a opção de entrega escolhida.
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
            const deliveryFee = isDelivery ? DELIVERY_FEE : 0;
            selectedProductPrice.textContent = selectedProduct.price
                ? `Subtotal: R$ ${formatPrice(subtotal)} · Total: R$ ${formatPrice(subtotal + deliveryFee)}`
                : '';
            if (selectedProductDeliveryFee) {
                selectedProductDeliveryFee.textContent = isDelivery
                    ? `Taxa de entrega: R$ ${formatPrice(DELIVERY_FEE)} · estimativa de ${DELIVERY_ESTIMATE}.`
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
        const imageSrc = selectedProduct.image || getProductImageFallback(selectedProduct.product);
        if (selectedImage) {
            selectedImage.src = imageSrc;
            selectedImage.alt = selectedProduct.product;
        }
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

    const updateSelectedProductTotal = () => {
        const selected = getSelectedProduct();
        if (!selected || !selectedProductPrice) return;
        const quantity = Number(selected.quantity) || 1;
        const subtotal = Number(String(selected.price || '0').replace(',', '.')) * quantity;
        const isDelivery = (document.querySelector('input[name="deliveryOption"]:checked')?.value || 'delivery') === 'delivery';
        const discount = calculateCouponDiscount(subtotal);
        selectedProductPrice.textContent = `Subtotal: R$ ${formatPrice(subtotal)}${discount ? ` · Desconto: R$ ${formatPrice(discount)}` : ''} · Total: R$ ${formatPrice(subtotal - discount + (isDelivery ? DELIVERY_FEE : 0))}`;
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
            try {
                const snapshot = await get(ref(db, `cupons/${code}`));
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
                form?.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (error) {
                console.error('Erro ao validar cupom:', error);
                couponFeedback.textContent = 'Não foi possível validar o cupom. Tente novamente.';
                couponFeedback.classList.add('text-danger');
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
                    ? `\nTaxa de entrega: R$ ${formatPrice(DELIVERY_FEE)}\nPrevisão: ${DELIVERY_ESTIMATE}`
                    : '';
                const discount = calculateCouponDiscount(getCartTotal(cart));
                const discountDetails = discount ? `\nDesconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}` : '';
                previewText = `Cliente: ${customerName || 'cliente'}!\nForma de entrega: ${isDelivery ? 'Delivery' : 'Retirada'}\nItens:\n${itemsText}${deliveryDetails}${discountDetails}\nTotal: R$ ${formatPrice(getCartTotal(cart) - discount + (isDelivery ? DELIVERY_FEE : 0))}\nEndereço: ${addressText}${referenceDetails}\nPagamento: ${pagamento}`;
            } else {
                const product = selectedProduct?.product || 'Nenhum produto selecionado';
                const price = selectedProduct?.price || '';
                const quantity = Number(selectedProduct?.quantity) || 1;
                const subtotal = Number(String(price || '0').replace(',', '.')) * quantity;
                const deliveryDetails = isDelivery
                    ? `\nTaxa de entrega: R$ ${formatPrice(DELIVERY_FEE)}\nPrevisão: ${DELIVERY_ESTIMATE}`
                    : '';
                const discount = calculateCouponDiscount(subtotal);
                const discountDetails = discount ? `\nDesconto (${activeCheckoutCoupon.codigo}): R$ ${formatPrice(discount)}` : '';
                previewText = `Cliente: ${customerName || 'cliente'}!\nForma de entrega: ${isDelivery ? 'Delivery' : 'Retirada'}\nProduto: ${product} x${quantity}${price ? `${deliveryDetails}${discountDetails}\nTotal: R$ ${formatPrice(subtotal - discount + (isDelivery ? DELIVERY_FEE : 0))}` : ''}\nEndereço: ${addressText}${referenceDetails}\nPagamento: ${pagamento}`;
            }

            updateOrderPreview(previewText);
        });

        form.addEventListener('submit', async function(event) {
            event.preventDefault();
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
            if (activeCheckoutCoupon) {
                let currentCoupon;
                try {
                    currentCoupon = (await get(ref(db, `cupons/${activeCheckoutCoupon.codigo}`))).val();
                } catch (error) {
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
                    return;
                }
                activeCheckoutCoupon = { ...currentCoupon, codigo: activeCheckoutCoupon.codigo };
            }
            const discount = calculateCouponDiscount(subtotalCentavos / 100);
            const discountCentavos = Math.round(discount * 100);
            const totalCentavos = subtotalCentavos - discountCentavos + (isDelivery ? DELIVERY_FEE_CENTS : 0);
            if (!Number.isSafeInteger(totalCentavos) || totalCentavos <= 0 || totalCentavos > 100000000) {
                showToast('O total do pedido está fora do limite permitido.');
                return;
            }

            let chaveRastreio;
            try {
                const pedidoId = `#${Math.floor(1000 + Math.random() * 9000)}`;
                const pedidoRef = push(ref(db, 'pedidos'));
                chaveRastreio = pedidoRef.key;
                if (!chaveRastreio) throw new Error('Não foi possível gerar o código de rastreio.');

                const dadosPedido = {
                    id: pedidoId,
                    clienteUid: user.uid,
                    cliente: customerName,
                    contato: contato,
                    entrega: isDelivery ? 'Delivery' : 'Retirada',
                    endereco: isDelivery
                        ? `Rua: ${rua}, Nº ${numero}, Bairro: ${bairro}`
                        : 'Retirada no estabelecimento',
                    ...(isDelivery && referencia ? { referencia } : {}),
                    taxaEntrega: isDelivery ? DELIVERY_FEE_CENTS / 100 : 0,
                    pagamento: pagamento,
                    itens: orderItems,
                    total: totalCentavos / 100,
                    ...(discount > 0 ? { cupom: activeCheckoutCoupon.codigo, desconto: discount } : {}),
                    status: 'Recebido',
                    timestamp: Date.now()
                };
                const addressInfo = isDelivery ? { rua, numero, bairro, referencia } : null;
                let message = buildWhatsAppMessageFromCart(orderItems, addressInfo, pagamento, customerName, isDelivery, discount);
                message += `\n\n*Número do Pedido:* ${pedidoId}`;
                message += '\n*Valores sujeitos à confirmação da equipe.*';
                message += '\n*Acompanhe seu pedido em tempo real:*';
                message += `\nhttps://projeto-pizzaria-8cc61.web.app/rastreio.html?id=${encodeURIComponent(chaveRastreio)}`;
                sessionStorage.setItem(`whatsappOrder:${chaveRastreio}`, message);

                await update(ref(db), {
                    [`pedidos/${chaveRastreio}`]: dadosPedido,
                    [`rastreamento/${chaveRastreio}`]: {
                        id: pedidoId,
                        clienteUid: user.uid,
                        status: 'Recebido',
                        timestamp: dadosPedido.timestamp,
                        pagamento: dadosPedido.pagamento,
                        ...(dadosPedido.pagamento === 'Pix' ? { total: dadosPedido.total } : {})
                    }
                });

                clearCart();
                clearSelectedProduct();

                window.location.href = `/rastreio.html?id=${encodeURIComponent(chaveRastreio)}`;
            } catch (error) {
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

function formatHeaderUserName(user) {
    const displayName = typeof user.displayName === 'string' ? user.displayName.trim() : '';
    if (displayName) return displayName;

    const emailName = typeof user.email === 'string'
        ? user.email.split('@')[0].replace(/[._-]+/g, ' ').trim()
        : '';
    return emailName || 'Cliente';
}

// Inicializa todos os componentes da página quando o DOM estiver pronto.
document.addEventListener('DOMContentLoaded', function() {
    const btnHamburger = document.getElementById('btn-hamburger');
    const navMenu = document.getElementById('nav-menu');
    const headerAuthLink = document.getElementById('headerAuthLink');
    const headerUserGreeting = document.getElementById('headerUserGreeting');
    const headerUserName = document.getElementById('headerUserName');
    const headerSignOutButton = document.getElementById('headerSignOutButton');

    if (btnHamburger && navMenu) {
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

    if (headerAuthLink && headerUserGreeting && headerUserName && headerSignOutButton) {
        onAuthStateChanged(auth, user => {
            const signedIn = Boolean(user);
            headerAuthLink.hidden = signedIn;
            headerUserGreeting.hidden = !signedIn;
            headerSignOutButton.hidden = !signedIn;
            headerSignOutButton.disabled = false;
            if (user) headerUserName.textContent = formatHeaderUserName(user);
        });

        headerSignOutButton.addEventListener('click', async () => {
            headerSignOutButton.disabled = true;
            try {
                await signOut(auth);
                showToast('Você saiu da sua conta.');
            } catch (error) {
                console.error('Não foi possível sair da conta:', error);
                headerSignOutButton.disabled = false;
                showToast('Não foi possível sair da conta. Tente novamente.');
            }
        });
    }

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
        });
    }
});

function initMenuExperience() {
    const searchInput = document.getElementById('menuSearch');
    const emptyState = document.getElementById('menuEmptyState');
    const categoryNavigation = document.querySelector('.category-navigation');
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

            currentProducts.forEach(function(product) {
                const searchableText = Array.from(product.querySelectorAll('h3, p:not(.price)'))
                    .map(element => element.textContent)
                    .join(' ');
                const matches = !query || normalizeMenuText(searchableText).includes(query);
                product.hidden = !matches;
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
        });
    }

    categoryNavigation?.addEventListener('click', function(event) {
        const link = event.target.closest('a');
        if (!link) return;
        categoryNavigation.querySelectorAll('a').forEach(function(categoryLink) {
                categoryLink.classList.remove('is-active');
                categoryLink.removeAttribute('aria-current');
        });
        link.classList.add('is-active');
        link.setAttribute('aria-current', 'location');
    });

    initStoreStatus();
}

function initDynamicFirebaseMenu() {
    const menu = document.querySelector('.menu');
    if (!menu) return;
    const grids = Array.from(menu.querySelectorAll('.grid'));
    const grid = grids[0];
    const navigation = menu.querySelector('.category-navigation');
    const status = document.getElementById('dynamicMenuStatus');
    if (!grids.length || !navigation) return;

    let products = {};
    let sections = {};
    let offers = {};
    let combos = {};
    let catalogMigrated = false;
    let catalogMigrationLoaded = false;
    const render = () => {
        if (!catalogMigrationLoaded) return;
        const availableProducts = Object.entries(products || {})
            .filter(([, product]) => product && product.disponivel !== false)
            .map(([id, product]) => ({ id, ...product }));
        const availableOffers = Object.entries(offers || {})
            .filter(([, offer]) => offer && offer.disponivel !== false)
            .map(([id, offer]) => ({ id, ...offer, dynamicType: 'offer' }));
        const availableCombos = Object.entries(combos || {})
            .filter(([, combo]) => combo && combo.disponivel !== false)
            .map(([id, combo]) => ({ id, ...combo, categoria: 'Combos', dynamicType: 'combo' }));
        grids.forEach(menuGrid => {
            menuGrid.querySelectorAll('[data-dynamic-category]').forEach(section => section.remove());
        });
        navigation.querySelectorAll('[data-dynamic-link]').forEach(link => link.remove());
        if (catalogMigrated) {
            grids.forEach(menuGrid => {
                menuGrid.querySelectorAll('.menu-category:not([data-dynamic-category])').forEach(section => section.remove());
            });
            navigation.querySelectorAll('a:not([data-dynamic-link])').forEach(link => link.remove());
        }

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
                if (item.adicionaisDefinidos === true || item.adicionais !== undefined) {
                    card.dataset.productExtras = JSON.stringify(item.adicionais || {});
                }
                const image = document.createElement('img');
                image.className = 'd-block w-100';
                image.src = item.imagemUrl || '/imagens/combo.webp';
                image.alt = item.nome || 'Produto';
                image.loading = 'lazy';
                image.onerror = () => { image.src = '/imagens/combo.webp'; };
                const name = document.createElement('h3');
                name.textContent = item.nome || 'Produto';
                const description = document.createElement('p');
                const componentNames = Array.isArray(item.componentes)
                    ? item.componentes.map(component => component.nome).filter(Boolean).join(' + ')
                    : '';
                description.textContent = item.descricao || componentNames || 'Oferta por tempo limitado.';
                if (item.dynamicType === 'offer') {
                    const oldPrice = document.createElement('p');
                    oldPrice.className = 'price original-price';
                    oldPrice.textContent = `De ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(item.precoOriginal) || 0)}`;
                    card.append(image, name, description, oldPrice);
                } else {
                    card.append(image, name, description);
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
                add.dataset.image = item.imagemUrl || '/imagens/combo.webp';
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
            navigation.prepend(link);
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
                if (item.adicionaisDefinidos === true || item.adicionais !== undefined) {
                    card.dataset.productExtras = JSON.stringify(item.adicionais || {});
                }
                if (item.popular === true) {
                    const badge = document.createElement('span');
                    badge.className = 'product-badge';
                    badge.textContent = 'Mais vendido';
                    card.append(badge);
                }
                const image = document.createElement('img');
                image.className = 'd-block w-100';
                image.src = item.imagemUrl || '/imagens/combo.webp';
                image.alt = item.nome || 'Produto';
                image.loading = 'lazy';
                image.onerror = () => { image.src = '/imagens/combo.webp'; };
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
                        (group.opcoes || []).forEach(choice => {
                            const option = document.createElement('option');
                            option.value = choice.valor || '';
                            option.textContent = choice.rotulo || choice.valor || 'Selecione';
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
                        note.placeholder = 'Ex.: sem cebola';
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
                add.dataset.image = item.imagemUrl || '/imagens/combo.webp';
                actions.append(add);
                card.append(image, name, description, price);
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
            navigation.append(link);
        });
        if (status) status.textContent = 'Cardápio dinâmico atualizado.';
        document.getElementById('menuSearch')?.dispatchEvent(new Event('input'));
    };

    onValue(ref(db, 'produtos'), snapshot => {
        products = snapshot.val() || {};
        render();
    }, error => {
        console.error('Não foi possível carregar os produtos dinâmicos:', error);
        if (status) status.textContent = 'Não foi possível carregar produtos atualizados.';
    });
    onValue(ref(db, 'ofertas'), snapshot => {
        offers = snapshot.val() || {};
        render();
    }, error => {
        console.error('Não foi possível carregar as ofertas:', error);
        if (status) status.textContent = 'Não foi possível carregar ofertas.';
    });
    onValue(ref(db, 'combos'), snapshot => {
        combos = snapshot.val() || {};
        render();
    }, error => {
        console.error('Não foi possível carregar os combos promocionais:', error);
        if (status) status.textContent = 'Não foi possível carregar combos promocionais.';
    });
    onValue(ref(db, 'secoes'), snapshot => {
        sections = snapshot.val() || {};
        render();
    }, error => {
        console.error('Não foi possível carregar as seções do cardápio:', error);
        if (status) status.textContent = 'Não foi possível carregar as seções do cardápio.';
    });
    onValue(ref(db, 'catalogoMigrado'), snapshot => {
        catalogMigrated = snapshot.val() === true;
        catalogMigrationLoaded = true;
        render();
    }, error => {
        console.error('Não foi possível verificar a migração do catálogo:', error);
        if (status) status.textContent = 'Não foi possível verificar o catálogo atualizado.';
    });
}

function normalizeMenuText(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

// Ediçao Do evento do horario de funcionamento do estabelecimento
function initStoreStatus() {
    const status = document.getElementById('storeStatus');
    if (!status) return;

    const labelEl = status.querySelector('.store-status-label');
    const hoursEl = status.querySelector('.store-hours');

    const dayMap = {sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

    let config = {
        diasAbertos: [0, 2, 3, 4, 5, 6], //Dom ter a sáb (fecha seg)
        abertura: '18:00',
        fechamento: '23:00',
        textoExibicao: 'Terça a domingo, 18h às 23h. Segunda-feira fechada'
    };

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
                //Horario no mesmo dia
                isOpen = openDays.includes(currentDay) && minutes >= openMin && minutes < closeMin;
            } else if (closeMin < openMin) {
                //Horario que passa da meia noite
                const previousDay = (currentDay + 6) % 7;
                isOpen = (openDays.includes(currentDAy) && minutes >= openMin) ||
                         (openDays.includes(previousDay) && minutes < closeMin); 
            }
        }

        status.classList.toggle('is-open', isOpen);
        status.classList.toggle('is-closed', !isOpen);
        if (labelEl) labelEl.textContent = isOpen ? 'Aberto agora' : 'Fechado agora';
        if (hoursEl && config.textoExibicao) hoursEl.textContent = config.textoExibicao;
    };

    //Executa as alterações salvas pelo painel administrativo em tempo real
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
}

// Função auxiliar antiga para controlar a exibição do banner do carrinho.
function atualizarInterfaceCarrinho(totalItens) {
    const cartBanner = document.querySelector('.cart-banner');

    if (totalItens === 0) {
        cartBanner.style.display = 'none';
    } else {
        cartBanner.style.display = 'block';
    }
}