import { app, db } from './firebase.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { get, ref } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';
import './tema.js';

const auth = getAuth(app);
const form = document.getElementById('adminLoginForm');
const feedback = document.getElementById('loginFeedback');
const button = document.getElementById('loginButton');

/**
 * Executa a rotina da função showFeedback, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} message Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function showFeedback(message) {
    feedback.textContent = message;
    feedback.hidden = false;
}

onAuthStateChanged(auth, async user => {
    if (!user) return;

    try {
        const access = await get(ref(db, `administradores/${user.uid}`));
        if (auth.currentUser?.uid !== user.uid) return;
        if (access.val() === true) {
            window.location.replace('/admin.html');
            return;
        }
        showFeedback('Esta conta não tem autorização para acessar o painel.');
        await signOut(auth);
    } catch (error) {
        console.error('Não foi possível verificar o acesso administrativo:', error);
        showFeedback('Não foi possível verificar sua autorização. Tente novamente.');
    }
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    feedback.hidden = true;
    button.disabled = true;
    try {
        await signInWithEmailAndPassword(
            auth,
            document.getElementById('adminEmail').value.trim(),
            document.getElementById('adminPassword').value
        );
    } catch (error) {
        console.error('Erro ao entrar no painel administrativo:', error);
        const message = error.code === 'auth/invalid-credential'
            ? 'E-mail ou senha incorretos.'
            : error.code === 'auth/too-many-requests'
                ? 'Muitas tentativas. Aguarde um pouco e tente novamente.'
                : error.code === 'auth/network-request-failed'
                    ? 'Falha de conexão. Verifique a internet e tente novamente.'
                    : 'Não foi possível entrar. Verifique seus dados e tente novamente.';
        showFeedback(message);
    } finally {
        button.disabled = false;
    }
});