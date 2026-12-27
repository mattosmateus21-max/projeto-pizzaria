import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-auth.js';
import { equalTo, get, onValue, orderByChild, query, ref } from 'https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js';
import { app, db } from './firebase.js';
import './tema.js';

const auth = getAuth(app);
const loadingView = document.getElementById('accountLoading');
const guestView = document.getElementById('accountGuest');
const dashboardView = document.getElementById('accountDashboard');
const errorView = document.getElementById('accountError');
const accountName = document.getElementById('accountName');
const accountEmail = document.getElementById('accountEmail');
const accountPhone = document.getElementById('accountPhone');
const accountAvatar = document.getElementById('accountAvatar');
const accountFeedback = document.getElementById('accountFeedback');
const ordersFeedback = document.getElementById('accountOrdersFeedback');
const ordersList = document.getElementById('accountOrdersList');
const signOutButton = document.getElementById('accountSignOutButton');
let stopListeningForOrders;
let activeUid = null;

function showView(view) {
    loadingView.hidden = view !== 'loading';
    guestView.hidden = view !== 'guest';
    dashboardView.hidden = view !== 'dashboard';
    errorView.hidden = view !== 'error';
}

function getRecentCustomerOrders(value, uid) {
    if (!value || typeof value !== 'object') return [];

    return Object.entries(value)
        .filter(([key, order]) => /^[A-Za-z0-9_-]{20}$/.test(key)
            && order && typeof order === 'object'
            && order.clienteUid === uid
            && typeof order.id === 'string' && order.id.length > 0 && order.id.length <= 16
            && Number.isFinite(order.timestamp) && order.timestamp >= 0)
        .sort(([, first], [, second]) => second.timestamp - first.timestamp)
        .slice(0, 5);
}

function formatOrderDate(timestamp) {
    return new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'medium',
        timeStyle: 'short'
    }).format(new Date(timestamp));
}

function renderOrders(value, uid) {
    const orders = getRecentCustomerOrders(value, uid);
    ordersList.replaceChildren();

    if (orders.length === 0) {
        ordersFeedback.textContent = 'Você ainda não tem pedidos vinculados a esta conta.';
        return;
    }

    ordersFeedback.textContent = '';
    orders.forEach(([key, order]) => {
        const card = document.createElement('article');
        card.className = 'account-order-card';

        const title = document.createElement('h3');
        title.textContent = `Pedido ${order.id}`;

        const metadata = document.createElement('p');
        metadata.className = 'account-order-meta';
        const total = Number(order.total);
        const totalText = Number.isFinite(total)
            ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(total)
            : 'Total indisponível';
        metadata.textContent = `${formatOrderDate(order.timestamp)} · ${totalText}`;

        const status = document.createElement('span');
        status.className = 'account-order-status';
        status.textContent = typeof order.status === 'string' && order.status.trim()
            ? order.status.slice(0, 60)
            : 'Status indisponível';

        const trackingLink = document.createElement('a');
        trackingLink.className = 'account-order-link';
        trackingLink.href = `/rastreio.html?id=${encodeURIComponent(key)}`;
        trackingLink.textContent = 'Acompanhar pedido';
        trackingLink.setAttribute('aria-label', `Acompanhar pedido ${order.id}`);

        card.append(title, metadata, status, trackingLink);
        ordersList.append(card);
    });
}

async function loadCustomerProfile(user) {
    try {
        const snapshot = await get(ref(db, `clientes/${user.uid}`));
        if (activeUid !== user.uid) return;

        const profile = snapshot.val();
        accountPhone.textContent = typeof profile?.telefone === 'string' && profile.telefone.trim()
            ? profile.telefone
            : 'Telefone não cadastrado';
    } catch (error) {
        console.error('Não foi possível carregar os dados da conta:', error);
        if (activeUid !== user.uid) return;
        accountPhone.textContent = 'Telefone indisponível';
        accountFeedback.textContent = 'Não foi possível carregar todos os dados da conta.';
        accountFeedback.hidden = false;
    }
}

function showAccount(user) {
    activeUid = user.uid;
    showView('dashboard');
    accountFeedback.hidden = true;
    accountName.textContent = user.displayName?.trim() || "Cliente Matos'Soft";
    accountEmail.textContent = user.email || 'E-mail não informado';
    accountAvatar.textContent = (user.displayName?.trim() || user.email || 'M').charAt(0).toUpperCase();
    accountPhone.textContent = 'Carregando telefone...';
    ordersFeedback.textContent = 'Carregando pedidos...';
    ordersList.replaceChildren();

    void loadCustomerProfile(user);
    const customerOrdersQuery = query(
        ref(db, 'pedidos'),
        orderByChild('clienteUid'),
        equalTo(user.uid)
    );
    stopListeningForOrders = onValue(customerOrdersQuery, snapshot => {
        if (activeUid !== user.uid) return;
        renderOrders(snapshot.val(), user.uid);
    }, error => {
        console.error('Não foi possível carregar os pedidos da conta:', error);
        if (activeUid !== user.uid) return;
        ordersList.replaceChildren();
        ordersFeedback.textContent = 'Não foi possível carregar seus pedidos. Tente novamente mais tarde.';
    });
}

onAuthStateChanged(auth, user => {
    stopListeningForOrders?.();
    stopListeningForOrders = undefined;

    if (!user || !user.emailVerified) {
        activeUid = null;
        showView('guest');
        return;
    }

    showAccount(user);
}, error => {
    console.error('Não foi possível verificar a sessão da conta:', error);
    activeUid = null;
    showView('error');
});

signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    accountFeedback.hidden = true;
    try {
        await signOut(auth);
    } catch (error) {
        console.error('Não foi possível sair da conta:', error);
        accountFeedback.textContent = 'Não foi possível sair da conta. Tente novamente.';
        accountFeedback.hidden = false;
        signOutButton.disabled = false;
    }
});

export { getRecentCustomerOrders };
