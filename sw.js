self.addEventListener('install', (e) => {
  console.log('[Service Worker] Yüklendi');
});

self.addEventListener('fetch', (e) => {
  // İstekleri olduğu gibi ağa ilet (Önbellekleme yapmıyoruz ki her zaman güncel kalsın)
  e.respondWith(fetch(e.request));
});