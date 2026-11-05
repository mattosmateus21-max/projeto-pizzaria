// Define o nome do cache e os arquivos que serão armazenados para o funcionamento offline.
const CACHE_NAME = 'Projeto-Pizzaria-cache-v2.8';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/css/style.css',
  '/javascript/script.js',
  '/javascript/firebase.js',
  '/endepagam.html',
  '/rastreio.html',
];

// Armazena os recursos listados no cache quando o Service Worker é instalado.
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

// Remove caches antigos e ativa o novo Service Worker quando ele entra em funcionamento.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Tenta responder com o cache primeiro e, se não houver, busca na rede.
self.addEventListener('fetch', event => {
  const requestUrl = new URL(event.request.url);
  if (requestUrl.protocol !== 'http:' && requestUrl.protocol !== 'https:') {
    return;
  }
  if (requestUrl.origin !== self.location.origin) {
    return;
  }
  if (event.request.method !== 'GET') {
    return;
  }

  event.respondWith(
    (async () => {
      const cachedResponse = await caches.match(event.request);
      if (cachedResponse) return cachedResponse;

      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse.ok && event.request.destination !== 'document') {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(event.request, networkResponse.clone());
        }
        return networkResponse;
      } catch (error) {
        if (event.request.mode === 'navigate') {
          const offlinePage = await caches.match('/');
          if (offlinePage) return offlinePage;
        }
        throw error;
      }
    })()
  );
});
