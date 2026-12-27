(function () {
    const hint = document.getElementById('pwaOpenHint');
    const dismiss = document.getElementById('pwaOpenHintDismiss');
    const message = document.getElementById('pwaOpenHintMessage');
    const choices = document.getElementById('pwaOpenHintChoices');
    const yesButton = document.getElementById('pwaOpenHintYes');
    const noButton = document.getElementById('pwaOpenHintNo');
    const installButton = document.getElementById('pwaInstallButton');
    if (!hint || !dismiss || !message || !choices || !yesButton || !noButton || !installButton) return;

    const displayModes = ['standalone', 'minimal-ui', 'fullscreen']
        .map(mode => window.matchMedia(`(display-mode: ${mode})`));
    const isApp = () => navigator.standalone === true || displayModes.some(query => query.matches);
    let dismissed = false;
    let installPrompt = null;
    let wantsToInstall = false;
    try {
        dismissed = localStorage.getItem('pwaOpenHintDismissed') === 'true';
    } catch (error) {
        console.warn('Não foi possível ler a preferência do aviso do aplicativo:', error);
    }

    const updateVisibility = () => {
        hint.hidden = dismissed || isApp();
    };
    const closeHint = () => {
        dismissed = true;
        installPrompt = null;
        updateVisibility();
        try {
            localStorage.setItem('pwaOpenHintDismissed', 'true');
        } catch (error) {
            console.warn('Não foi possível salvar a preferência do aviso do aplicativo:', error);
        }
    };
    const showInstallInstructions = () => {
        message.textContent = 'Use o menu do navegador e escolha “Instalar aplicativo” ou “Adicionar à tela inicial”. No iPhone, toque em Compartilhar e depois em “Adicionar à Tela de Início”.';
        installButton.hidden = !installPrompt;
    };
    const requestInstall = async () => {
        if (!installPrompt) {
            showInstallInstructions();
            return;
        }
        const prompt = installPrompt;
        installPrompt = null;
        installButton.disabled = true;
        installButton.hidden = true;
        try {
            await prompt.prompt();
            const result = await prompt.userChoice;
            if (result.outcome === 'accepted') {
                closeHint();
            } else {
                message.textContent = 'Instalação não concluída. Você pode instalar depois pelo menu do navegador.';
            }
        } catch (error) {
            console.error('Não foi possível abrir a instalação do aplicativo:', error);
            showInstallInstructions();
        } finally {
            installButton.disabled = false;
        }
    };

    updateVisibility();
    displayModes.forEach(query => query.addEventListener?.('change', updateVisibility));

    window.addEventListener('beforeinstallprompt', event => {
        if (dismissed || isApp() || (choices.hidden && !wantsToInstall)) return;
        event.preventDefault();
        installPrompt = event;
        if (wantsToInstall) {
            message.textContent = 'A instalação está disponível neste navegador.';
            installButton.hidden = false;
        }
    });
    window.addEventListener('appinstalled', closeHint);

    dismiss.addEventListener('click', closeHint);
    yesButton.addEventListener('click', () => {
        choices.hidden = true;
        message.textContent = "Abra a Matos'Soft pelo ícone na tela inicial ou na lista de aplicativos.";
        installPrompt = null;
    });
    noButton.addEventListener('click', () => {
        choices.hidden = true;
        wantsToInstall = true;
        void requestInstall();
    });
    installButton.addEventListener('click', () => {
        void requestInstall();
    });
})();
