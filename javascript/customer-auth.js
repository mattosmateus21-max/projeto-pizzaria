import { app, db } from './firebase.js';
import {
    browserLocalPersistence,
    createUserWithEmailAndPassword,
    getAuth,
    GoogleAuthProvider,
    reload,
    sendEmailVerification,
    sendPasswordResetEmail,
    setPersistence,
    signInWithPopup,
    signOut,
    signInWithEmailAndPassword,
    updateProfile
} from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, ref, set } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';
import './tema.js';

const auth = getAuth(app);
const loginForm = document.getElementById('customerLoginForm');
const registerForm = document.getElementById('customerRegisterForm');
const googleSignInButton = document.getElementById('googleSignInButton');
const resetPasswordButton = document.getElementById('resetPasswordButton');
const resendVerificationButton = document.getElementById('resendVerificationButton');
const registerEmailInput = document.getElementById('registerEmail');
const registerPasswordGroup = document.getElementById('registerPasswordGroup');
const registerPasswordInput = document.getElementById('registerPassword');
const feedback = document.getElementById('loginFeedback');
const title = document.getElementById('accountTitle');
const description = document.getElementById('accountDescription');
const switchText = document.getElementById('accountSwitchText');
const switchButton = document.getElementById('accountSwitchButton');
const TERMS_VERSION = '2026-12-18';
let showingRegister = false;
let completingGoogleProfile = false;

/**
 * Executa a rotina da função showFeedback, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} message Dado utilizado pela função.
 * @param {unknown} isError Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function showFeedback(message, isError = true) {
    feedback.textContent = message;
    feedback.hidden = false;
    feedback.classList.toggle('is-error', isError);
}

/**
 * Executa a rotina da função getErrorMessage, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} error Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function getErrorMessage(error) {
    if (error.code === 'auth/email-already-in-use') return 'Este e-mail já possui uma conta. Entre com sua senha.';
    if (error.code === 'auth/invalid-email') return 'Informe um endereço de e-mail válido.';
    if (error.code === 'auth/weak-password') return 'A senha precisa ter pelo menos 6 caracteres.';
    if (error.code === 'auth/invalid-credential') return 'E-mail ou senha incorretos.';
    if (error.code === 'auth/user-disabled') return 'Esta conta foi desativada. Entre em contato com a pizzaria.';
    if (error.code === 'auth/popup-closed-by-user') return 'O login com Google foi cancelado.';
    if (error.code === 'auth/popup-blocked') return 'O navegador bloqueou a janela do Google. Permita pop-ups e tente novamente.';
    if (error.code === 'auth/account-exists-with-different-credential') return 'Já existe uma conta com este e-mail. Entre usando o método utilizado no cadastro original.';
    if (error.code === 'auth/operation-not-allowed') return 'Habilite Email/Password em Authentication > Sign-in method no Firebase.';
    if (error.code === 'auth/unauthorized-domain') return 'Adicione o domínio deste site em Authentication > Settings > Authorized domains no Firebase.';
    if (error.code === 'auth/too-many-requests') return 'Muitas tentativas. Aguarde um pouco e tente novamente.';
    if (error.code === 'auth/quota-exceeded') return 'O limite de e-mails foi atingido. Aguarde um pouco e tente novamente.';
    if (error.code === 'auth/network-request-failed') return 'Falha de conexão. Verifique a internet e tente novamente.';
    return 'Não foi possível concluir. Confira os dados e tente novamente.';
}

/**
 * Executa a rotina da função isDatabasePermissionError, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} error Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function isDatabasePermissionError(error) {
    return /PERMISSION_DENIED|permission-denied/i.test(`${error.code || ''} ${error.message || ''}`);
}

/**
 * Executa a rotina da função signOutUnverifiedUser, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function signOutUnverifiedUser() {
    if (!auth.currentUser || auth.currentUser.emailVerified) return true;
    try {
        await signOut(auth);
        return true;
    } catch (error) {
        console.error('Não foi possível encerrar a sessão sem e-mail confirmado:', error);
        return false;
    }
}

/**
 * Executa a rotina da função continueToNextPage, responsável pela parte correspondente ao fluxo da aplicação.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function continueToNextPage() {
    const next = new URLSearchParams(window.location.search).get('next');
    window.location.replace(next === '/endepagam.html' ? next : '/index.html');
}

/**
 * Executa a rotina da função setMode, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} register Dado utilizado pela função.
 * @param {unknown} completeGoogleProfile Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function setMode(register, completeGoogleProfile = false) {
    showingRegister = register;
    completingGoogleProfile = register && completeGoogleProfile;
    loginForm.hidden = register;
    registerForm.hidden = !register;
    title.textContent = register ? 'Criar conta de cliente' : 'Entrar na sua conta';
    description.textContent = register
        ? completingGoogleProfile
            ? 'Informe seu telefone para concluir o cadastro com Google.'
            : 'Cadastre nome, telefone, e-mail e senha para fazer seus pedidos.'
        : 'Entre para continuar com seu pedido.';
    switchText.textContent = register ? 'Já tem conta?' : 'Ainda não tem conta?';
    switchButton.textContent = register ? 'Entrar' : 'Cadastre-se';
    switchText.hidden = completingGoogleProfile;
    switchButton.hidden = completingGoogleProfile;
    registerEmailInput.readOnly = completingGoogleProfile;
    registerPasswordGroup.hidden = completingGoogleProfile;
    registerPasswordInput.disabled = completingGoogleProfile;
    registerPasswordInput.required = !completingGoogleProfile;
    resetPasswordButton.hidden = register;
    resendVerificationButton.hidden = true;
    feedback.hidden = true;
}

switchButton.addEventListener('click', () => setMode(!showingRegister));
setMode(new URLSearchParams(window.location.search).get('mode') === 'register');
if (new URLSearchParams(window.location.search).get('unverified') === '1') {
    resendVerificationButton.hidden = false;
    showFeedback('Confirme seu e-mail antes de finalizar o pedido. Informe e-mail e senha para reenviar o link.');
}

loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = document.getElementById('loginButton');
    button.disabled = true;
    feedback.hidden = true;
    try {
        await setPersistence(auth, browserLocalPersistence);
        const credential = await signInWithEmailAndPassword(
            auth,
            document.getElementById('loginEmail').value.trim(),
            document.getElementById('loginPassword').value
        );
        await reload(credential.user);
        if (!credential.user.emailVerified) {
            await signOut(auth);
            resendVerificationButton.hidden = false;
            showFeedback('Confirme seu e-mail pelo link enviado antes de entrar.');
            return;
        }
        continueToNextPage();
    } catch (error) {
        console.error('Não foi possível autenticar a conta do cliente:', error);
        if (!(await signOutUnverifiedUser())) {
            showFeedback('Não foi possível encerrar a sessão. Atualize a página e tente novamente.');
            return;
        }
        showFeedback(getErrorMessage(error));
    } finally {
        button.disabled = false;
    }
});

googleSignInButton.addEventListener('click', async () => {
    googleSignInButton.disabled = true;
    feedback.hidden = true;
    try {
        await setPersistence(auth, browserLocalPersistence);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const credential = await signInWithPopup(auth, provider);
        await reload(credential.user);
        if (!credential.user.emailVerified) {
            await signOut(auth);
            showFeedback('O Google não confirmou este endereço de e-mail. Tente outra conta.');
            return;
        }

        const profile = (await get(ref(db, `clientes/${credential.user.uid}`))).val();
        if (!profile?.telefone) {
            setMode(true, true);
            document.getElementById('registerName').value = credential.user.displayName || '';
            registerEmailInput.value = credential.user.email || '';
            showFeedback('Entre com Google e informe seu telefone para concluir o cadastro.', false);
            return;
        }

        continueToNextPage();
    } catch (error) {
        console.error('Não foi possível entrar com Google:', error);
        showFeedback(error.code === 'auth/operation-not-allowed'
            ? 'Ative o provedor Google em Authentication > Sign-in method no Firebase.'
            : getErrorMessage(error));
    } finally {
        googleSignInButton.disabled = false;
    }
});

resetPasswordButton.addEventListener('click', async () => {
    const emailInput = document.getElementById('loginEmail');
    const email = emailInput.value.trim();
    if (!email) {
        showFeedback('Informe seu e-mail para receber o link de recuperação.');
        emailInput.focus();
        return;
    }
    if (!emailInput.checkValidity()) {
        emailInput.reportValidity();
        return;
    }

    resetPasswordButton.disabled = true;
    feedback.hidden = true;
    try {
        await sendPasswordResetEmail(auth, email);
        showFeedback('Se houver uma conta com esse e-mail, enviaremos um link para redefinir a senha. Confira também o spam.', false);
    } catch (error) {
        console.error('Não foi possível solicitar a recuperação da senha:', error);
        if (error.code === 'auth/user-not-found') {
            showFeedback('Se houver uma conta com esse e-mail, enviaremos um link para redefinir a senha. Confira também o spam.', false);
        } else {
            showFeedback(getErrorMessage(error));
        }
    } finally {
        resetPasswordButton.disabled = false;
    }
});

resendVerificationButton.addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    if (!email || !password) {
        showFeedback('Informe seu e-mail e sua senha para reenviar a confirmação.');
        return;
    }

    resendVerificationButton.disabled = true;
    feedback.hidden = true;
    try {
        await setPersistence(auth, browserLocalPersistence);
        const credential = await signInWithEmailAndPassword(auth, email, password);
        await reload(credential.user);
        if (credential.user.emailVerified) {
            await signOut(auth);
            resendVerificationButton.hidden = true;
            showFeedback('Seu e-mail já está confirmado. Agora você pode entrar.', false);
            return;
        }

        await sendEmailVerification(credential.user);
        await signOut(auth);
        showFeedback('Enviamos outro link de confirmação. Verifique sua caixa de entrada e o spam.', false);
    } catch (error) {
        console.error('Não foi possível reenviar a confirmação do e-mail:', error);
        if (!(await signOutUnverifiedUser())) {
            showFeedback('Não foi possível encerrar a sessão. Atualize a página e tente novamente.');
            return;
        }
        showFeedback(getErrorMessage(error));
    } finally {
        resendVerificationButton.disabled = false;
    }
});

registerForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!registerForm.checkValidity()) {
        registerForm.reportValidity();
        return;
    }

    const button = document.getElementById('registerButton');
    button.disabled = true;
    feedback.hidden = true;
    let verificationEmailFailed = false;
    try {
        await setPersistence(auth, browserLocalPersistence);
        const name = document.getElementById('registerName').value.trim().replace(/\s+/g, ' ');
        const email = document.getElementById('registerEmail').value.trim();
        const telefone = document.getElementById('registerPhone').value.trim();
        const acceptedAt = Date.now();
        const signedInUser = auth.currentUser;
        const user = signedInUser?.email?.toLowerCase() === email.toLowerCase()
            ? signedInUser
            : (await createUserWithEmailAndPassword(
                auth,
                email,
                document.getElementById('registerPassword').value
            )).user;
        if (user.displayName !== name) {
            await updateProfile(user, { displayName: name });
        }
        await set(ref(db, `clientes/${user.uid}`), {
            email,
            telefone,
            atualizadoEm: acceptedAt,
            termosVersao: TERMS_VERSION,
            termosAceitoEm: acceptedAt
        });
        if (!user.emailVerified) {
            try {
                await sendEmailVerification(user);
            } catch (error) {
                verificationEmailFailed = true;
                throw error;
            }
        }
        if (!user.emailVerified) {
            await signOut(auth);
            setMode(false);
            showFeedback('Conta criada. Enviamos um link de confirmação para seu e-mail; confirme antes de entrar.', false);
        } else {
            continueToNextPage();
        }
    } catch (error) {
        console.error('Não foi possível criar a conta do cliente:', error);
        if (auth.currentUser?.email?.toLowerCase() === document.getElementById('registerEmail').value.trim().toLowerCase()) {
            if (!(await signOutUnverifiedUser())) {
                showFeedback('Não foi possível encerrar a sessão. Atualize a página e tente novamente.');
                return;
            }
            showFeedback(verificationEmailFailed
                ? `A conta foi criada, mas o Firebase não conseguiu enviar o e-mail de confirmação. ${getErrorMessage(error)}`
                : isDatabasePermissionError(error)
                ? 'A conta foi criada, mas o Firebase bloqueou o salvamento do perfil e do aceite dos termos. Publique as regras atualizadas do Realtime Database e tente novamente.'
                : 'A conta foi criada, mas não foi possível concluir o cadastro e registrar o aceite dos termos. Verifique sua conexão e tente novamente.');
        } else {
            showFeedback(getErrorMessage(error));
        }
    } finally {
        button.disabled = false;
    }
});