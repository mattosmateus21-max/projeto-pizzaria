import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, onValue, push, ref, remove, update } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';

const auth = getAuth(app);
const loading = document.getElementById('adminLoading');
const panel = document.getElementById('adminPanel');
const feedback = document.getElementById('adminFeedback');
const adminConfirmDialog = document.getElementById('adminConfirmDialog');
const adminConfirmTitle = document.getElementById('adminConfirmTitle');
const adminConfirmMessage = document.getElementById('adminConfirmMessage');
const adminConfirmCancel = document.getElementById('adminConfirmCancel');
const adminConfirmAccept = document.getElementById('adminConfirmAccept');
const fallbackImage = '/imagens/combo.webp';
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
let menuCatalog = [];
let legacyProducts = [];
let catalogMigrated = false;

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

async function optimizeImage(file) {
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
        canvas.width = optimizedImageWidth;
        canvas.height = optimizedImageHeight;
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Não foi possível processar a imagem neste navegador.');
        }

        const targetRatio = optimizedImageWidth / optimizedImageHeight;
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
        context.drawImage(
            image,
            sourceX,
            sourceY,
            sourceWidth,
            sourceHeight,
            0,
            0,
            optimizedImageWidth,
            optimizedImageHeight
        );

        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
        if (!blob || blob.type !== 'image/webp') {
            throw new Error('Não foi possível converter a imagem para WebP neste navegador.');
        }
        const fileName = file.name.replace(/\.[^.]+$/, '') || 'imagem';
        return new File([blob], `${fileName}.webp`, { type: 'image/webp' });
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

function connectCloudinaryUploader(fileInput, urlInput, status, preview) {
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        fileInput.disabled = true;
        status.textContent = 'Otimizando imagem...';
        status.classList.remove('is-error');
        try {
            const optimizedFile = await optimizeImage(file);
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

function notify(message, isError = false) {
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
    feedback.hidden = false;
}

connectCloudinaryUploader(
    document.getElementById('productImageFile'),
    document.getElementById('productImage'),
    document.getElementById('productImageUploadStatus')
);
connectCloudinaryUploader(
    document.getElementById('comboImageFile'),
    document.getElementById('comboImage'),
    document.getElementById('comboImageUploadStatus')
);

function makeButton(label, className, action, id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
}

function asEntries(value) {
    return Object.entries(value || {}).filter(([, record]) => record && typeof record === 'object');
}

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
        loading.hidden = true;
        panel.hidden = false;
        startListeners();
    } catch (error) {
        console.error('Erro ao verificar autorização administrativa:', error);
        loading.textContent = 'Não foi possível confirmar seu acesso. Recarregue a página.';
    }
});

function startListeners() {
    onValue(ref(db, 'produtos'), snapshot => {
        products = snapshot.val() || {};
        renderProducts();
        refreshCatalogOptions();
        renderSections();
        refreshCategoryOptions();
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
    onValue(ref(db, 'catalogoMigrado'), snapshot => {
        catalogMigrated = snapshot.val() === true;
        const status = document.getElementById('catalogImportStatus');
        const button = document.getElementById('importCatalogButton');
        const startEmptyButton = document.getElementById('startEmptyCatalogButton');
        status.textContent = catalogMigrated
            ? 'Catálogo gerenciado ativo. Edite os produtos abaixo; as alterações são publicadas automaticamente.'
            : 'Os produtos de demonstração ainda estão ativos. Importe-os ou inicie um catálogo vazio para uma nova pizzaria.';
        button.disabled = catalogMigrated;
        button.textContent = catalogMigrated ? 'Catálogo gerenciado ativo' : 'Importar catálogo atual';
        startEmptyButton.disabled = catalogMigrated;
        startEmptyButton.textContent = catalogMigrated ? 'Catálogo já iniciado' : 'Iniciar catálogo vazio';
        loadMenuCatalog().catch(error => {
            console.error('Erro ao carregar catálogo para ofertas e combos:', error);
            notify('Não foi possível ler o cardápio atual para montar ofertas e combos.', true);
        });
    }, error => {
        console.error('Erro ao verificar importação do catálogo:', error);
        notify('Não foi possível verificar o status do catálogo.', true);
    });
    onValue(ref(db, 'ofertas'), snapshot => {
        offers = snapshot.val() || {};
        renderOffers();
        refreshCatalogOptions();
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
        form.element.closeTime.value = data.fechamento || '23:00';
        form.element.displayText.value = data.textoExibicao || '';
    }, error => {
        console.error('Erro ao carregar horário:', error);
        notify('Não foi possível carregar o horário de funcionamento.', true);
    });
}

document.getElementById('productForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        const name = form.elements.name.value.trim();
        const description = form.elements.description.value.trim();
        const category = canonicalSectionName(form.elements.category.value);
        const price = Number(form.elements.price.value);
        const imageInput = form.elements.image.value.trim();
        const additionals = collectAdditionals(document.getElementById('newProductAdditionalEditor'));
        if (!name || !category || category.length > 60 || !Number.isFinite(price) || price <= 0 || price > 50000) {
            throw new Error('Informe nome, seção e um preço válido.');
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
        const productRef = push(ref(db, 'produtos'));
        const updates = {
            [`produtos/${productRef.key}`]: {
                nome: name,
                descricao: description,
                categoria: category,
                preco: Math.round(price * 100) / 100,
                imagemUrl: imageUrl,
                adicionais: additionals.length ? additionals : {},
                adicionaisDefinidos: true,
                disponivel: true,
                atualizadoEm: Date.now()
            }
        };
        addSectionIfMissing(category, updates);
        await update(ref(db), updates);
        form.reset();
        document.querySelector('#newProductAdditionalEditor .admin-additional-list').replaceChildren();
        notify('Produto cadastrado e publicado no cardápio.');
    } catch (error) {
        console.error('Erro ao cadastrar produto:', error);
        notify(error.message || 'Não foi possível cadastrar o produto.', true);
    } finally {
        submit.disabled = false;
    }
});

document.getElementById('importCatalogButton').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        if (catalogMigrated) throw new Error('O catálogo já foi importado.');
        if (!legacyProducts.length) {
            await loadMenuCatalog();
        }
        if (!legacyProducts.length) throw new Error('Nenhum produto fixo foi encontrado para importar.');
        if (!await confirmarAcao(
            `Importar ${legacyProducts.length} produtos do cardápio atual e passar a usar o catálogo gerenciado?`,
            { titulo: 'Importar catálogo?', confirmar: 'Importar catálogo', tom: 'warning' }
        )) {
            return;
        }

        const updates = { catalogoMigrado: true };
        const existingSections = asEntries(sections);
        const existingNames = new Set(existingSections.map(([, section]) => String(section.nome || '').trim().toLocaleLowerCase('pt-BR')));
        const canonicalNames = new Map(existingSections.map(([, section]) => [
            String(section.nome || '').trim().toLocaleLowerCase('pt-BR'),
            String(section.nome || '').trim()
        ]));
        const importedProducts = legacyProducts.map(product => ({
            ...product,
            categoria: canonicalNames.get(product.categoria.toLocaleLowerCase('pt-BR')) || product.categoria
        }));
        const sectionNames = [...new Set(importedProducts.map(product => product.categoria))];
        existingSections.forEach(([id, section]) => {
            if (section.ativo === false && sectionNames.some(name =>
                name.toLocaleLowerCase('pt-BR') === String(section.nome || '').trim().toLocaleLowerCase('pt-BR')
            )) updates[`secoes/${id}/ativo`] = true;
        });
        let nextOrder = existingSections.length;
        sectionNames.forEach(name => {
            if (existingNames.has(name.toLocaleLowerCase('pt-BR'))) return;
            const sectionRef = push(ref(db, 'secoes'));
            updates[`secoes/${sectionRef.key}`] = { nome: name, ordem: nextOrder++, ativo: true };
        });
        importedProducts.forEach(product => {
            const productRef = push(ref(db, 'produtos'));
            updates[`produtos/${productRef.key}`] = { ...product, atualizadoEm: Date.now() };
        });
        await update(ref(db), updates);
        notify(`Catálogo importado: ${legacyProducts.length} produtos publicados.`);
    } catch (error) {
        console.error('Erro ao importar catálogo:', error);
        notify(error.message || 'Não foi possível importar o catálogo.', true);
    } finally {
        button.disabled = catalogMigrated;
    }
});

document.getElementById('startEmptyCatalogButton').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        if (catalogMigrated) return;
        if (!await confirmarAcao(
            'Iniciar um catálogo vazio? Os produtos de demonstração deixarão de aparecer no cardápio público, mas não serão apagados do código. Você poderá cadastrar seções e produtos pelo painel.',
            { titulo: 'Iniciar catálogo vazio?', confirmar: 'Iniciar catálogo', tom: 'warning' }
        )) return;

        await update(ref(db), { catalogoMigrado: true });
        catalogMigrated = true;
        document.getElementById('catalogImportStatus').textContent =
            'Catálogo vazio iniciado. Cadastre seções e produtos abaixo para publicá-los no cardápio.';
        document.getElementById('importCatalogButton').disabled = true;
        document.getElementById('importCatalogButton').textContent = 'Catálogo gerenciado ativo';
        button.textContent = 'Catálogo já iniciado';
        notify('Catálogo vazio iniciado. Cadastre seções e produtos para publicar o novo cardápio.');
    } catch (error) {
        console.error('Erro ao iniciar catálogo vazio:', error);
        notify('Não foi possível iniciar o catálogo vazio. Tente novamente.', true);
    } finally {
        button.disabled = catalogMigrated;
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
            const image = document.createElement('img');
            image.src = product.imagemUrl || fallbackImage;
            image.alt = '';
            image.onerror = () => { image.src = fallbackImage; };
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
            const imageInput = createEditorField('Imagem (caminho ou URL)', product.imagemUrl || fallbackImage, 'text', 'image');
            imageInput.input.maxLength = 1000;
            const uploadInput = document.createElement('input');
            uploadInput.className = 'form-control form-control-sm';
            uploadInput.type = 'file';
            uploadInput.accept = 'image/jpeg,image/png,image/webp';
            uploadInput.setAttribute('aria-label', `Enviar nova imagem para ${product.nome || 'produto'}`);
            const uploadStatus = document.createElement('small');
            uploadStatus.className = 'image-upload-status';
            imageInput.wrapper.append(uploadInput, uploadStatus);
            connectCloudinaryUploader(uploadInput, imageInput.input, uploadStatus, image);
            const editorFields = [name.wrapper, description.wrapper, categoryInput.wrapper, imageInput.wrapper];
            const additionalEditor = createAdditionalEditor(
                product.adicionaisDefinidos === true || Array.isArray(product.adicionais) || product.adicionais
                    ? product.adicionais
                    : defaultAdditionals
            );
            additionalEditor.dataset.productId = id;
            editorFields.push(additionalEditor);
            const options = Array.isArray(product.opcoes) ? product.opcoes : [];
            const optionPriceInputs = [];
            options.forEach((group, groupIndex) => {
                (group.opcoes || []).forEach((option, optionIndex) => {
                    if (!Number.isFinite(Number(option.preco))) return;
                    const field = createEditorField(`${group.rotulo}: ${option.valor}`, Number(option.preco).toFixed(2), 'number', 'option-price');
                    field.input.min = '0.01';
                    field.input.max = '50000';
                    field.input.step = '0.01';
                    field.input.dataset.group = String(groupIndex);
                    field.input.dataset.option = String(optionIndex);
                    optionPriceInputs.push(field.input);
                    editorFields.push(field.wrapper);
                });
            });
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
            const deleteButton = makeButton('Excluir', 'btn btn-outline-danger btn-sm', 'delete-product', id);
            actions.append(availability, save, toggle, deleteButton);
            row.append(image, form, actions);
            group.append(row);
        });
        container.append(group);
    });
}

function normalizarBuscaProduto(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('pt-BR');
}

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

function createAdditionalEditor(additionals = []) {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'admin-additional-editor';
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

function collectAdditionals(editor) {
    const additionals = [];
    const names = new Set();
    editor.querySelectorAll('.admin-additional-row').forEach(row => {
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

function canonicalSectionName(name) {
    const trimmed = name.trim();
    const existing = asEntries(sections).find(([, section]) =>
        String(section.nome || '').trim().toLocaleLowerCase('pt-BR') === trimmed.toLocaleLowerCase('pt-BR')
    );
    return existing ? String(existing[1].nome).trim() : trimmed;
}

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
        const validImage = /^https?:\/\/\S+$/i.test(imageUrl) || (imageUrl.startsWith('/') && !imageUrl.startsWith('//'));
        const options = Array.isArray(product.opcoes) ? product.opcoes.map(group => ({
            ...group,
            opcoes: (group.opcoes || []).map(option => ({ ...option }))
        })) : [];
        const priceFields = Array.from(editor.querySelectorAll('[data-field="option-price"]'));
        let price = Number(editor.querySelector('[data-field="price"]')?.value || product.preco);
        let invalidOptionPrice = false;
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
            });
            price = Math.min(...priceFields.map(input => Number(input.value)));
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
                [`produtos/${id}/imagemUrl`]: imageUrl,
                [`produtos/${id}/adicionais`]: additionals.length ? additionals : {},
                [`produtos/${id}/adicionaisDefinidos`]: true,
                [`produtos/${id}/atualizadoEm`]: Date.now()
            };
            if (priceFields.length) updates[`produtos/${id}/opcoes`] = options;
            addSectionIfMissing(category, updates);
            await update(ref(db), updates);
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
            notify('Disponibilidade atualizada.');
        } catch (error) {
            console.error('Erro ao alterar disponibilidade:', error);
            notify('Não foi possível alterar a disponibilidade.', true);
        }
    } else if (action === 'delete-product') {
        if (!await confirmarAcao(
            `Excluir "${product.nome}"? Esta ação não pode ser desfeita.`,
            { titulo: 'Excluir produto?', confirmar: 'Excluir produto' }
        )) return;
        try {
            await remove(ref(db, `produtos/${id}`));
        } catch (error) {
            console.error('Erro ao excluir produto:', error);
            notify('Não foi possível excluir o produto.', true);
            return;
        }
        notify('Produto excluído.');
    }
});

document.getElementById('productsByCategory').addEventListener('click', handleAdditionalEditorClick);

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

async function loadMenuCatalog() {
    if (catalogMigrated) {
        menuCatalog = [];
        refreshCatalogOptions();
        return;
    }
    const response = await fetch('/index.html', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Falha ao carregar o cardápio: HTTP ${response.status}`);
    const documentMenu = new DOMParser().parseFromString(await response.text(), 'text/html');
    const catalog = [];
    const productsToImport = [];

    documentMenu.querySelectorAll('.menu-category').forEach((category, categoryIndex) => {
        const categoryName = category.querySelector('.menu-category-title')?.textContent.trim() || 'Cardápio';
        category.querySelectorAll('.carousel-item').forEach((card, productIndex) => {
            const name = card.querySelector('h3:not(.menu-category-title)')?.textContent.trim();
            if (!name) return;
            const description = card.querySelector('p:not(.price)')?.textContent.trim() || '';
            const imagePath = card.querySelector('img')?.getAttribute('src') || fallbackImage;
            const image = /^https?:\/\//i.test(imagePath) || imagePath.startsWith('/')
                ? imagePath
                : `/${imagePath}`;
            const optionGroups = Array.from(card.querySelectorAll('.product-options select')).map(select => {
                const selectorClass = ['pizza-crust', 'pizza-size'].find(className => select.classList.contains(className)) ||
                    (select.classList.contains('esfirra-size') ? 'esfirra-size' :
                        select.classList.contains('esfirra-doce-size') ? 'esfirra-doce-size' :
                            select.classList.contains('batata-frita-size') ? 'batata-frita-size' :
                                select.classList.contains('hamburguer-size') ? 'hamburguer-size' : 'product-size');
                const label = select.closest('.mb-2')?.querySelector('label')?.textContent.trim() ||
                    select.getAttribute('aria-label') || 'Opção';
                return {
                    rotulo: label.replace(/:$/, ''),
                    classe: selectorClass,
                    obrigatorio: Boolean(select.querySelector('option:disabled[value=""]')),
                    opcoes: Array.from(select.options).map(option => {
                        const price = Number(option.dataset.price);
                        const extra = Number(option.dataset.extra);
                        return {
                            valor: option.value,
                            rotulo: option.textContent.trim(),
                            desabilitada: option.disabled,
                            selecionada: option.selected,
                            ...(option.hasAttribute('data-price') && Number.isFinite(price) ? { preco: price } : {}),
                            ...(option.hasAttribute('data-extra') && Number.isFinite(extra) ? { extra } : {})
                        };
                    })
                };
            });
            const variants = optionGroups.flatMap(group =>
                group.opcoes.filter(option => Number.isFinite(option.preco) && option.preco > 0).map(option => ({
                    name: `${name} (${option.valor})`,
                    price: option.preco
                }))
            );
            const buttonPrice = Number(card.querySelector('.select-order, .add-to-cart')?.dataset.price);
            if (!variants.length) {
                if (Number.isFinite(buttonPrice) && buttonPrice > 0) variants.push({ name, price: buttonPrice });
            }
            if (!variants.length) return;
            const lowestPrice = Math.min(...variants.map(variant => variant.price));
            const noteInput = card.querySelector('.pizza-note, .product-note');
            const product = {
                nome: name,
                descricao: description,
                categoria: categoryName,
                preco: lowestPrice,
                imagemUrl: image,
                disponivel: true,
                ...(optionGroups.length || noteInput ? {
                    opcoes: optionGroups,
                    observacao: Boolean(noteInput)
                } : {}),
                ...(card.dataset.popular === 'true' ? { popular: true } : {})
            };
            productsToImport.push(product);
            variants.forEach((variant, variantIndex) => {
                if (!Number.isFinite(variant.price) || variant.price <= 0) return;
                catalog.push({
                    id: `site:${categoryIndex}:${productIndex}:${variantIndex}`,
                    nome: variant.name,
                    nomeBase: name,
                    descricao: description,
                    categoria: categoryName,
                    preco: variant.price,
                    imagemUrl: image,
                    disponivel: true
                });
            });
        });
    });

    legacyProducts = productsToImport;
    menuCatalog = catalog;
    refreshCatalogOptions();
}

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
    return [...menuCatalog, ...firebaseProducts];
}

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

function filterComboProducts(query) {
    const normalizedQuery = query.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('#comboProducts .combo-product-option').forEach(label => {
        label.hidden = Boolean(normalizedQuery) &&
            !label.textContent.toLocaleLowerCase('pt-BR').includes(normalizedQuery);
    });
}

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
                imagemUrl: imageInput || fallbackImage,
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
        const imageField = createEditorField('Imagem do combo (URL)', combo.imagemUrl || fallbackImage, 'text', 'combo-image');
        imageField.input.maxLength = 1000;
        const imageUpload = document.createElement('input');
        imageUpload.className = 'form-control form-control-sm mt-2';
        imageUpload.type = 'file';
        imageUpload.accept = 'image/jpeg,image/png,image/webp';
        imageUpload.setAttribute('aria-label', `Enviar imagem para ${combo.nome || 'combo'}`);
        const imageUploadStatus = document.createElement('small');
        imageUploadStatus.className = 'image-upload-status';
        imageField.wrapper.append(imageUpload, imageUploadStatus);
        connectCloudinaryUploader(imageUpload, imageField.input, imageUploadStatus);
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
