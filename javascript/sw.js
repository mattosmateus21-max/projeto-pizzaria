const CACHE_NAME = 'Matos-Soft-v1.0.17';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/conta.html',
  '/login.html',
  '/endepagam.html',
  '/rastreio.html',
  '/manifest.json',
  '/manifest-cozinha.json',
  '/admin.html',
  '/admin-login.html',
  '/html/cozinha.html',
  '/termos.html',
  '/privacidade.html',
  '/imagens/favicon.ico',
  '/imagens/icon-192.png',
  '/imagens/icon-512.png',
  '/imagens/logo-teste.png',
  '/css/account.css',
  '/css/admin.css',
  '/css/cozinha.css',
  '/css/legal.css',
  '/css/mobile-navigation.css',
  '/css/rastreio.css',
  '/css/style.css',
  '/javascript/admin.js',
  '/javascript/admin-login.js',
  '/javascript/conta.js',
  '/javascript/cozinha.js',
  '/javascript/customer-auth.js',
  '/javascript/entrega-zona.js',
  '/javascript/firebase-config.local.js',
  '/javascript/firebase.js',
  '/javascript/pwa-aviso.js',
  '/javascript/rastreio.js',
  '/javascript/script.js',
  '/javascript/tema.js'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const requiredAssets = ['/index.html', '/javascript/script.js'];
    await Promise.all(requiredAssets.map(path => cache.add(new Request(path, { cache: 'reload' }))));
    await Promise.all(ASSETS_TO_CACHE.filter(path => !requiredAssets.includes(path)).map(async path => {
      try {
        await cache.add(new Request(path, { cache: 'reload' }));
      } catch (error) {
        console.warn(`Não foi possível armazenar ${path} para uso offline:`, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('Matos-Soft-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:')
      || url.origin !== self.location.origin || request.method !== 'GET') return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response.ok && (request.destination !== 'document' || ASSETS_TO_CACHE.includes(url.pathname))) {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request.mode === 'navigate' ? url.pathname : request, response.clone());
        } catch (error) {
          console.warn('Não foi possível atualizar o cache:', request.url, error);
        }
      }
      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(request)
        || (request.mode === 'navigate' ? await cache.match(url.pathname) : undefined);
      if (cachedResponse) return cachedResponse;
      throw error;
    }
  })());
});
