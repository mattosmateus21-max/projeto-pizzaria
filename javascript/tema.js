import { db } from './firebase.js';
import { onValue, ref } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';

const DEFAULT_THEME_COLOR = ' #1e4a57';
let bannerThemeLoadId = 0;

/**
 * Executa a rotina da função atualizarCorTemaNavegador, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} cor Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function atualizarCorTemaNavegador(cor = DEFAULT_THEME_COLOR) {
    if (typeof document === 'undefined') return;

    let metaTheme = document.getElementById('theme-color-meta')
        || document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) {
        metaTheme = document.createElement('meta');
        metaTheme.id = 'theme-color-meta';
        metaTheme.name = 'theme-color';
        document.head.appendChild(metaTheme);
    }

    metaTheme.setAttribute('content', typeof cor === 'string' && cor.trim()
        ? cor
        : DEFAULT_THEME_COLOR);
}

/**
 * Executa a rotina da função calcularTemaImagem, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} image Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function calcularTemaImagem(image) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    if (!context) {
        throw new Error('Não foi possível calcular a cor do banner.');
    }

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0;
    let green = 0;
    let blue = 0;
    let pixelCount = 0;

    for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3] < 16) continue;
        red += pixels[index];
        green += pixels[index + 1];
        blue += pixels[index + 2];
        pixelCount += 1;
    }

    if (pixelCount === 0) {
        return {
            bg: 'transparent',
            accent: ' #1e4a57',
            dark: ' #1e4a57',
            soft: 'rgba(27, 61, 38, 0.1)'
        };
    }

    const redAverage = Math.round(red / pixelCount);
    const greenAverage = Math.round(green / pixelCount);
    const blueAverage = Math.round(blue / pixelCount);
    const brightness = (redAverage * 299 + greenAverage * 587 + blueAverage * 114) / 1000;
    const factor = brightness > 175 ? 0.55 : 1;
    const accentRed = Math.round(redAverage * factor);
    const accentGreen = Math.round(greenAverage * factor);
    const accentBlue = Math.round(blueAverage * factor);

    return {
        bg: `rgb(${redAverage}, ${greenAverage}, ${blueAverage})`,
        accent: `rgb(${accentRed}, ${accentGreen}, ${accentBlue})`,
        dark: `rgb(${Math.round(accentRed * 0.82)}, ${Math.round(accentGreen * 0.82)}, ${Math.round(accentBlue * 0.82)})`,
        soft: `rgba(${accentRed}, ${accentGreen}, ${accentBlue}, 0.12)`
    };
}

/**
 * Executa a rotina da função aplicarTema, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} theme Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function aplicarTema(theme) {
    if (!theme || typeof theme !== 'object') return;
    const root = document.documentElement.style;
    if (theme.accent) root.setProperty('--cor-tema', theme.accent);
    if (theme.dark) root.setProperty('--cor-tema-escuro', theme.dark);
    if (theme.soft) root.setProperty('--cor-tema-suave', theme.soft);
    atualizarCorTemaNavegador(theme.dark || theme.accent);

    if (theme.bg) {
        const checkoutHeader = document.querySelector('.checkout-header');
        const footer = document.querySelector('footer');
        const navigation = document.getElementById('nav-menu');
        if (checkoutHeader) {
            checkoutHeader.style.backgroundColor = theme.bg;
            checkoutHeader.style.backgroundImage = 'none';
        }
        [footer, navigation].forEach(element => {
            if (!element) return;
            element.style.backgroundColor = theme.bg;
            element.style.backgroundImage = 'none';
        });
    }
}

/**
 * Executa a rotina da função aplicarTemaSalvo, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function aplicarTemaSalvo() {
    let tema;
    try {
        tema = JSON.parse(localStorage.getItem('storeTheme') || 'null');
    } catch (error) {
        console.warn('Não foi possível ler o tema salvo:', error);
        return;
    }
    if (!tema || typeof tema !== 'object') return;
    aplicarTema(tema);
}

export function aplicarLogoDaLoja(profile = {}) {
    if (typeof document === 'undefined') return;
    const storeName = typeof profile.storeName === 'string' && profile.storeName.trim()
        ? profile.storeName.trim()
        : "Matos'Soft";
    const configuredLogo = typeof profile.logoUrl === 'string'
        ? profile.logoUrl.trim()
        : '';
    const fallbackLogo = window.location.pathname === '/' || window.location.pathname.endsWith('/index.html')
        ? '/imagens/logo-inicio.png'
        : '/imagens/logo-teste.png';
    const logoUrl = configuredLogo || fallbackLogo;
    document.querySelectorAll('.header-logo, .login-logo, .kitchen-login-logo, .account-brand img')
        .forEach(logo => {
            if (!(logo instanceof HTMLImageElement)) return;
            logo.alt = storeName;
            logo.onerror = () => {
                logo.onerror = null;
                logo.src = fallbackLogo;
            };
            if (logo.src !== new URL(logoUrl, window.location.origin).href) {
                logo.src = logoUrl;
            }
        });
    const accountBrandName = document.querySelector('.account-brand span');
    if (accountBrandName) accountBrandName.textContent = storeName;
}

export function aplicarLogoSalva() {
    let profile;
    try {
        profile = JSON.parse(localStorage.getItem('storeProfile') || 'null');
    } catch (error) {
        console.warn('Não foi possível ler o perfil da loja salvo:', error);
        return;
    }
    aplicarLogoDaLoja(profile || {});
}

function salvarPerfil(profile) {
    try {
        localStorage.setItem('storeProfile', JSON.stringify(profile));
    } catch (error) {
        console.warn('Não foi possível salvar o perfil da loja localmente:', error);
    }
    aplicarLogoDaLoja(profile);
}

/**
 * Executa a rotina da função salvarTema, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} theme Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function salvarTema(theme) {
    try {
        localStorage.setItem('storeTheme', JSON.stringify(theme));
    } catch (error) {
        console.warn('Não foi possível salvar o tema localmente:', error);
    }
    aplicarTema(theme);
}

/**
 * Executa a rotina da função limparTemaSalvo, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function limparTemaSalvo() {
    try {
        localStorage.removeItem('storeTheme');
    } catch (error) {
        console.warn('Não foi possível remover o tema salvo:', error);
    }
    const root = document.documentElement.style;
    root.removeProperty('--cor-tema');
    root.removeProperty('--cor-tema-escuro');
    root.removeProperty('--cor-tema-suave');
    atualizarCorTemaNavegador();
    const checkoutHeader = document.querySelector('.checkout-header');
    const footer = document.querySelector('footer');
    const navigation = document.getElementById('nav-menu');
    [checkoutHeader, footer, navigation].forEach(element => {
        if (!element) return;
        element.style.removeProperty('background-color');
        element.style.removeProperty('background-image');
    });
}

/**
 * Executa a rotina da função carregarTemaDoBanner, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} bannerUrl Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function carregarTemaDoBanner(bannerUrl) {
    const currentLoadId = ++bannerThemeLoadId;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
        if (currentLoadId !== bannerThemeLoadId) return;
        try {
            salvarTema(calcularTemaImagem(image));
        } catch (error) {
            console.error('Não foi possível calcular o tema do banner:', error);
        }
    };
    image.onerror = () => {
        if (currentLoadId !== bannerThemeLoadId) return;
        console.error('Não foi possível carregar o banner para calcular o tema.');
    };
    image.src = bannerUrl;
}

/**
 * Executa a rotina da função registrarServiceWorker, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function registrarServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        const wasControlled = hadController;
        hadController = Boolean(navigator.serviceWorker.controller);
        if (!wasControlled || document.getElementById('pwaUpdateNotice')) return;
        const notice = document.createElement('div');
        notice.id = 'pwaUpdateNotice';
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'position:fixed;top:1rem;left:1rem;right:1rem;z-index:10000;max-width:36rem;margin:auto;padding:0.9rem;border-radius:0.75rem;background:#222;color:#fff;box-shadow:0 0.3rem 1rem #0005;font:14px Arial,sans-serif;display:flex;flex-wrap:wrap;align-items:center;gap:0.75rem';
        const message = document.createElement('span');
        message.textContent = 'Uma atualização está pronta. Salve seus dados antes de atualizar.';
        const reload = document.createElement('button');
        reload.type = 'button';
        reload.textContent = 'Atualizar';
        reload.addEventListener('click', () => window.location.reload());
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Depois';
        close.addEventListener('click', () => notice.remove());
        notice.append(message, reload, close);
        document.body.append(notice);
    });

    const registrar = () => {
        navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
            .then(registration => {
                console.info('Service Worker registrado:', registration.scope);
                let lastCheck = 0;
                const checkForUpdates = (force = false) => {
                    if (!force && Date.now() - lastCheck < 30 * 60 * 1000) return;
                    lastCheck = Date.now();
                    registration.update().catch(error => {
                        lastCheck = 0;
                        console.warn('Não foi possível verificar atualizações do aplicativo:', error);
                    });
                };
                checkForUpdates();
                window.addEventListener('online', () => checkForUpdates(true));
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') checkForUpdates();
                });
            })
            .catch(error => {
                console.error('Não foi possível registrar o Service Worker:', error);
            });
    };

    if (document.readyState === 'complete') {
        registrar();
    } else {
        window.addEventListener('load', registrar, { once: true });
    }
}

aplicarLogoSalva();
registrarServiceWorker();

onValue(ref(db, 'configuracoes/perfil'), snapshot => {
    const profile = snapshot.val() || {};
    salvarPerfil(profile);
    const bannerUrl = typeof profile.bannerUrl === 'string'
        ? profile.bannerUrl.trim()
        : '';
    if (!bannerUrl) {
        bannerThemeLoadId += 1;
        limparTemaSalvo();
        return;
    }
    carregarTemaDoBanner(bannerUrl);
}, error => {
    console.error('Não foi possível carregar o tema da loja:', error);
});