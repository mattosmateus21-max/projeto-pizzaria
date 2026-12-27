import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, onValue, push, ref, remove, update } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';
import './tema.js';

const auth = getAuth(app);
const loading = document.getElementById('adminLoading');
const panel = document.getElementById('adminPanel');
const feedback = document.getElementById('adminFeedback');
const feedbackText = document.getElementById('adminFeedbackText');
const feedbackClose = document.getElementById('adminFeedbackClose');
const adminConfirmDialog = document.getElementById('adminConfirmDialog');
const adminConfirmTitle = document.getElementById('adminConfirmTitle');
const adminConfirmMessage = document.getElementById('adminConfirmMessage');
const adminConfirmCancel = document.getElementById('adminConfirmCancel');
const adminConfirmAccept = document.getElementById('adminConfirmAccept');
const fallbackImage = '';
const fallbackComboImage = '#';
const cloudinaryCloudName = 'mcjw7i5y';
const cloudinaryUploadPreset = 'imagens';
const maxImageSizeBytes = 5 * 1024 * 1024;
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const optimizedImageWidth = 500;
const optimizedImageHeight = 273;
const defaultAdditionals = [
    { nome: 'Bacon', preco: 4 },
    { nome: 'Catupiry', preco: 3 },
    { nome: 'Cheddar', preco: 3 },
    { nome: 'Milho', preco: 2 },
    { nome: 'Azeitona', preco: 2.5 }
];
let products = {};
let sections = {};
let offers = {};
let combos = {};
let coupons = {};
let currentAdminUser = null;
const selectedProductIds = new Set();
const productDraftKey = 'matos-soft-product-draft';

function writeAdminLog(action, targetId = '', details = '') {
    if (!currentAdminUser) return;
    const logRef = push(ref(db, 'logsAdministrativos'));
    update(ref(db), {
        [`logsAdministrativos/${logRef.key}`]: {
            acao: action,
            alvoId: targetId,
            detalhes: details,
            usuarioId: currentAdminUser.uid,
            usuarioEmail: currentAdminUser.email || '',
            criadoEm: Date.now()
        }
    }).catch(error => console.error('Não foi possível registrar a ação administrativa:', error));
}

/**
 * Executa a rotina da função uploadCloudinaryImage, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} file Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function uploadCloudinaryImage(file) {
    if (!allowedImageTypes.has(file.type)) {
        throw new Error('Use uma imagem JPG, PNG ou WebP.');
    }
    if (file.size > maxImageSizeBytes) {
        throw new Error('A imagem deve ter no máximo 5 MB.');
    }

    const body = new FormData();
    body.append('file', file);
    body.append('upload_preset', cloudinaryUploadPreset);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/image/upload`, {
        method: 'POST',
        body
    });
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error?.message || 'O Cloudinary recusou o envio da imagem.');
    }
    if (typeof result.secure_url !== 'string' || !result.secure_url.startsWith('https://')) {
        throw new Error('O Cloudinary não retornou uma URL segura para a imagem.');
    }
    return result.secure_url;
}

/**
 * Executa a rotina da função optimizeImage, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} file Dado utilizado pela função.
 * @param {unknown} width Dado utilizado pela função.
 * @param {unknown} height Dado utilizado pela função.
 * @param {unknown} contain Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function optimizeImage(file, { width = optimizedImageWidth, height = optimizedImageHeight, contain = false } = {}) {
    if (!allowedImageTypes.has(file.type)) {
        throw new Error('Use uma imagem JPG, PNG ou WebP.');
    }
    if (file.size > maxImageSizeBytes) {
        throw new Error('A imagem deve ter no máximo 5 MB.');
    }

    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    try {
        image.src = objectUrl;
        await image.decode();

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Não foi possível processar a imagem neste navegador.');
        }

        if (contain) {
            // Mantém a proporção e centraliza a imagem sem cortar ou ampliar o original.
            canvas.width = width;
            canvas.height = height;
            const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight, 1);
            const drawWidth = image.naturalWidth * scale;
            const drawHeight = image.naturalHeight * scale;
            const offsetX = (width - drawWidth) / 2;
            const offsetY = (height - drawHeight) / 2;
            context.drawImage(
                image,
                0,
                0,
                image.naturalWidth,
                image.naturalHeight,
                offsetX,
                offsetY,
                drawWidth,
                drawHeight
            );
        } else {
            // Corta centralizado; usado no banner da loja.
            canvas.width = width;
            canvas.height = height;
            const targetRatio = width / height;
            const sourceRatio = image.naturalWidth / image.naturalHeight;
            let sourceX = 0;
            let sourceY = 0;
            let sourceWidth = image.naturalWidth;
            let sourceHeight = image.naturalHeight;
            if (sourceRatio > targetRatio) {
                sourceWidth = image.naturalHeight * targetRatio;
                sourceX = (image.naturalWidth - sourceWidth) / 2;
            } else {
                sourceHeight = image.naturalWidth / targetRatio;
                sourceY = (image.naturalHeight - sourceHeight) / 2;
            }
            context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
        }

        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
        if (!blob || blob.type !== 'image/webp') {
            throw new Error('Não foi possível converter a imagem para WebP neste navegador.');
        }
        const fileName = file.name.replace(/\.[^.]+$/, '') || 'imagem';
        return new File([blob], `${fileName}.webp`, { type: 'image/webp' });
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

/**
 * Executa a rotina da função connectCloudinaryUploader, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} fileInput Dado utilizado pela função.
 * @param {unknown} urlInput Dado utilizado pela função.
 * @param {unknown} status Dado utilizado pela função.
 * @param {unknown} preview Dado utilizado pela função.
 * @param {unknown} imageOptions Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function connectCloudinaryUploader(fileInput, urlInput, status, preview, imageOptions = {}) {
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        fileInput.disabled = true;
        status.textContent = 'Otimizando imagem...';
        status.classList.remove('is-error');
        try {
            const optimizedFile = await optimizeImage(file, imageOptions);
            status.textContent = 'Enviando imagem otimizada...';
            const imageUrl = await uploadCloudinaryImage(optimizedFile);
            urlInput.value = imageUrl;
            urlInput.dispatchEvent(new Event('input', { bubbles: true }));
            if (preview) {
                preview.src = imageUrl;
                preview.hidden = false;
            }
            status.textContent = 'Imagem enviada. Salve o cadastro para publicar a alteração.';
        } catch (error) {
            console.error('Erro ao enviar imagem para o Cloudinary:', error);
            status.textContent = error.message || 'Não foi possível enviar a imagem.';
            status.classList.add('is-error');
            notify(status.textContent, true);
        } finally {
            fileInput.disabled = false;
            fileInput.value = '';
        }
    });
}

/**
 * Executa a rotina da função notify, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} message Dado utilizado pela função.
 * @param {unknown} isError Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function notify(message, isError = false) {
    feedbackText.textContent = message;
    feedback.classList.toggle('is-error', isError);
    feedback.setAttribute('role', isError ? 'alert' : 'status');
    feedback.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    feedback.hidden = false;
    feedback.classList.remove('is-leaving');
    void feedback.offsetWidth;
    feedback.classList.add('is-visible');

    clearTimeout(feedbackHideTimer);
    feedbackHideTimer = window.setTimeout(() => dismissFeedback(), isError ? 7000 : 4500);
}

let feedbackHideTimer;

function dismissFeedback() {
    clearTimeout(feedbackHideTimer);
    if (feedback.hidden) return;
    feedback.classList.add('is-leaving');
    feedback.classList.remove('is-visible');
    window.setTimeout(() => {
        feedback.hidden = true;
        feedback.classList.remove('is-leaving');
    }, 180);
}

feedbackClose.addEventListener('click', dismissFeedback);

connectCloudinaryUploader(
    document.getElementById('productImageFile'),
    document.getElementById('productImage'),
    document.getElementById('productImageUploadStatus'),
    document.getElementById('productImagePreview'),
    { contain: true }
);
connectCloudinaryUploader(
    document.getElementById('comboImageFile'),
    document.getElementById('comboImage'),
    document.getElementById('comboImageUploadStatus'),
    null,
    { contain: true }
);
connectCloudinaryUploader(
    document.getElementById('storeLogoFile'),
    document.getElementById('storeLogoUrl'),
    document.getElementById('storeLogoUploadStatus'),
    document.getElementById('storeLogoPreview'),
    { width: 250, height: 250, contain: true }
);
connectCloudinaryUploader(
    document.getElementById('storeBannerFile'),
    document.getElementById('storeBannerUrl'),
    document.getElementById('storeBannerUploadStatus'),
    document.getElementById('storeBannerPreview'),
    { width: 1600, height: 400 }
);

/**
 * Executa a rotina da função makeButton, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} label Dado utilizado pela função.
 * @param {unknown} className Dado utilizado pela função.
 * @param {unknown} action Dado utilizado pela função.
 * @param {unknown} id Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function makeButton(label, className, action, id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
}

/**
 * Executa a rotina da função asEntries, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} value Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function asEntries(value) {
    return Object.entries(value || {}).filter(([, record]) => record && typeof record === 'object');
}

/**
 * Executa a rotina da função confirmarAcao, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} mensagem Dado utilizado pela função.
 * @param {unknown} titulo Dado utilizado pela função.
 * @param {unknown} confirmar Dado utilizado pela função.
 * @param {unknown} tom Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function confirmarAcao(mensagem, { titulo = 'Confirmar ação', confirmar = 'Confirmar', tom = 'danger' } = {}) {
    adminConfirmTitle.textContent = titulo;
    adminConfirmMessage.textContent = mensagem;
    adminConfirmAccept.textContent = confirmar;
    adminConfirmDialog.dataset.tone = tom;

    return new Promise(resolve => {
        adminConfirmDialog.addEventListener('close', () => {
            resolve(adminConfirmDialog.returnValue === 'confirm');
        }, { once: true });
        adminConfirmDialog.showModal();
        adminConfirmCancel.focus();
    });
}

adminConfirmCancel.addEventListener('click', () => adminConfirmDialog.close('cancel'));
adminConfirmAccept.addEventListener('click', () => adminConfirmDialog.close('confirm'));
adminConfirmDialog.addEventListener('cancel', event => {
    event.preventDefault();
    adminConfirmDialog.close('cancel');
});

const adminTabs = Array.from(document.querySelectorAll('[data-admin-tab]'));
/**
 * Executa a rotina da função ativarAbaAdmin, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} selectedTab Dado utilizado pela função.
 * @param {unknown} focar Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function ativarAbaAdmin(selectedTab, focar = false) {
    adminTabs.forEach(tab => {
        const active = tab === selectedTab;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('[data-admin-panel]').forEach(section => {
        section.hidden = section.dataset.adminPanel !== selectedTab.dataset.adminTab;
    });
    if (focar) selectedTab.focus();
}

adminTabs.forEach(button => {
    button.addEventListener('click', () => {
        ativarAbaAdmin(button);
    });
    button.addEventListener('keydown', event => {
        const currentIndex = adminTabs.indexOf(button);
        let nextIndex;
        if (event.key === 'ArrowRight') {
            nextIndex = (currentIndex + 1) % adminTabs.length;
        } else if (event.key === 'ArrowLeft') {
            nextIndex = (currentIndex - 1 + adminTabs.length) % adminTabs.length;
        } else if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = adminTabs.length - 1;
        } else {
            return;
        }
        event.preventDefault();
        ativarAbaAdmin(adminTabs[nextIndex], true);
    });
});

/**
 * Executa a rotina da função configurarSecaoRecolhivel, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} toggleId Dado utilizado pela função.
 * @param {unknown} panelId Dado utilizado pela função.
 * @param {unknown} labelExpandir Dado utilizado pela função.
 * @param {unknown} labelRecolher Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function configurarSecaoRecolhivel(toggleId, panelId, labelExpandir, labelRecolher) {
    const toggle = document.getElementById(toggleId);
    const content = document.getElementById(panelId);
    toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') !== 'true';
        content.hidden = !expanded;
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.textContent = expanded ? labelRecolher : labelExpandir;
    });
}

configurarSecaoRecolhivel('productFormToggle', 'productFormPanel', 'Mostrar formulário', 'Ocultar formulário');
configurarSecaoRecolhivel('productFiltersToggle', 'adminProductFilters', 'Filtrar', 'Ocultar filtros');
configurarSecaoRecolhivel('productCatalogToggle', 'productCatalogPanel', 'Mostrar cardápio', 'Ocultar cardápio');
configurarSecaoRecolhivel('sectionsManagementToggle', 'sectionsManagementPanel', 'Gerenciar seções', 'Ocultar seções');

document.getElementById('adminLogout').addEventListener('click', async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error('Erro ao sair do painel:', error);
        notify('Não foi possível encerrar a sessão. Tente novamente.', true);
    }
});

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace('/admin-login.html');
        return;
    }
    try {
        const access = await get(ref(db, `administradores/${user.uid}`));
        if (auth.currentUser?.uid !== user.uid) return;
        if (access.val() !== true) {
            await signOut(auth);
            window.location.replace('/admin-login.html');
            return;
        }
        currentAdminUser = user;
        loading.hidden = true;
        panel.hidden = false;
        startListeners();
    } catch (error) {
        console.error('Erro ao verificar autorização administrativa:', error);
        loading.textContent = 'Não foi possível confirmar seu acesso. Recarregue a página.';
    }
});

/**
 * Executa a rotina da função startListeners, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function updateAdminDashboard() {
    const productRecords = asEntries(products);
    const availableCount = productRecords.filter(([, product]) => product.disponivel !== false).length;
    document.getElementById('dashboardProductCount').textContent = String(productRecords.length);
    document.getElementById('dashboardAvailableCount').textContent = String(availableCount);
    document.getElementById('dashboardUnavailableCount').textContent = String(productRecords.length - availableCount);
    document.getElementById('dashboardOfferCount').textContent = String(asEntries(offers).length);
    document.getElementById('dashboardCouponCount').textContent = String(asEntries(coupons).length);
}

function updateConnectionStatus() {
    const status = document.getElementById('adminConnectionStatus');
    status.hidden = navigator.onLine;
}

window.addEventListener('online', () => {
    updateConnectionStatus();
    notify('Conexão restabelecida. Você pode salvar alterações novamente.');
});
window.addEventListener('offline', () => {
    updateConnectionStatus();
    notify('Você ficou offline. Alterações não podem ser enviadas até reconectar.', true);
});
updateConnectionStatus();

function startListeners() {
    onValue(ref(db, 'produtos'), snapshot => {
        products = snapshot.val() || {};
        renderProducts();
        refreshCatalogOptions();
        renderSections();
        refreshCategoryOptions();
        updateAdminDashboard();
    }, error => {
        console.error('Erro ao carregar produtos:', error);
        notify('Não foi possível carregar produtos. Verifique as regras do Realtime Database.', true);
    });
    onValue(ref(db, 'secoes'), snapshot => {
        sections = snapshot.val() || {};
        renderSections();
        refreshCategoryOptions();
    }, error => {
        console.error('Erro ao carregar seções:', error);
        notify('Não foi possível carregar as seções do cardápio.', true);
    });
    onValue(ref(db, 'ofertas'), snapshot => {
        offers = snapshot.val() || {};
        renderOffers();
        refreshCatalogOptions();
        updateAdminDashboard();
    }, error => {
        console.error('Erro ao carregar ofertas:', error);
        notify('Não foi possível carregar ofertas.', true);
    });
    onValue(ref(db, 'combos'), snapshot => {
        combos = snapshot.val() || {};
        renderCombos();
    }, error => {
        console.error('Erro ao carregar combos:', error);
        notify('Não foi possível carregar combos.', true);
    });
    onValue(ref(db, 'cupons'), snapshot => {
        coupons = snapshot.val() || {};
        renderCoupons();
        updateAdminDashboard();
    }, error => {
        console.error('Erro ao carregar cupons:', error);
        notify('Não foi possível carregar cupons.', true);
    });
    // edição de Evento de horario de funcionamento do estabelecimento
    onValue(ref(db, 'configuracoes/funcionamento'), snapshot => {
        const data = snapshot.val() || {
            diasAbertos: [2, 3, 4, 5, 6, 0], //Padrão: terça a domingo
            abertura: '18:00',
            fechamento: '23:00',
            textoExibicao: 'Terça a domingo, 18h às 23h. Segunda-feira fechada'
        };

        const form = document.getElementById('storeHoursForm');
        if (!form) return;

        const diasSet = new Set((data.diasAbertos || []).map(Number));
        form.querySelectorAll('#storeDaysCheckboxes input[type="checkbox"]').forEach(cb => {
            cb.checked = diasSet.has(Number(cb.value));
        });

        form.elements.openTime.value = data.abertura || '18:00';
        form.elements.closeTime.value = data.fechamento || '23:00';
        form.elements.displayText.value = data.textoExibicao || '';
    }, error => {
        console.error('Erro ao carregar horário:', error);
        notify('Não foi possível carregar o horário de funcionamento.', true);
    });
}

// O preço base é necessário somente quando nenhum tamanho foi cadastrado.
const productBasePrice = document.getElementById('productPrice');
const productBasePriceField = productBasePrice.closest('.col-12');
/**
 * Define a função constante updateProductBasePriceRequirement, usada como operação do fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela função.
 */
const updateProductBasePriceRequirement = () => {
    const usesPizzaSizes = Boolean(document.querySelector('#productSizesBox .size-check:checked'));
    productBasePrice.required = !usesPizzaSizes;
    productBasePriceField.hidden = usesPizzaSizes;
};
updateProductBasePriceRequirement();
document.getElementById('productSizesBox')?.addEventListener('change', updateProductBasePriceRequirement);

document.getElementById('productSizesBox')?.addEventListener('change', event => {
    const check = event.target.closest('.size-check');
    if (!check) return;
    const priceInput = check.closest('.input-group')?.querySelector('.size-price');
    if (!priceInput) return;

    priceInput.disabled = !check.checked;
    if (check.checked) {
        priceInput.focus();
    } else {
        priceInput.value = '';
    }
});

const newProductCrustEditor = document.getElementById('newProductCrustEditor');
newProductCrustEditor.addEventListener('change', event => {
    const check = event.target.closest('.crust-check');
    if (!check) return;
    const priceInput = check.closest('.admin-crust-option-row')?.querySelector('.crust-price');
    if (priceInput) priceInput.disabled = !check.checked;
});
newProductCrustEditor.addEventListener('click', handleCrustOptionEditorClick);
resetCrustOptions();

const productObservation = document.getElementById('productObservation');
const productObservationPlaceholder = document.getElementById('productObservationPlaceholder');
productObservation.addEventListener('change', () => {
    productObservationPlaceholder.disabled = !productObservation.checked;
});

const productForm = document.getElementById('productForm');
const productFormBack = document.getElementById('productFormBack');
const productFormNext = document.getElementById('productFormNext');
const productFormSubmit = document.getElementById('productFormSubmit');
let productFormStep = 1;

function showProductFormStep(step) {
    productFormStep = Math.max(1, Math.min(3, step));
    productForm.querySelectorAll('[data-product-step]').forEach(field => {
        field.classList.toggle(
            'product-form-step-hidden',
            Number(field.dataset.productStep) !== productFormStep
        );
    });
    productForm.querySelectorAll('[data-product-step-button]').forEach(button => {
        const buttonStep = Number(button.dataset.productStepButton);
        button.classList.toggle('active', buttonStep === productFormStep);
        button.classList.toggle('completed', buttonStep < productFormStep);
        if (buttonStep === productFormStep) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
    });
    productFormBack.hidden = productFormStep === 1;
    productFormNext.hidden = productFormStep === 3;
    productFormSubmit.hidden = productFormStep !== 3;
    if (productFormStep === 3) updateProductFormSummary();
    document.getElementById('productFormPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateProductFormSummary() {
    const summary = document.getElementById('productFormSummary');
    if (!summary) return;
    const sizeChecks = Array.from(document.querySelectorAll('#productSizesBox .size-check:checked'));
    let price = Number(productForm.elements.price.value);
    if (sizeChecks.length) {
        const sizePrices = sizeChecks
            .map(check => Number(check.closest('.input-group')?.querySelector('.size-price')?.value))
            .filter(value => Number.isFinite(value) && value > 0);
        if (sizePrices.length) price = Math.min(...sizePrices);
    }
    summary.hidden = false;
    summary.querySelector('[data-summary="name"]').textContent = productForm.elements.name.value.trim() || '-';
    summary.querySelector('[data-summary="category"]').textContent = productForm.elements.category.value.trim() || '-';
    summary.querySelector('[data-summary="price"]').textContent = price > 0
        ? `R$ ${price.toFixed(2).replace('.', ',')}`
        : '-';
    const imageUrl = productForm.elements.image.value.trim();
    summary.querySelector('[data-summary="image"]').textContent = imageUrl
        ? 'URL adicionada'
        : 'Não adicionada';
}

function validateProductFormStep(step) {
    if (step === 1) {
        const name = productForm.elements.name;
        const category = productForm.elements.category;
        if (!name.value.trim()) {
            name.reportValidity();
            name.focus();
            return false;
        }
        if (!category.value.trim()) {
            category.reportValidity();
            category.focus();
            return false;
        }
        return true;
    }
    if (step === 2) {
        const sizeChecks = Array.from(document.querySelectorAll('#productSizesBox .size-check:checked'));
        if (!sizeChecks.length) {
            if (!productForm.elements.price.checkValidity()) {
                productForm.elements.price.reportValidity();
                productForm.elements.price.focus();
                return false;
            }
        } else {
            for (const check of sizeChecks) {
                const priceInput = check.closest('.input-group')?.querySelector('.size-price');
                if (!priceInput?.value || Number(priceInput.value) <= 0 || Number(priceInput.value) > 50000) {
                    notify(`Informe um preço válido para o tamanho ${check.value}.`, true);
                    priceInput?.focus();
                    return false;
                }
            }
        }
        return true;
    }
    return true;
}

productFormBack.addEventListener('click', () => showProductFormStep(productFormStep - 1));
productFormNext.addEventListener('click', () => {
    if (validateProductFormStep(productFormStep)) showProductFormStep(productFormStep + 1);
});
productForm.querySelectorAll('[data-product-step-button]').forEach(button => {
    button.addEventListener('click', () => {
        const targetStep = Number(button.dataset.productStepButton);
        if (targetStep <= productFormStep) {
            showProductFormStep(targetStep);
            return;
        }
        for (let step = 1; step < targetStep; step += 1) {
            if (!validateProductFormStep(step)) return;
        }
        showProductFormStep(targetStep);
    });
});
productForm.elements.image.addEventListener('input', () => {
    const preview = document.getElementById('productImagePreview');
    const imageUrl = productForm.elements.image.value.trim();
    if (/^https?:\/\/\S+$/i.test(imageUrl) || imageUrl.startsWith('/')) {
        preview.src = imageUrl;
        preview.hidden = false;
    } else {
        preview.hidden = true;
    }
});
showProductFormStep(1);

function saveProductDraft() {
    if (productFormStep < 1) return;
    const draft = {
        name: productForm.elements.name.value,
        category: productForm.elements.category.value,
        description: productForm.elements.description.value,
        price: productForm.elements.price.value,
        image: productForm.elements.image.value,
        halfAndHalf: productForm.elements.halfAndHalf.checked,
        observation: productForm.elements.observation.checked,
        observationPlaceholder: productForm.elements.observationPlaceholder.value,
        step: productFormStep
    };
    if (draft.name || draft.category || draft.description || draft.price || draft.image) {
        localStorage.setItem(productDraftKey, JSON.stringify(draft));
        document.getElementById('productDraftActions').hidden = false;
    }
}

function restoreProductDraft() {
    const stored = localStorage.getItem(productDraftKey);
    if (!stored) return;
    try {
        const draft = JSON.parse(stored);
        productForm.elements.name.value = draft.name || '';
        productForm.elements.category.value = draft.category || '';
        productForm.elements.description.value = draft.description || '';
        productForm.elements.price.value = draft.price || '';
        productForm.elements.image.value = draft.image || '';
        productForm.elements.halfAndHalf.checked = draft.halfAndHalf !== false;
        productForm.elements.observation.checked = draft.observation === true;
        productForm.elements.observationPlaceholder.value = draft.observationPlaceholder || '';
        productObservationPlaceholder.disabled = !productForm.elements.observation.checked;
        updateProductBasePriceRequirement();
        showProductFormStep(draft.step || 1);
        notify('Rascunho restaurado.');
    } catch (error) {
        localStorage.removeItem(productDraftKey);
    }
}

productForm.addEventListener('input', saveProductDraft);
productForm.addEventListener('change', saveProductDraft);

const draftActions = document.getElementById('productDraftActions');
if (localStorage.getItem(productDraftKey)) draftActions.hidden = false;

document.getElementById('restoreProductDraft').addEventListener('click', restoreProductDraft);
document.getElementById('discardProductDraft').addEventListener('click', () => {
    localStorage.removeItem(productDraftKey);
    draftActions.hidden = true;
    notify('Rascunho descartado.');
});

document.getElementById('productForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    if (!navigator.onLine) {
        notify('Sem conexão. O rascunho foi mantido neste dispositivo; reconecte e tente novamente.', true);
        return;
    }
    if (productFormStep !== 3) {
        for (let step = 1; step <= 2; step += 1) {
            if (!validateProductFormStep(step)) {
                showProductFormStep(step);
                return;
            }
        }
        showProductFormStep(3);
        return;
    }
    submit.disabled = true;
    const submitLabel = submit.textContent;
    submit.textContent = 'Cadastrando...';
    try {
        const name = form.elements.name.value.trim();
        const description = form.elements.description.value.trim();
        const category = canonicalSectionName(form.elements.category.value);
        const imageInput = form.elements.image.value.trim();
        const crustChoice = collectCrustOptions(newProductCrustEditor);
        const additionals = collectAdditionals(document.getElementById('newProductAdditionalEditor'));

        // Coleta os tamanhos marcados em #productSizesBox
        const sizeEntries = Array.from(document.querySelectorAll('#productSizesBox .size-check:checked')).map(check => {
            const priceInput = check.closest('.input-group')?.querySelector('.size-price');
            const sizePrice = Number(priceInput?.value);
            if (!Number.isFinite(sizePrice) || sizePrice <= 0 || sizePrice > 50000) {
                throw new Error(`Informe um preço válido para o tamanho ${check.value}.`);
            }
            return {
                valor: check.value,
                rotulo: `${check.value} — R$ ${sizePrice.toFixed(2).replace('.', ',')}`,
                preco: Math.round(sizePrice * 100) / 100
            };
        });
        const isPizza = sizeEntries.length > 0 || crustChoice.options.length > 0 || /pizza/i.test(category);
        let price = Number(form.elements.price?.value);
        if (sizeEntries.length) {
            price = Math.min(...sizeEntries.map(item => item.preco));
        }

        if (!name || !category || category.length > 60 || !Number.isFinite(price) || price <= 0 || price > 50000) {
            throw new Error('Informe nome, seção e um preço válido (ou marque pelo menos um tamanho).');
        }
        const normalizedName = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
        const duplicateProduct = asEntries(products).some(([, product]) => {
            const existingName = String(product.nome || '').normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
            return existingName === normalizedName;
        });
        if (duplicateProduct) {
            throw new Error(`Já existe um produto cadastrado com o nome "${name}".`);
        }

        let imageUrl = fallbackImage;
        if (imageInput) {
            const isAbsoluteHttpUrl = /^https?:\/\/\S+$/i.test(imageInput);
            const isHostingPath = imageInput.startsWith('/') && !imageInput.startsWith('//');
            if (!isAbsoluteHttpUrl && !isHostingPath) {
                throw new Error('Informe uma URL http(s) ou um caminho do Hosting começando com /.');
            }
            imageUrl = imageInput;
        }

        const productData = {
            nome: name,
            descricao: description,
            categoria: category,
            tipo: isPizza ? 'pizza' : 'produto',
            preco: Math.round(price * 100) / 100,
            permiteMeioAMeio: isPizza && sizeEntries.length > 0 && form.elements.halfAndHalf.checked,
            observacao: form.elements.observation.checked,
            adicionais: additionals.length ? additionals : {},
            adicionaisDefinidos: true,
            disponivel: true,
            atualizadoEm: Date.now()
        };
        if (imageUrl) productData.imagemUrl = imageUrl;

        const optionGroups = [];
        if (sizeEntries.length) {
            optionGroups.push({
                rotulo: 'Tamanho',
                classe: 'pizza-size',
                obrigatorio: true,
                opcoes: sizeEntries
            });
        }
        if (crustChoice.options.length) {
            const choices = /^borda\b/i.test(crustChoice.label)
                ? [{ valor: 'Sem borda', rotulo: 'Sem borda', extra: 0, selecionada: true }, ...crustChoice.options]
                : crustChoice.options;
            optionGroups.push({
                rotulo: crustChoice.label,
                classe: 'pizza-crust',
                obrigatorio: true,
                opcoes: choices
            });
        }
        if (optionGroups.length) productData.opcoes = optionGroups;
        if (form.elements.observation.checked) {
            productData.observacaoPlaceholder = form.elements.observationPlaceholder.value.trim()
                || 'Ex.: sem cebola, adicionar milho';
        }

        const productRef = push(ref(db, 'produtos'));
        const updates = {
            [`produtos/${productRef.key}`]: productData
        };

        addSectionIfMissing(category, updates);
        await update(ref(db), updates);

        form.reset();
        form.querySelectorAll('details').forEach(section => {
            section.open = false;
        });
        document.querySelectorAll('#productSizesBox .size-price').forEach(input => {
            input.disabled = true;
            input.value = '';
        });
        updateProductBasePriceRequirement();
        resetCrustOptions();
        productObservationPlaceholder.disabled = true;
        document.querySelector('#newProductAdditionalEditor .admin-additional-list').replaceChildren();
        const preview = document.getElementById('productImagePreview');
        preview.hidden = true;
        preview.removeAttribute('src');
        document.getElementById('productFormSummary').hidden = true;
        localStorage.removeItem(productDraftKey);
        document.getElementById('productDraftActions').hidden = true;
        showProductFormStep(1);
        writeAdminLog('produto_cadastrado', productRef.key, name);
        notify('Produto cadastrado e publicado no cardápio.');
    } catch (error) {
        console.error('Erro ao cadastrar produto:', error);
        notify(error.message || 'Não foi possível cadastrar o produto.', true);
    } finally {
        submit.disabled = false;
        submit.textContent = submitLabel;
    }
});

document.getElementById('sectionForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const name = form.elements.name.value.trim();
        if (!name) throw new Error('Informe um nome para a seção.');
        if (asEntries(sections).some(([, section]) =>
            String(section.nome || '').trim().toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR')
        )) {
            throw new Error('Já existe uma seção com esse nome.');
        }
        const sectionRef = push(ref(db, 'secoes'));
        await update(ref(db, `secoes/${sectionRef.key}`), {
            nome: name,
            ordem: asEntries(sections).length,
            ativo: true,
            atualizadoEm: Date.now()
        });
        form.reset();
        notify('Seção criada. Agora você pode cadastrar produtos nela.');
    } catch (error) {
        console.error('Erro ao criar seção:', error);
        notify(error.message || 'Não foi possível criar a seção.', true);
    } finally {
        button.disabled = false;
    }
});

/**
 * Executa a rotina da função renderProducts, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderProducts() {
    const container = document.getElementById('productsByCategory');
    container.replaceChildren();
    const categoryFilter = document.getElementById('adminProductCategoryFilter');
    const availabilityFilter = document.getElementById('adminProductAvailabilityFilter');
    const searchQuery = normalizarBuscaProduto(document.getElementById('adminProductSearch').value);
    const filterSummary = document.getElementById('adminProductFilterSummary');
    const allRecords = asEntries(products);
    const selectedCategory = categoryFilter.value;
    const categories = [...new Set(allRecords.map(([, product]) =>
        String(product.categoria || 'Outros').trim() || 'Outros'
    ))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    categoryFilter.replaceChildren();
    const allCategoriesOption = document.createElement('option');
    allCategoriesOption.value = '';
    allCategoriesOption.textContent = 'Todas as seções';
    categoryFilter.append(allCategoriesOption);
    categories.forEach(category => {
        const option = document.createElement('option');
        option.value = category;
        option.textContent = category;
        categoryFilter.append(option);
    });
    categoryFilter.value = categories.includes(selectedCategory) ? selectedCategory : '';

    const filteredRecords = filtrarProdutos(
        allRecords,
        searchQuery,
        categoryFilter.value,
        availabilityFilter.value
    );

    filterSummary.textContent = `Exibindo ${filteredRecords.length} de ${allRecords.length} produtos.`;
    if (!allRecords.length) {
        container.textContent = 'Nenhum produto cadastrado ainda.';
        return;
    }
    if (!filteredRecords.length) {
        container.textContent = 'Nenhum produto corresponde aos filtros atuais.';
        return;
    }

    const groups = new Map();
    filteredRecords.forEach(([id, product]) => {
        const category = String(product.categoria || 'Outros').trim() || 'Outros';
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push([id, product]);
    });

    [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).forEach(([category, records]) => {
        const group = document.createElement('section');
        group.className = 'admin-category';
        const heading = document.createElement('h3');
        heading.textContent = category;
        group.append(heading);
        records.sort(([, a], [, b]) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
        records.forEach(([id, product]) => {
            const row = document.createElement('article');
            row.className = 'admin-product admin-product-edit';
            const imageSlot = document.createElement('div');
            imageSlot.className = 'admin-product-image-slot';
            const imagePlaceholder = document.createElement('span');
            imagePlaceholder.className = 'admin-product-image-placeholder';
            imagePlaceholder.setAttribute('role', 'img');
            imagePlaceholder.setAttribute('aria-label', 'Sem foto');
            const image = document.createElement('img');
            image.alt = '';
            image.hidden = true;
            image.addEventListener('load', () => {
                image.hidden = false;
                imagePlaceholder.hidden = true;
            });
            image.addEventListener('error', () => {
                image.hidden = true;
                imagePlaceholder.hidden = false;
            });
            if (product.imagemUrl) image.src = product.imagemUrl;
            imageSlot.append(imagePlaceholder, image);
            const batchSelect = document.createElement('input');
            batchSelect.type = 'checkbox';
            batchSelect.className = 'form-check-input admin-product-batch-checkbox';
            batchSelect.dataset.batchProductId = id;
            batchSelect.checked = selectedProductIds.has(id);
            batchSelect.setAttribute('aria-label', `Selecionar ${product.nome || 'produto'} para ações em lote`);
            batchSelect.addEventListener('change', () => {
                if (batchSelect.checked) selectedProductIds.add(id);
                else selectedProductIds.delete(id);
                updateSelectedProductCount();
            });
            imageSlot.append(batchSelect);
            const form = document.createElement('div');
            form.className = 'admin-product-editor';
            form.dataset.productId = id;
            const name = createEditorField('Nome', product.nome || '', 'text', 'name');
            name.input.maxLength = 100;
            name.input.required = true;
            const description = createEditorField('Descrição', product.descricao || '', 'text', 'description');
            description.input.maxLength = 300;
            const categoryInput = createEditorField('Seção', product.categoria || 'Outros', 'text', 'category');
            categoryInput.input.setAttribute('list', 'productCategories');
            categoryInput.input.maxLength = 60;
            categoryInput.input.required = true;
            const imageInput = createEditorField('Imagem (caminho ou URL)', product.imagemUrl || '', 'text', 'image');
            imageInput.input.maxLength = 1000;
            const uploadInput = document.createElement('input');
            uploadInput.className = 'form-control form-control-sm';
            uploadInput.type = 'file';
            uploadInput.accept = 'image/jpeg,image/png,image/webp';
            uploadInput.setAttribute('aria-label', `Enviar nova imagem para ${product.nome || 'produto'}`);
            const uploadStatus = document.createElement('small');
            uploadStatus.className = 'image-upload-status';
            const imageHelp = document.createElement('small');
            imageHelp.className = 'form-text';
            imageHelp.textContent = 'JPG, PNG ou WebP, até 5 MB. Ajustada dentro de 500 x 273 px, sem corte nem deformação.';
            imageInput.wrapper.append(uploadInput, imageHelp, uploadStatus);
            connectCloudinaryUploader(uploadInput, imageInput.input, uploadStatus, image, { contain: true });
            const editorFields = [name.wrapper, description.wrapper, categoryInput.wrapper, imageInput.wrapper];
            const additionalEditor = createAdditionalEditor(
                product.adicionaisDefinidos === true || Array.isArray(product.adicionais) || product.adicionais
                    ? product.adicionais
                    : defaultAdditionals
            );
            additionalEditor.dataset.productId = id;
            editorFields.push(additionalEditor);
            const options = Array.isArray(product.opcoes) ? product.opcoes : [];
            const hasPizzaSize = options.some(group => group.classe === 'pizza-size');
            if (hasPizzaSize) {
                const halfAndHalfLabel = document.createElement('label');
                halfAndHalfLabel.className = 'form-check';
                const halfAndHalf = document.createElement('input');
                halfAndHalf.className = 'form-check-input';
                halfAndHalf.type = 'checkbox';
                halfAndHalf.dataset.field = 'half-and-half';
                halfAndHalf.checked = product.permiteMeioAMeio !== false;
                const halfAndHalfText = document.createElement('span');
                halfAndHalfText.className = 'form-check-label';
                halfAndHalfText.textContent = 'Permitir este sabor em pizzas meio a meio';
                halfAndHalfLabel.append(halfAndHalf, halfAndHalfText);
                editorFields.push(halfAndHalfLabel);
            }
            const observationLabel = document.createElement('label');
            observationLabel.className = 'form-check';
            const observation = document.createElement('input');
            observation.className = 'form-check-input';
            observation.type = 'checkbox';
            observation.dataset.field = 'observation';
            observation.checked = product.observacao === true;
            const observationText = document.createElement('span');
            observationText.className = 'form-check-label';
            observationText.textContent = 'Permitir observação neste produto';
            observationLabel.append(observation, observationText);
            editorFields.push(observationLabel);
            const observationPlaceholder = createEditorField(
                'Texto de exemplo da observação',
                product.observacaoPlaceholder || 'Ex.: sem cebola, adicionar milho',
                'text',
                'observation-placeholder'
            );
            observationPlaceholder.input.maxLength = 120;
            observationPlaceholder.input.disabled = !observation.checked;
            observation.addEventListener('change', () => {
                observationPlaceholder.input.disabled = !observation.checked;
            });
            editorFields.push(observationPlaceholder.wrapper);
            const optionPriceInputs = [];
            let hasChoiceGroup = false;
            options.forEach((group, groupIndex) => {
                if (group.classe === 'pizza-crust') {
                    editorFields.push(createProductChoiceGroupEditor(group, groupIndex, id));
                    hasChoiceGroup = true;
                    return;
                }
                (group.opcoes || []).forEach((option, optionIndex) => {
                    if (Number.isFinite(Number(option.preco))) {
                        const field = createEditorField(`${group.rotulo}: ${option.valor}`, Number(option.preco).toFixed(2), 'number', 'option-price');
                        field.input.min = '0.01';
                        field.input.max = '50000';
                        field.input.step = '0.01';
                        field.input.dataset.group = String(groupIndex);
                        field.input.dataset.option = String(optionIndex);
                        optionPriceInputs.push(field.input);
                        editorFields.push(field.wrapper);
                    }
                });
            });
            const addChoiceGroup = makeButton(
                'Adicionar grupo de opções',
                'btn btn-outline-secondary btn-sm',
                'add-product-choice-group',
                id
            );
            addChoiceGroup.hidden = hasChoiceGroup;
            editorFields.push(addChoiceGroup);
            if (!optionPriceInputs.length) {
                const price = createEditorField('Preço (R$)', String(Number(product.preco) || ''), 'number', 'price');
                price.input.min = '0.01';
                price.input.max = '50000';
                price.input.step = '0.01';
                price.input.required = true;
                editorFields.push(price.wrapper);
            }
            form.append(...editorFields);
            const availability = document.createElement('span');
            const available = product.disponivel !== false;
            availability.className = `status-pill ${available ? 'available' : 'unavailable'}`;
            availability.textContent = available ? 'Disponível' : 'Esgotado';
            const actions = document.createElement('div');
            actions.className = 'admin-product-actions';
            const save = makeButton('Salvar alterações', 'btn btn-danger btn-sm', 'save-product', id);
            const toggle = makeButton(available ? 'Marcar esgotado' : 'Ativar', 'btn btn-outline-secondary btn-sm', 'toggle-product', id);
            const cancel = makeButton('Cancelar edição', 'btn btn-outline-secondary btn-sm', 'cancel-product-edit', id);
            const deleteButton = makeButton('Excluir', 'btn btn-outline-danger btn-sm', 'delete-product', id);
            actions.append(availability, save, cancel, toggle, deleteButton);
            row.append(imageSlot, form, actions);
            group.append(row);
        });
        container.append(group);
    });
}

function updateSelectedProductCount() {
    const count = selectedProductIds.size;
    document.getElementById('selectedProductCount').textContent = `${count} selecionado${count === 1 ? '' : 's'}`;
    document.getElementById('adminProductBatchActions').hidden = count === 0;
}

async function runBatchProductAvailability(disponivel) {
    if (!selectedProductIds.size) return;
    if (!navigator.onLine) {
        notify('Reconecte à internet antes de aplicar ações em lote.', true);
        return;
    }
    const buttonIds = ['batchEnableProducts', 'batchDisableProducts'];
    buttonIds.forEach(id => document.getElementById(id).disabled = true);
    try {
        const updates = {};
        selectedProductIds.forEach(id => {
            updates[`produtos/${id}/disponivel`] = disponivel;
            updates[`produtos/${id}/atualizadoEm`] = Date.now();
        });
        await update(ref(db), updates);
        const count = selectedProductIds.size;
        writeAdminLog(disponivel ? 'produtos_disponibilizados_lote' : 'produtos_esgotados_lote', '', `${count} produtos`);
        selectedProductIds.clear();
        updateSelectedProductCount();
        document.getElementById('selectAllVisibleProducts').checked = false;
        notify(`${count} produto${count === 1 ? '' : 's'} atualizado${count === 1 ? '' : 's'}.`);
    } catch (error) {
        console.error('Erro ao atualizar produtos em lote:', error);
        notify('Não foi possível aplicar a ação em lote.', true);
    } finally {
        buttonIds.forEach(id => document.getElementById(id).disabled = false);
    }
}

document.getElementById('batchEnableProducts').addEventListener('click', () => runBatchProductAvailability(true));
document.getElementById('batchDisableProducts').addEventListener('click', () => runBatchProductAvailability(false));
document.getElementById('batchDeleteProducts').addEventListener('click', async () => {
    if (!selectedProductIds.size) return;
    if (!await confirmarAcao(
        `Excluir ${selectedProductIds.size} produto(s) selecionado(s)? Esta ação não pode ser desfeita.`,
        { titulo: 'Excluir produtos?', confirmar: 'Excluir selecionados' }
    )) return;
    if (!navigator.onLine) {
        notify('Reconecte à internet antes de excluir produtos.', true);
        return;
    }
    try {
        const updates = {};
        selectedProductIds.forEach(id => { updates[`produtos/${id}`] = null; });
        await update(ref(db), updates);
        const count = selectedProductIds.size;
        writeAdminLog('produtos_excluidos_lote', '', `${count} produtos`);
        selectedProductIds.clear();
        updateSelectedProductCount();
        document.getElementById('selectAllVisibleProducts').checked = false;
        notify(`${count} produto${count === 1 ? '' : 's'} excluído${count === 1 ? '' : 's'}.`);
    } catch (error) {
        console.error('Erro ao excluir produtos em lote:', error);
        notify('Não foi possível excluir os produtos selecionados.', true);
    }
});

document.getElementById('selectAllVisibleProducts').addEventListener('change', event => {
    document.querySelectorAll('[data-batch-product-id]').forEach(checkbox => {
        checkbox.checked = event.target.checked;
        const id = checkbox.dataset.batchProductId;
        if (event.target.checked) selectedProductIds.add(id);
        else selectedProductIds.delete(id);
    });
    updateSelectedProductCount();
});
updateSelectedProductCount();

/**
 * Executa a rotina da função normalizarBuscaProduto, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} value Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function normalizarBuscaProduto(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('pt-BR');
}

/**
 * Executa a rotina da função filtrarProdutos, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} records Dado utilizado pela função.
 * @param {unknown} query Dado utilizado pela função.
 * @param {unknown} selectedCategory Dado utilizado pela função.
 * @param {unknown} availability Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function filtrarProdutos(records, query, selectedCategory, availability) {
    return records.filter(([, product]) => {
        const category = String(product.categoria || 'Outros').trim() || 'Outros';
        const available = product.disponivel !== false;
        const searchableText = normalizarBuscaProduto(`${product.nome || ''} ${product.descricao || ''} ${category}`);
        if (selectedCategory && category !== selectedCategory) return false;
        if (availability === 'available' && !available) return false;
        if (availability === 'unavailable' && available) return false;
        return !query || searchableText.includes(query);
    });
}

document.getElementById('adminProductSearch').addEventListener('input', renderProducts);
document.getElementById('adminProductCategoryFilter').addEventListener('change', renderProducts);
document.getElementById('adminProductAvailabilityFilter').addEventListener('change', renderProducts);
document.getElementById('clearAdminProductFilters').addEventListener('click', () => {
    document.getElementById('adminProductSearch').value = '';
    document.getElementById('adminProductCategoryFilter').value = '';
    document.getElementById('adminProductAvailabilityFilter').value = 'all';
    renderProducts();
});

/**
 * Executa a rotina da função createEditorField, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} labelText Dado utilizado pela função.
 * @param {unknown} value Dado utilizado pela função.
 * @param {unknown} type Dado utilizado pela função.
 * @param {unknown} fieldName Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createEditorField(labelText, value, type, fieldName) {
    const wrapper = document.createElement('label');
    wrapper.className = 'admin-editor-field';
    const label = document.createElement('span');
    label.textContent = labelText;
    const input = document.createElement('input');
    input.className = 'form-control form-control-sm';
    input.type = type;
    input.value = value;
    input.dataset.field = fieldName;
    wrapper.append(label, input);
    return { wrapper, input };
}

/**
 * Executa a rotina da função createAdditionalEditor, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} additionals Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createAdditionalEditor(additionals = []) {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'admin-additional-editor';
    fieldset.dataset.productAdditionalGroup = 'true';
    const legend = document.createElement('legend');
    legend.textContent = 'Adicionais disponíveis';
    const list = document.createElement('div');
    list.className = 'admin-additional-list';
    const records = Array.isArray(additionals)
        ? additionals
        : additionals && typeof additionals === 'object'
            ? Object.values(additionals)
            : [];
    records.forEach(additional => list.append(createAdditionalRow(additional)));
    const addButton = makeButton('Adicionar adicional', 'btn btn-outline-secondary btn-sm', 'add-additional', '');
    fieldset.append(legend, list, addButton);
    return fieldset;
}

/**
 * Executa a rotina da função createAdditionalRow, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} additional Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createAdditionalRow(additional = {}) {
    const record = additional && typeof additional === 'object' ? additional : {};
    const row = document.createElement('div');
    row.className = 'admin-additional-row';
    const name = document.createElement('input');
    name.className = 'form-control form-control-sm';
    name.type = 'text';
    name.maxLength = 60;
    name.placeholder = 'Nome (ex.: Bacon)';
    name.value = String(record.nome || '');
    name.dataset.additionalField = 'name';
    name.setAttribute('aria-label', 'Nome do adicional');
    const price = document.createElement('input');
    price.className = 'form-control form-control-sm';
    price.type = 'number';
    price.min = '0.01';
    price.max = '50000';
    price.step = '0.01';
    price.placeholder = 'Preço';
    price.value = Number.isFinite(Number(record.preco)) ? String(record.preco) : '';
    price.dataset.additionalField = 'price';
    price.setAttribute('aria-label', 'Preço do adicional');
    const removeButton = makeButton('Remover', 'btn btn-outline-danger btn-sm', 'remove-additional', '');
    row.append(name, price, removeButton);
    return row;
}

/**
 * Executa a rotina da função createCrustOptionRow, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} nome Dado utilizado pela função.
 * @param {unknown} extra Dado utilizado pela função.
 * @param {unknown} ativo Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createCrustOptionRow({ nome = '', extra = 3, ativo = false } = {}) {
    const row = document.createElement('div');
    row.className = 'row g-2 align-items-center admin-crust-option-row';

    const toggleColumn = document.createElement('div');
    toggleColumn.className = 'col-auto';
    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'form-check mb-0';
    const toggle = document.createElement('input');
    toggle.className = 'form-check-input crust-check';
    toggle.type = 'checkbox';
    toggle.checked = ativo;
    toggle.setAttribute('aria-label', `Disponibilizar ${nome || 'esta opção'}`);
    toggleLabel.append(toggle);
    toggleColumn.append(toggleLabel);

    const nameColumn = document.createElement('div');
    nameColumn.className = 'col';
    const name = document.createElement('input');
    name.className = 'form-control';
    name.type = 'text';
    name.maxLength = 60;
    name.value = nome;
    name.placeholder = 'Nome da opção (ex.: Chocolate)';
    name.dataset.crustField = 'name';
    name.setAttribute('aria-label', 'Nome da opção da pizza');
    nameColumn.append(name);

    const priceColumn = document.createElement('div');
    priceColumn.className = 'col-12 col-md-3';
    const price = document.createElement('input');
    price.className = 'form-control crust-price';
    price.type = 'number';
    price.min = '0';
    price.max = '50000';
    price.step = '0.01';
    price.value = String(extra);
    price.disabled = !ativo;
    price.setAttribute('aria-label', `Valor extra para ${nome || 'esta opção'}`);
    priceColumn.append(price);

    const removeColumn = document.createElement('div');
    removeColumn.className = 'col-auto';
    removeColumn.append(makeButton('Remover', 'btn btn-outline-danger btn-sm', 'remove-crust-option', ''));
    row.append(toggleColumn, nameColumn, priceColumn, removeColumn);
    return row;
}

/**
 * Executa a rotina da função createProductChoiceOptionRow, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} option Dado utilizado pela função.
 * @param {unknown} optionIndex Dado utilizado pela função.
 * @param {unknown} productId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createProductChoiceOptionRow(option = {}, optionIndex = -1, productId) {
    const row = document.createElement('div');
    row.className = 'admin-additional-row admin-product-choice-row';
    row.dataset.optionIndex = String(optionIndex);

    const name = document.createElement('input');
    name.className = 'form-control form-control-sm';
    name.type = 'text';
    name.maxLength = 60;
    name.value = String(option.valor || '');
    name.placeholder = 'Nome da opção';
    name.dataset.choiceField = 'name';
    name.setAttribute('aria-label', 'Nome da opção');

    const extra = document.createElement('input');
    extra.className = 'form-control form-control-sm';
    extra.type = 'number';
    extra.min = '0';
    extra.max = '50000';
    extra.step = '0.01';
    extra.value = String(Number(option.extra) || 0);
    extra.dataset.choiceField = 'extra';
    extra.setAttribute('aria-label', `Valor extra para ${option.valor || 'esta opção'}`);

    row.append(
        name,
        extra,
        makeButton('Remover', 'btn btn-outline-danger btn-sm', 'remove-product-choice-option', productId)
    );
    return row;
}

/**
 * Executa a rotina da função createProductChoiceGroupEditor, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} group Dado utilizado pela função.
 * @param {unknown} groupIndex Dado utilizado pela função.
 * @param {unknown} productId Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function createProductChoiceGroupEditor(group, groupIndex, productId) {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'admin-additional-editor';
    fieldset.dataset.productChoiceGroup = 'true';
    fieldset.dataset.groupIndex = String(groupIndex);
    const legend = document.createElement('legend');
    legend.textContent = 'Opções de escolha';
    const label = createEditorField('Nome do grupo', group.rotulo || 'Borda recheada', 'text', 'choice-group-label');
    label.input.maxLength = 60;
    const list = document.createElement('div');
    list.className = 'admin-additional-list';
    (group.opcoes || []).forEach((option, optionIndex) => {
        list.append(createProductChoiceOptionRow(option, optionIndex, productId));
    });
    const actions = document.createElement('div');
    actions.className = 'd-flex flex-wrap gap-2';
    actions.append(
        makeButton('Adicionar opção', 'btn btn-outline-secondary btn-sm', 'add-product-choice-option', productId),
        makeButton('Remover grupo', 'btn btn-outline-danger btn-sm', 'remove-product-choice-group', productId)
    );
    fieldset.append(legend, label.wrapper, list, actions);
    return fieldset;
}

/**
 * Executa a rotina da função handleProductChoiceEditorClick, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} event Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function handleProductChoiceEditorClick(event) {
    const button = event.target.closest([
        'button[data-action="add-product-choice-group"]',
        'button[data-action="add-product-choice-option"]',
        'button[data-action="remove-product-choice-option"]',
        'button[data-action="remove-product-choice-group"]'
    ].join(','));
    if (!button) return;
    const editor = button.closest('.admin-product-editor');
    if (!editor) return;
    if (button.dataset.action === 'add-product-choice-group') {
        if (editor.querySelector('[data-product-choice-group]')) return;
        const group = createProductChoiceGroupEditor({ rotulo: 'Borda recheada', opcoes: [] }, -1, button.dataset.id);
        const row = createProductChoiceOptionRow({}, -1, button.dataset.id);
        group.querySelector('.admin-additional-list').append(row);
        editor.insertBefore(group, button);
        button.hidden = true;
        row.querySelector('[data-choice-field="name"]').focus();
    } else if (button.dataset.action === 'add-product-choice-option') {
        const list = button.closest('[data-product-choice-group]').querySelector('.admin-additional-list');
        const row = createProductChoiceOptionRow({}, -1, button.dataset.id);
        list.append(row);
        row.querySelector('[data-choice-field="name"]').focus();
    } else if (button.dataset.action === 'remove-product-choice-option') {
        button.closest('.admin-product-choice-row').remove();
    } else if (button.dataset.action === 'remove-product-choice-group') {
        const group = button.closest('[data-product-choice-group]');
        if (Number(group.dataset.groupIndex) >= 0) editor.dataset.choiceGroupRemoved = 'true';
        group.remove();
        const addButton = editor.querySelector('button[data-action="add-product-choice-group"]');
        if (addButton) addButton.hidden = false;
    }
}

/**
 * Executa a rotina da função resetCrustOptions, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function resetCrustOptions() {
    document.getElementById('productPizzaChoiceLabel').value = 'Borda recheada';
    document.getElementById('newProductCrustOptions').replaceChildren(
        createCrustOptionRow({ nome: 'Catupiry' }),
        createCrustOptionRow({ nome: 'Cheddar' })
    );
}

/**
 * Executa a rotina da função collectCrustOptions, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} editor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function collectCrustOptions(editor) {
    const label = document.getElementById('productPizzaChoiceLabel').value.trim();
    const options = [];
    const names = new Set();
    editor.querySelectorAll('.admin-crust-option-row').forEach(row => {
        if (!row.querySelector('.crust-check').checked) return;
        const name = row.querySelector('[data-crust-field="name"]').value.trim();
        const priceInput = row.querySelector('.crust-price');
        const extra = Number(priceInput.value);
        if (!name || name.length > 60 || !Number.isFinite(extra) || extra < 0 || extra > 50000) {
            throw new Error('Preencha nome e preço extra válido para cada opção selecionada.');
        }
        const normalizedName = name.toLocaleLowerCase('pt-BR');
        if (names.has(normalizedName)) throw new Error(`A opção "${name}" está repetida.`);
        if (/^borda\b/i.test(label) && normalizedName === 'sem borda') {
            throw new Error('“Sem borda” já é incluída automaticamente nas opções de borda.');
        }
        names.add(normalizedName);
        const roundedExtra = Math.round(extra * 100) / 100;
        const extraLabel = roundedExtra > 0
            ? ` + R$ ${roundedExtra.toFixed(2).replace('.', ',')}`
            : '';
        options.push({
            valor: name,
            rotulo: `${name}${extraLabel}`,
            extra: roundedExtra
        });
    });
    if (options.length && (!label || label.length > 60)) {
        throw new Error('Informe um nome válido para o grupo de opções da pizza.');
    }
    return { label, options };
}

/**
 * Executa a rotina da função handleCrustOptionEditorClick, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} event Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function handleCrustOptionEditorClick(event) {
    const button = event.target.closest('button[data-action="add-crust-option"], button[data-action="remove-crust-option"]');
    if (!button) return;
    if (button.dataset.action === 'add-crust-option') {
        const row = createCrustOptionRow({ ativo: true, extra: 0 });
        document.getElementById('newProductCrustOptions').append(row);
        row.querySelector('[data-crust-field="name"]').focus();
    } else {
        button.closest('.admin-crust-option-row').remove();
    }
}

/**
 * Executa a rotina da função collectAdditionals, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} editor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function collectAdditionals(editor) {
    const additionals = [];
    const names = new Set();
    editor.querySelectorAll('[data-product-additional-group] .admin-additional-row').forEach(row => {
        const name = row.querySelector('[data-additional-field="name"]').value.trim();
        const price = Number(row.querySelector('[data-additional-field="price"]').value);
        if (!name && !row.querySelector('[data-additional-field="price"]').value) return;
        if (!name || name.length > 60 || !Number.isFinite(price) || price <= 0 || price > 50000) {
            throw new Error('Preencha nome e preço válido para cada adicional.');
        }
        const normalizedName = name.toLocaleLowerCase('pt-BR');
        if (names.has(normalizedName)) throw new Error(`O adicional "${name}" está repetido.`);
        names.add(normalizedName);
        additionals.push({ nome: name, preco: Math.round(price * 100) / 100 });
    });
    return additionals;
}

/**
 * Executa a rotina da função handleAdditionalEditorClick, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} event Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function handleAdditionalEditorClick(event) {
    const button = event.target.closest('button[data-action="add-additional"], button[data-action="remove-additional"]');
    if (!button) return;
    const editor = button.closest('.admin-additional-editor');
    if (!editor) return;
    if (button.dataset.action === 'add-additional') {
        editor.querySelector('.admin-additional-list').append(createAdditionalRow());
        editor.querySelector('.admin-additional-row:last-child [data-additional-field="name"]').focus();
    } else {
        button.closest('.admin-additional-row').remove();
    }
}

document.getElementById('newProductAdditionalEditor').addEventListener('click', handleAdditionalEditorClick);

/**
 * Executa a rotina da função addSectionIfMissing, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} name Dado utilizado pela função.
 * @param {unknown} updates Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function addSectionIfMissing(name, updates) {
    const normalized = name.trim().toLocaleLowerCase('pt-BR');
    const existing = asEntries(sections).find(([, section]) =>
        String(section.nome || '').trim().toLocaleLowerCase('pt-BR') === normalized
    );
    if (existing) {
        if (existing[1].ativo === false) updates[`secoes/${existing[0]}/ativo`] = true;
        return;
    }
    const sectionRef = push(ref(db, 'secoes'));
    updates[`secoes/${sectionRef.key}`] = {
        nome: name.trim(),
        ordem: asEntries(sections).length,
        ativo: true,
        atualizadoEm: Date.now()
    };
}
// Habilita o input de preço apenas quando o tamanho estiver marcado
document.getElementById('productSizesBox')?.addEventListener('change', event => {
    const check = event.target.closest('.size-check');
    if (!check) return;
    const priceInput = check.closest('.input-group')?.querySelector('.size-price');
    if (!priceInput) return;

    priceInput.disabled = !check.checked;
    if (check.checked) {
        priceInput.focus();
    } else {
        priceInput.value = '';
    }
});

/**
 * Executa a rotina da função canonicalSectionName, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} name Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function canonicalSectionName(name) {
    const trimmed = name.trim();
    const existing = asEntries(sections).find(([, section]) =>
        String(section.nome || '').trim().toLocaleLowerCase('pt-BR') === trimmed.toLocaleLowerCase('pt-BR')
    );
    return existing ? String(existing[1].nome).trim() : trimmed;
}

/**
 * Executa a rotina da função refreshCategoryOptions, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function refreshCategoryOptions() {
    const datalist = document.getElementById('productCategories');
    datalist.replaceChildren();
    const names = new Set([
        ...asEntries(sections).map(([, section]) => String(section.nome || '').trim()),
        ...asEntries(products).map(([, product]) => String(product.categoria || '').trim())
    ]);
    [...names].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR')).forEach(name => {
        const option = document.createElement('option');
        option.value = name;
        datalist.append(option);
    });
}

/**
 * Executa a rotina da função renderSections, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderSections() {
    const container = document.getElementById('sectionsList');
    container.replaceChildren();
    const records = asEntries(sections).sort(([, a], [, b]) =>
        Number(a.ordem || 0) - Number(b.ordem || 0) || String(a.nome).localeCompare(String(b.nome), 'pt-BR')
    );
    if (!records.length) {
        container.textContent = 'Nenhuma seção criada ainda.';
        return;
    }
    records.forEach(([id, section]) => {
        const row = document.createElement('article');
        row.className = 'admin-record admin-section-record';
        const name = createEditorField('Nome da seção', section.nome || '', 'text', 'section-name');
        name.input.maxLength = 60;
        name.input.required = true;
        const active = section.ativo !== false;
        const status = document.createElement('span');
        status.className = `status-pill ${active ? 'available' : 'unavailable'}`;
        status.textContent = active ? 'Visível' : 'Oculta';
        const actions = document.createElement('div');
        actions.className = 'd-flex flex-wrap gap-2';
        actions.append(
            status,
            makeButton('Salvar nome', 'btn btn-outline-danger btn-sm', 'save-section', id),
            makeButton(active ? 'Ocultar seção' : 'Exibir seção', 'btn btn-outline-secondary btn-sm', 'toggle-section', id)
        );
        const hasProducts = asEntries(products).some(([, product]) => product.categoria === section.nome);
        const deleteButton = makeButton('Excluir seção vazia', 'btn btn-outline-danger btn-sm', 'delete-section', id);
        deleteButton.disabled = hasProducts;
        if (hasProducts) deleteButton.title = 'Mova ou exclua os produtos desta seção antes de removê-la.';
        actions.append(deleteButton);
        row.append(name.wrapper, actions);
        container.append(row);
    });
}

document.getElementById('productsByCategory').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { id, action } = button.dataset;
    const product = products[id];
    if (!product) return;
    if (action === 'save-product') {
        const editor = button.closest('.admin-product')?.querySelector('.admin-product-editor');
        const name = editor?.querySelector('[data-field="name"]')?.value.trim();
        const description = editor?.querySelector('[data-field="description"]')?.value.trim() || '';
        const category = canonicalSectionName(editor?.querySelector('[data-field="category"]')?.value || '');
        const imageUrl = editor?.querySelector('[data-field="image"]')?.value.trim() || fallbackImage;
        const halfAndHalf = editor?.querySelector('[data-field="half-and-half"]');
        const validImage = !imageUrl || /^https?:\/\/\S+$/i.test(imageUrl) || (imageUrl.startsWith('/') && !imageUrl.startsWith('//'));
        let options = Array.isArray(product.opcoes) ? product.opcoes.map(group => ({
            ...group,
            opcoes: (group.opcoes || []).map(option => ({ ...option }))
        })) : [];
        const priceFields = Array.from(editor.querySelectorAll('[data-field="option-price"]'));
        const choiceGroupEditor = editor.querySelector('[data-product-choice-group]');
        const choiceGroupRemoved = editor.dataset.choiceGroupRemoved === 'true';
        let price = Number(editor.querySelector('[data-field="price"]')?.value || product.preco);
        let invalidOptionPrice = false;
        let invalidChoiceGroup = false;
        let choiceGroupChanged = choiceGroupRemoved;
        if (priceFields.length) {
            priceFields.forEach(input => {
                const value = Number(input.value);
                const group = options[Number(input.dataset.group)];
                const option = group?.opcoes?.[Number(input.dataset.option)];
                if (!Number.isFinite(value) || value <= 0 || value > 50000 || !option) {
                    invalidOptionPrice = true;
                    return;
                }
                option.preco = Math.round(value * 100) / 100;
                if (group.classe === 'pizza-size') {
                    option.rotulo = `${option.valor} — R$ ${option.preco.toFixed(2).replace('.', ',')}`;
                }
            });
            price = Math.min(...priceFields.map(input => Number(input.value)));
        }
        if (choiceGroupEditor) {
            const groupIndex = Number(choiceGroupEditor.dataset.groupIndex);
            const originalGroup = groupIndex >= 0 ? options[groupIndex] : null;
            const groupLabel = choiceGroupEditor.querySelector('[data-field="choice-group-label"]')?.value.trim() || '';
            const rows = Array.from(choiceGroupEditor.querySelectorAll('.admin-product-choice-row'));
            const choiceNames = new Set();
            const choices = rows.map(row => {
                const name = row.querySelector('[data-choice-field="name"]')?.value.trim() || '';
                const extra = Number(row.querySelector('[data-choice-field="extra"]')?.value);
                const normalizedName = normalizarBuscaProduto(name);
                if (!name || name.length > 60 || choiceNames.has(normalizedName) ||
                    !Number.isFinite(extra) || extra < 0 || extra > 50000) {
                    invalidChoiceGroup = true;
                    return null;
                }
                choiceNames.add(normalizedName);
                const roundedExtra = Math.round(extra * 100) / 100;
                const isNoCrust = /^borda\b/i.test(groupLabel) && normalizedName === 'sem borda';
                const extraLabel = roundedExtra > 0
                    ? ` + R$ ${roundedExtra.toFixed(2).replace('.', ',')}`
                    : '';
                const optionIndex = Number(row.dataset.optionIndex);
                const oldOption = optionIndex >= 0 ? originalGroup?.opcoes?.[optionIndex] || {} : {};
                return {
                    ...oldOption,
                    valor: name,
                    rotulo: isNoCrust ? name : `${name}${extraLabel}`,
                    extra: roundedExtra,
                    ...(normalizedName === 'sem borda' ? { selecionada: isNoCrust } : {})
                };
            }).filter(Boolean);

            if (/^borda\b/i.test(groupLabel) &&
                !choices.some(option => normalizarBuscaProduto(option.valor) === 'sem borda')) {
                choices.unshift({ valor: 'Sem borda', rotulo: 'Sem borda', extra: 0, selecionada: true });
            }
            if (choices.length && (!groupLabel || groupLabel.length > 60)) invalidChoiceGroup = true;
            if (!invalidOptionPrice && !invalidChoiceGroup) {
                if (choiceGroupRemoved && groupIndex < 0) {
                    options = options.filter(group => group.classe !== 'pizza-crust');
                }
                if (choices.length) {
                    const group = {
                        ...(originalGroup || {}),
                        rotulo: groupLabel,
                        classe: 'pizza-crust',
                        obrigatorio: true,
                        opcoes: choices
                    };
                    if (groupIndex >= 0 && options[groupIndex]) options[groupIndex] = group;
                    else options.push(group);
                } else if (groupIndex >= 0) {
                    options.splice(groupIndex, 1);
                }
            }
            choiceGroupChanged = true;
        } else if (choiceGroupRemoved) {
            options = options.filter(group => group.classe !== 'pizza-crust');
        }
        if (invalidChoiceGroup) {
            notify('Confira o nome do grupo, os nomes das opções e seus valores extras.', true);
            return;
        }
        if (invalidOptionPrice || !name || name.length > 100 || !category || category.length > 60 ||
            !Number.isFinite(price) || price <= 0 || price > 50000 || !validImage) {
            notify('Confira nome, seção, imagem e preços do produto.', true);
            return;
        }
        button.disabled = true;
        try {
            const additionals = collectAdditionals(editor);
            const updates = {
                [`produtos/${id}/nome`]: name,
                [`produtos/${id}/descricao`]: description,
                [`produtos/${id}/categoria`]: category,
                [`produtos/${id}/preco`]: Math.round(price * 100) / 100,
                [`produtos/${id}/imagemUrl`]: imageUrl || null,
                [`produtos/${id}/adicionais`]: additionals.length ? additionals : {},
                [`produtos/${id}/adicionaisDefinidos`]: true,
                [`produtos/${id}/observacao`]: editor.querySelector('[data-field="observation"]')?.checked === true,
                [`produtos/${id}/observacaoPlaceholder`]: editor.querySelector('[data-field="observation"]')?.checked
                    ? editor.querySelector('[data-field="observation-placeholder"]')?.value.trim() || 'Ex.: sem cebola, adicionar milho'
                    : null,
                [`produtos/${id}/atualizadoEm`]: Date.now()
            };
            if (halfAndHalf) updates[`produtos/${id}/permiteMeioAMeio`] = halfAndHalf.checked;
            if (priceFields.length || choiceGroupChanged) updates[`produtos/${id}/opcoes`] = options.length ? options : null;
            addSectionIfMissing(category, updates);
            await update(ref(db), updates);
            writeAdminLog('produto_atualizado', id, name);
            notify('Produto atualizado e publicado no cardápio.');
        } catch (error) {
            console.error('Erro ao salvar produto:', error);
            notify(error.message || 'Não foi possível salvar o produto.', true);
        } finally {
            button.disabled = false;
        }
    } else if (action === 'toggle-product') {
        try {
            await update(ref(db, `produtos/${id}`), { disponivel: product.disponivel === false, atualizadoEm: Date.now() });
            writeAdminLog(product.disponivel === false ? 'produto_ativado' : 'produto_esgotado', id, product.nome);
            notify('Disponibilidade atualizada.');
        } catch (error) {
            console.error('Erro ao alterar disponibilidade:', error);
            notify('Não foi possível alterar a disponibilidade.', true);
        }
    } else if (action === 'cancel-product-edit') {
        renderProducts();
        notify('Edição cancelada. Alterações não salvas foram descartadas.');
    } else if (action === 'delete-product') {
        if (!await confirmarAcao(
            `Excluir "${product.nome}"? Esta ação não pode ser desfeita.`,
            { titulo: 'Excluir produto?', confirmar: 'Excluir produto' }
        )) return;
        try {
            await remove(ref(db, `produtos/${id}`));
            writeAdminLog('produto_excluido', id, product.nome);
        } catch (error) {
            console.error('Erro ao excluir produto:', error);
            notify('Não foi possível excluir o produto.', true);
            return;
        }
        notify('Produto excluído.');
    }
});

document.getElementById('productsByCategory').addEventListener('click', handleAdditionalEditorClick);
document.getElementById('productsByCategory').addEventListener('click', handleProductChoiceEditorClick);

document.getElementById('sectionsList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { id, action } = button.dataset;
    const section = sections[id];
    if (!section) return;
    const input = button.closest('.admin-section-record')?.querySelector('[data-field="section-name"]');
    try {
        if (action === 'save-section') {
            const nextName = input.value.trim();
            const oldName = String(section.nome || '');
            if (!nextName || nextName.length > 60) throw new Error('Informe um nome válido para a seção.');
            if (asEntries(sections).some(([otherId, other]) => otherId !== id &&
                String(other.nome || '').trim().toLocaleLowerCase('pt-BR') === nextName.toLocaleLowerCase('pt-BR')
            )) throw new Error('Já existe uma seção com esse nome.');
            const updates = { [`secoes/${id}/nome`]: nextName, [`secoes/${id}/atualizadoEm`]: Date.now() };
            asEntries(products).forEach(([productId, product]) => {
                if (product.categoria === oldName) updates[`produtos/${productId}/categoria`] = nextName;
            });
            asEntries(offers).forEach(([offerId, offer]) => {
                if (offer.categoria === oldName) updates[`ofertas/${offerId}/categoria`] = nextName;
            });
            await update(ref(db), updates);
            notify('Seção renomeada.');
        } else if (action === 'toggle-section') {
            await update(ref(db, `secoes/${id}`), { ativo: section.ativo === false, atualizadoEm: Date.now() });
            notify('Visibilidade da seção atualizada.');
        } else if (action === 'delete-section') {
            if (asEntries(products).some(([, product]) => product.categoria === section.nome)) {
                throw new Error('A seção ainda contém produtos. Mova-os ou exclua-os antes.');
            }
            if (!await confirmarAcao(
                `Excluir a seção "${section.nome}"? Esta ação não pode ser desfeita.`,
                { titulo: 'Excluir seção?', confirmar: 'Excluir seção' }
            )) return;
            await remove(ref(db, `secoes/${id}`));
            notify('Seção excluída.');
        } else return;
    } catch (error) {
        console.error('Erro ao alterar seção:', error);
        notify(error.message || 'Não foi possível alterar a seção.', true);
    }
});

/**
 * Executa a rotina da função getAvailableCatalog, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getAvailableCatalog() {
    const firebaseProducts = asEntries(products)
        .filter(([, product]) => product.disponivel !== false)
        .map(([id, product]) => ({
            id: `firebase:${id}`,
            nome: product.nome,
            nomeBase: product.nome,
            descricao: product.descricao || '',
            categoria: product.categoria || 'Produtos cadastrados',
            preco: Number(product.preco),
            imagemUrl: product.imagemUrl || fallbackImage,
            disponivel: true
        }))
        .filter(product => Number.isFinite(product.preco) && product.preco > 0);
    return firebaseProducts;
}

/**
 * Executa a rotina da função refreshCatalogOptions, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function refreshCatalogOptions() {
    const catalog = getAvailableCatalog();
    const comboList = document.getElementById('comboProducts');
    const offerSelect = document.getElementById('offerProduct');
    const selectedCombos = new Set(Array.from(
        comboList.querySelectorAll('input[name="products"]:checked'),
        checkbox => checkbox.value
    ));
    const existingOfferIds = new Set(asEntries(offers).map(([, offer]) => offer.produtoId));
    comboList.replaceChildren();
    offerSelect.replaceChildren();

    catalog.forEach(product => {
        const comboOption = document.createElement('label');
        comboOption.className = 'combo-product-option';
        const checkbox = document.createElement('input');
        checkbox.className = 'form-check-input';
        checkbox.type = 'checkbox';
        checkbox.name = 'products';
        checkbox.value = product.id;
        checkbox.checked = selectedCombos.has(product.id);
        const label = document.createElement('span');
        label.textContent = `${product.categoria} · ${product.nome} — R$ ${product.preco.toFixed(2)}`;
        comboOption.append(checkbox, label);
        comboList.append(comboOption);

        if (existingOfferIds.has(product.id)) return;
        const offerOption = document.createElement('option');
        offerOption.value = product.id;
        offerOption.textContent = `${product.categoria} · ${product.nome} — R$ ${product.preco.toFixed(2)}`;
        offerOption.dataset.price = String(product.preco);
        offerSelect.append(offerOption);
    });
    if (!catalog.length) {
        comboList.textContent = 'Nenhum produto com preço foi encontrado no cardápio.';
        const option = document.createElement('option');
        option.disabled = true;
        option.textContent = 'Nenhum produto com preço foi encontrado no cardápio.';
        offerSelect.append(option);
    } else if (!offerSelect.options.length) {
        const option = document.createElement('option');
        option.disabled = true;
        option.textContent = 'Todos os produtos já têm uma oferta.';
        offerSelect.append(option);
    }
    if (offerSelect.selectedOptions.length && !offerSelect.selectedOptions[0].disabled) {
        offerSelect.dispatchEvent(new Event('change'));
    }
    filterComboProducts(document.getElementById('comboProductSearch').value);
    filterCatalogOptions(offerSelect, document.getElementById('offerProductSearch').value);
}

/**
 * Executa a rotina da função filterComboProducts, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} query Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function filterComboProducts(query) {
    const normalizedQuery = query.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('#comboProducts .combo-product-option').forEach(label => {
        label.hidden = Boolean(normalizedQuery) &&
            !label.textContent.toLocaleLowerCase('pt-BR').includes(normalizedQuery);
    });
}

/**
 * Executa a rotina da função filterCatalogOptions, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} select Dado utilizado pela função.
 * @param {unknown} query Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function filterCatalogOptions(select, query) {
    const normalizedQuery = query.trim().toLocaleLowerCase('pt-BR');
    Array.from(select.options).forEach(option => {
        option.hidden = Boolean(normalizedQuery) &&
            !option.textContent.toLocaleLowerCase('pt-BR').includes(normalizedQuery);
    });
}

document.getElementById('comboProductSearch').addEventListener('input', event => {
    filterComboProducts(event.currentTarget.value);
});

document.getElementById('offerProductSearch').addEventListener('input', event => {
    filterCatalogOptions(document.getElementById('offerProduct'), event.currentTarget.value);
});

document.getElementById('offerProduct').addEventListener('change', event => {
    const selected = event.currentTarget.selectedOptions[0];
    const regularPrice = Number(selected?.dataset.price);
    document.getElementById('offerRegularPrice').value = Number.isFinite(regularPrice)
        ? `R$ ${regularPrice.toFixed(2)}`
        : '';
    document.getElementById('offerPrice').value = Number.isFinite(regularPrice)
        ? (regularPrice * 0.9).toFixed(2)
        : '';
});

document.getElementById('offerForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const product = getAvailableCatalog().find(item => item.id === form.elements.product.value);
        const price = Number(form.elements.price.value);
        if (!product || !Number.isFinite(price) || price <= 0 || price >= product.preco) {
            throw new Error('O preço da oferta deve ser maior que zero e menor que o preço atual do produto.');
        }
        const offerRef = push(ref(db, 'ofertas'));
        await update(ref(db), {
            [`ofertas/${offerRef.key}`]: {
                produtoId: product.id,
                nome: product.nome,
                descricao: product.descricao,
                categoria: product.categoria,
                precoOriginal: product.preco,
                preco: Math.round(price * 100) / 100,
                imagemUrl: product.imagemUrl,
                disponivel: true,
                atualizadoEm: Date.now()
            }
        });
        form.reset();
        document.getElementById('offerRegularPrice').value = '';
        document.getElementById('offerPrice').value = '';
        notify('Oferta publicada e destacada no início do cardápio.');
    } catch (error) {
        console.error('Erro ao publicar oferta:', error);
        notify(error.message || 'Não foi possível publicar a oferta.', true);
    } finally {
        button.disabled = false;
    }
});

/**
 * Executa a rotina da função renderOffers, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderOffers() {
    const container = document.getElementById('offersList');
    container.replaceChildren();
    const records = asEntries(offers);
    if (!records.length) {
        container.textContent = 'Nenhuma oferta cadastrada.';
        return;
    }
    records.forEach(([id, offer]) => {
        const row = document.createElement('article');
        row.className = 'admin-record d-flex flex-wrap justify-content-between align-items-center gap-3';
        const info = document.createElement('div');
        const title = document.createElement('h3');
        title.textContent = offer.nome || 'Produto';
        const price = document.createElement('p');
        price.textContent = `De R$ ${Number(offer.precoOriginal).toFixed(2)} por R$ ${Number(offer.preco).toFixed(2)}`;
        info.append(title, price);
        const actions = document.createElement('div');
        actions.className = 'd-flex flex-wrap gap-2 align-items-center';
        const editPrice = document.createElement('input');
        editPrice.className = 'form-control admin-price';
        editPrice.type = 'number';
        editPrice.min = '0.01';
        editPrice.max = String(Math.max(0.01, Number(offer.precoOriginal) - 0.01));
        editPrice.step = '0.01';
        editPrice.value = String(offer.preco);
        editPrice.setAttribute('aria-label', `Preço da oferta de ${offer.nome}`);
        editPrice.dataset.offerPriceId = id;
        editPrice.addEventListener('change', async () => {
            const nextPrice = Number(editPrice.value);
            if (!Number.isFinite(nextPrice) || nextPrice <= 0 || nextPrice >= Number(offer.precoOriginal)) {
                notify('O preço da oferta deve ser menor que o preço original.', true);
                editPrice.value = String(offer.preco);
                return;
            }
            try {
                await update(ref(db, `ofertas/${id}`), { preco: Math.round(nextPrice * 100) / 100, atualizadoEm: Date.now() });
                notify('Preço da oferta atualizado.');
            } catch (error) {
                console.error('Erro ao atualizar oferta:', error);
                notify('Não foi possível atualizar o preço da oferta.', true);
            }
        });
        const toggle = makeButton(offer.disponivel === false ? 'Ativar' : 'Desativar', 'btn btn-outline-secondary btn-sm', 'toggle-offer', id);
        const deleteButton = makeButton('Remover oferta', 'btn btn-outline-danger btn-sm', 'delete-offer', id);
        actions.append(editPrice, toggle, deleteButton);
        row.append(info, actions);
        container.append(row);
    });
}

document.getElementById('offersList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const offer = offers[button.dataset.id];
    if (!offer) return;
    try {
        if (button.dataset.action === 'toggle-offer') {
            await update(ref(db, `ofertas/${button.dataset.id}`), {
                disponivel: offer.disponivel === false,
                atualizadoEm: Date.now()
            });
        } else if (button.dataset.action === 'delete-offer') {
            if (!await confirmarAcao(
                `Remover a oferta de "${offer.nome}"?`,
                { titulo: 'Remover oferta?', confirmar: 'Remover oferta' }
            )) return;
            await remove(ref(db, `ofertas/${button.dataset.id}`));
        } else return;
        notify('Oferta atualizada.');
    } catch (error) {
        console.error('Erro ao alterar oferta:', error);
        notify('Não foi possível atualizar a oferta.', true);
    }
});

document.getElementById('comboForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const name = form.elements.name.value.trim();
        const price = Number(form.elements.price.value);
        const productIds = Array.from(
            form.querySelectorAll('#comboProducts input[name="products"]:checked'),
            checkbox => checkbox.value
        );
        const catalog = getAvailableCatalog();
        if (!name || !productIds.length || !Number.isFinite(price) || price <= 0 || price > 50000) {
            throw new Error('Informe nome, preço válido e pelo menos um produto para o combo.');
        }
        const imageInput = form.elements.image.value.trim();
        const isAbsoluteHttpUrl = /^https?:\/\/\S+$/i.test(imageInput);
        const isHostingPath = imageInput.startsWith('/') && !imageInput.startsWith('//');
        if (imageInput && !isAbsoluteHttpUrl && !isHostingPath) {
            throw new Error('Informe uma URL http(s) ou um caminho do Hosting começando com /.');
        }
        const components = productIds.map(id => {
            const product = catalog.find(item => item.id === id);
            if (!product) throw new Error('Um produto selecionado não está mais disponível no cardápio.');
            return {
                produtoId: id,
                nome: product.nome,
                precoOriginal: product.preco,
                quantidade: 1
            };
        });
        const comboRef = push(ref(db, 'combos'));
        await update(ref(db), {
            [`combos/${comboRef.key}`]: {
                nome: name,
                descricao: form.elements.description.value.trim(),
                preco: Math.round(price * 100) / 100,
                imagemUrl: imageInput || fallbackComboImage,
                componentes: components,
                disponivel: true,
                atualizadoEm: Date.now()
            }
        });
        form.reset();
        notify('Combo criado e publicado no cardápio.');
    } catch (error) {
        console.error('Erro ao criar combo:', error);
        notify(error.message || 'Não foi possível criar o combo.', true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById('comboProducts').addEventListener('change', event => {
    const selected = Array.from(event.currentTarget.querySelectorAll('input[name="products"]:checked'));
    if (!selected.length) return;
    const catalog = getAvailableCatalog();
    const suggestedPrice = selected.reduce((total, checkbox) => {
        const catalogItem = catalog.find(item => item.id === checkbox.value);
        return total + (catalogItem?.preco || 0);
    }, 0);
    if (suggestedPrice > 0) document.getElementById('comboPrice').value = suggestedPrice.toFixed(2);
});

/**
 * Executa a rotina da função renderCombos, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderCombos() {
    const container = document.getElementById('combosList');
    container.replaceChildren();
    const records = asEntries(combos);
    if (!records.length) {
        container.textContent = 'Nenhum combo cadastrado ainda.';
        return;
    }
    records.forEach(([id, combo]) => {
        const row = document.createElement('article');
        row.className = 'admin-record d-flex flex-wrap justify-content-between align-items-center gap-3';
        const info = document.createElement('div');
        const name = document.createElement('h3');
        name.textContent = combo.nome || 'Combo sem nome';
        const composition = document.createElement('p');
        composition.textContent = (combo.componentes || []).map(item => item.nome).join(' + ');
        const imageField = createEditorField('Imagem do combo (URL)', combo.imagemUrl || fallbackComboImage, 'text', 'combo-image');
        imageField.input.maxLength = 1000;
        const imageUpload = document.createElement('input');
        imageUpload.className = 'form-control form-control-sm mt-2';
        imageUpload.type = 'file';
        imageUpload.accept = 'image/jpeg,image/png,image/webp';
        imageUpload.setAttribute('aria-label', `Enviar imagem para ${combo.nome || 'combo'}`);
        const imageUploadStatus = document.createElement('small');
        imageUploadStatus.className = 'image-upload-status';
        const imageHelp = document.createElement('small');
        imageHelp.className = 'form-text';
        imageHelp.textContent = 'JPG, PNG ou WebP, até 5 MB. Ajustada dentro de 500 x 273 px, sem corte nem deformação.';
        imageField.wrapper.append(imageUpload, imageHelp, imageUploadStatus);
        connectCloudinaryUploader(imageUpload, imageField.input, imageUploadStatus, null, { contain: true });
        const price = document.createElement('input');
        price.className = 'form-control admin-price mt-2';
        price.type = 'number';
        price.min = '0.01';
        price.max = '50000';
        price.step = '0.01';
        price.value = String(Number(combo.preco) || '');
        price.setAttribute('aria-label', `Preço do combo ${combo.nome}`);
        price.addEventListener('change', async () => {
            const nextPrice = Number(price.value);
            if (!Number.isFinite(nextPrice) || nextPrice <= 0 || nextPrice > 50000) {
                notify('Informe um preço válido para o combo.', true);
                price.value = String(Number(combo.preco) || '');
                return;
            }
            try {
                await update(ref(db, `combos/${id}`), {
                    preco: Math.round(nextPrice * 100) / 100,
                    atualizadoEm: Date.now()
                });
                notify('Preço do combo atualizado.');
            } catch (error) {
                console.error('Erro ao atualizar preço do combo:', error);
                notify('Não foi possível atualizar o preço do combo.', true);
            }
        });
        info.append(name, composition, imageField.wrapper, price);
        const actions = document.createElement('div');
        actions.className = 'd-flex gap-2';
        actions.append(makeButton('Salvar imagem', 'btn btn-outline-danger btn-sm', 'save-combo-image', id));
        const toggle = makeButton(combo.disponivel === false ? 'Ativar' : 'Desativar', 'btn btn-outline-secondary btn-sm', 'toggle-combo', id);
        const deleteButton = makeButton('Excluir', 'btn btn-outline-danger btn-sm', 'delete-combo', id);
        actions.append(toggle, deleteButton);
        row.append(info, actions);
        container.append(row);
    });
}

document.getElementById('combosList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const combo = combos[button.dataset.id];
    if (!combo) return;
    try {
        if (button.dataset.action === 'save-combo-image') {
            const imageUrl = button.closest('.admin-record')?.querySelector('[data-field="combo-image"]')?.value.trim();
            const validImage = /^https?:\/\/\S+$/i.test(imageUrl) || (imageUrl.startsWith('/') && !imageUrl.startsWith('//'));
            if (!validImage) throw new Error('Informe uma URL http(s) ou um caminho do Hosting começando com /.');
            await update(ref(db, `combos/${button.dataset.id}`), { imagemUrl: imageUrl, atualizadoEm: Date.now() });
            notify('Imagem do combo atualizada.');
            return;
        } else if (button.dataset.action === 'toggle-combo') {
            await update(ref(db, `combos/${button.dataset.id}`), { disponivel: combo.disponivel === false, atualizadoEm: Date.now() });
        } else if (button.dataset.action === 'delete-combo') {
            if (!await confirmarAcao(
                `Excluir "${combo.nome}"? Esta ação não pode ser desfeita.`,
                { titulo: 'Excluir combo?', confirmar: 'Excluir combo' }
            )) return;
            await remove(ref(db, `combos/${button.dataset.id}`));
        } else return;
        notify('Combo atualizado.');
    } catch (error) {
        console.error('Erro ao alterar combo:', error);
        notify(error.message || 'Não foi possível atualizar o combo.', true);
    }
});

document.getElementById('couponForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const code = form.elements.code.value.trim().toUpperCase().replace(/\s+/g, '');
        const type = form.elements.type.value;
        const value = Number(form.elements.value.value);
        const minimum = Number(form.elements.minimum.value) || 0;
        const expiry = form.elements.expiry.value;
        if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !Number.isFinite(value) || value <= 0 ||
            (type === 'percentual' && value > 100) || (type === 'fixo' && value > 50000) ||
            !Number.isFinite(minimum) || minimum < 0) {
            throw new Error('Confira o código e os valores informados.');
        }
        await update(ref(db), {
            [`cupons/${code}`]: {
                codigo: code,
                tipo: type,
                valor: Math.round(value * 100) / 100,
                pedidoMinimo: Math.round(minimum * 100) / 100,
                validade: expiry,
                ativo: true,
                atualizadoEm: Date.now()
            }
        });
        form.reset();
        form.elements.minimum.value = '0';
        notify('Cupom liberado para uso no checkout.');
    } catch (error) {
        console.error('Erro ao liberar cupom:', error);
        notify(error.message || 'Não foi possível liberar o cupom.', true);
    } finally {
        button.disabled = false;
    }
});

/**
 * Executa a rotina da função renderCoupons, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function renderCoupons() {
    const container = document.getElementById('couponsList');
    container.replaceChildren();
    const records = asEntries(coupons);
    if (!records.length) {
        container.textContent = 'Nenhum cupom cadastrado ainda.';
        return;
    }
    records.forEach(([code, coupon]) => {
        const row = document.createElement('article');
        row.className = 'admin-record d-flex flex-wrap justify-content-between align-items-center gap-3';
        const details = document.createElement('div');
        const title = document.createElement('h3');
        title.textContent = code;
        const discount = document.createElement('p');
        discount.textContent = coupon.tipo === 'percentual' ? `${coupon.valor}% de desconto` : `R$ ${Number(coupon.valor).toFixed(2)} de desconto`;
        const rules = document.createElement('p');
        rules.textContent = `Pedido mínimo: R$ ${Number(coupon.pedidoMinimo || 0).toFixed(2)}${coupon.validade ? ` · Validade: ${coupon.validade}` : ''}`;
        details.append(title, discount, rules);
        const actions = document.createElement('div');
        actions.className = 'd-flex gap-2 align-items-center';
        const status = document.createElement('span');
        const active = coupon.ativo !== false;
        status.className = `status-pill ${active ? 'available' : 'unavailable'}`;
        status.textContent = active ? 'Ativo' : 'Inativo';
        const toggle = makeButton(active ? 'Desativar' : 'Ativar', 'btn btn-outline-secondary btn-sm', 'toggle-coupon', code);
        const deleteButton = makeButton('Excluir', 'btn btn-outline-danger btn-sm', 'delete-coupon', code);
        actions.append(status, toggle, deleteButton);
        row.append(details, actions);
        container.append(row);
    });
}

document.getElementById('couponsList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const coupon = coupons[button.dataset.id];
    if (!coupon) return;
    try {
        if (button.dataset.action === 'toggle-coupon') {
            await update(ref(db, `cupons/${button.dataset.id}`), { ativo: coupon.ativo === false, atualizadoEm: Date.now() });
        } else if (button.dataset.action === 'delete-coupon') {
            if (!await confirmarAcao(
                `Excluir o cupom ${button.dataset.id}? Esta ação não pode ser desfeita.`,
                { titulo: 'Excluir cupom?', confirmar: 'Excluir cupom' }
            )) return;
            await remove(ref(db, `cupons/${button.dataset.id}`));
        } else return;
        notify('Cupom atualizado.');
    } catch (error) {
        console.error('Erro ao alterar cupom:', error);
        notify('Não foi possível atualizar o cupom.', true);
    }
});
// Edição do Evento de salvar
document.getElementById('storeHoursForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;

    try {
        const diasAbertos = Array.from(
            form.querySelectorAll('#storeDaysCheckboxes input[type="checkbox"]:checked'),
            cb => Number(cb.value)
        );
        const abertura = form.elements.openTime.value;
        const fechamento = form.elements.closeTime.value;
        const textoExibicao = form.elements.displayText.value.trim();

        if (!abertura || !fechamento || !textoExibicao) {
            throw new Error('Preencha os horários de abertura, fechamento e o texto de exibição.');
        }
        if (!diasAbertos.length) {
            throw new Error('Selecione pelo menos um dia de funcionamento.');
        }
        if (fechamento <= abertura) {
            throw new Error('O horário de fechamento deve ser posterior ao horário de abertura.');
        }

        await update(ref(db, 'configuracoes/funcionamento'), {
            diasAbertos,
            abertura,
            fechamento,
            textoExibicao,
            atualizadoEm: Date.now()
        });

        notify('Horário de funcionamento atualizado com sucesso.');
    } catch (error) {
        console.error('Erro ao salvar horário:', error);
        notify(error.message || 'Não foi possível salvar o horário.', true);
    } finally {
        button.disabled = false;
    }
});

onValue(ref(db, 'configuracoes/perfil'), snapshot => {
    const data = snapshot.val() || {};
    const nameInput = document.getElementById('storeNameInput');
    const descriptionInput = document.getElementById('storeDescriptionInput');
    const logoInput = document.getElementById('storeLogoUrl');
    const bannerInput = document.getElementById('storeBannerUrl');
    const logoPreview = document.getElementById('storeLogoPreview');
    const bannerPreview = document.getElementById('storeBannerPreview');
    if (nameInput) {
        nameInput.value = data.storeName || '';
    }
    if (descriptionInput) {
        descriptionInput.value = data.storeDescription || '';
    }
    if (logoInput) {
        logoInput.value = data.logoUrl || '';
    }
    if (bannerInput) {
        bannerInput.value = data.bannerUrl || '';
    }
    if (logoPreview) {
        if (data.logoUrl) {
            logoPreview.src = data.logoUrl;
            logoPreview.hidden = false;
        } else {
            logoPreview.hidden = true;
        }
    }
    if (bannerPreview) {
        if (data.bannerUrl) {
            bannerPreview.src = data.bannerUrl;
            bannerPreview.hidden = false;
        } else {
            bannerPreview.hidden = true;
        }
    }
}, error => {
    console.error('Erro ao carregar perfil da loja:', error);
});

document.getElementById('removeStoreLogoButton')?.addEventListener('click', () => {
    const logoInput = document.getElementById('storeLogoUrl');
    const logoPreview = document.getElementById('storeLogoPreview');
    const logoStatus = document.getElementById('storeLogoUploadStatus');
    if (logoInput) logoInput.value = '';
    if (logoPreview) {
        logoPreview.src = '';
        logoPreview.hidden = true;
    }
    if (logoStatus) {
        logoStatus.textContent = 'Logo removida. Clique em "Salvar perfil" para aplicar.';
        logoStatus.classList.remove('is-error');
    }
});

document.getElementById('removeStoreBannerButton')?.addEventListener('click', () => {
    const bannerInput = document.getElementById('storeBannerUrl');
    const bannerPreview = document.getElementById('storeBannerPreview');
    const bannerStatus = document.getElementById('storeBannerUploadStatus');
    if (bannerInput) bannerInput.value = '';
    if (bannerPreview) {
        bannerPreview.src = '';
        bannerPreview.hidden = true;
    }
    if (bannerStatus) {
        bannerStatus.textContent = 'Banner removido. Clique em "Salvar perfil" para aplicar.';
        bannerStatus.classList.remove('is-error');
    }
});

document.getElementById('storeProfileForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    const storeName = document.getElementById('storeNameInput')?.value.trim() || '';
    const storeDescription = document.getElementById('storeDescriptionInput')?.value.trim() || '';
    const logoUrl = document.getElementById('storeLogoUrl')?.value.trim() || '';
    const bannerUrl = document.getElementById('storeBannerUrl')?.value.trim() || '';
    try {
        await update(ref(db, 'configuracoes/perfil'), {
            storeName,
            storeDescription,
            logoUrl,
            bannerUrl,
            atualizadoEm: Date.now()
        });
        notify('Perfil da loja atualizado com sucesso.');
    } catch (error) {
        console.error('Erro ao salvar perfil da loja:', error);
        notify(error.message || 'Não foi possível salvar o perfil da loja.', true);
    } finally {
        button.disabled = false;
    }
});