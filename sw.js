// Lets the site open without internet. Grades are never stored here.
const CACHE = 'should-i-retake-v1'; // shortcut: old library versions stay cached, change the name when one is updated
const PAGES = ['./', 'faq.html', 'styles.css', 'gradesheet-utils.js', 'gradesheet-pdf.js', 'script.js',
    'archivo.woff2', 'brac_logo.png', 'favicon.svg'];
const LIBRARIES = ['https://cdn.jsdelivr.net', 'https://cdn.sheetjs.com'];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PAGES)));
});

self.addEventListener('activate', (event) => {
    // Other projects share this address, so only this site's caches are removed.
    event.waitUntil(caches.keys().then(names => Promise.all(
        names.filter(name => name.startsWith('should-i-retake-') && name !== CACHE).map(name => caches.delete(name)))));
});

async function fetchAndKeep(request) {
    const response = await fetch(request);
    if (response.ok) {
        const cache = await caches.open(CACHE);
        const { origin, pathname } = new URL(request.url); // shared links add ?fbclid=…, a new one every time
        await cache.put(origin + pathname, response.clone()).catch(() => {}); // storage full: still answer
    }
    return response;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const { origin } = new URL(request.url);
    if (request.method !== 'GET') return;
    if (LIBRARIES.includes(origin)) {
        // Versioned files that never change.
        event.respondWith(caches.match(request).then(hit => hit || fetchAndKeep(request)));
    } else if (origin === self.location.origin) {
        // Network first, so an update shows at once. A weak signal gets 3 seconds before the kept copy is used.
        const fresh = fetchAndKeep(request);
        const kept = () => caches.match(request, { ignoreSearch: true });
        const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(kept).then(hit => hit || fresh);
        event.respondWith(Promise.race([fresh, slow]).catch(async (error) => {
            const hit = await kept();
            if (hit) return hit;
            throw error;
        }));
        event.waitUntil(fresh.catch(() => {}));
    }
});
