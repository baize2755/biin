// Never cache the workspace, material, API responses, or account data. Only
// installed browsers with Web Share Target support can make this navigation.
// A random, one-use ticket links the navigating tab to the in-memory payload.
const pending = new Map();
const limit = 24 * 1024 * 1024;
const redirect = id => Response.redirect(new URL('/ledger/#lead-share=' + id, self.location.origin), 303);
function prune() {
  for (const [id, item] of pending) if (item.expires <= Date.now()) pending.delete(id);
}
async function receive(request) {
  try {
    const contentType = request.headers.get('Content-Type') || '';
    if (!/^multipart\/form-data;/i.test(contentType) ||
        Number(request.headers.get('Content-Length') || 0) > limit + 256 * 1024) return redirect('invalid');
    const parts = await request.formData();
    const files = parts.getAll('materials');
    const chunks = ['title', 'text', 'url'].map(key => parts.get(key)).filter(s => typeof s === 'string' && s.trim());
    const text = [...new Set(chunks)].join('\n').trim();
    if (files.length > 8 || text.length > 16000 || (!files.length && !text) ||
        files.some(file => !(file instanceof File) || file.size <= 0 || file.size > 8 * 1024 * 1024 ||
          !/\.(jpe?g|png|webp|txt|md|csv|pdf|docx?|xlsx|pptx)$/i.test(file.name))) return redirect('invalid');
    prune();
    const size = files.reduce((n,f) => n + f.size,0);
    if (pending.size >= 3 || [...pending.values()].reduce((n,p) => n + p.size,size) > limit) return redirect('invalid');
    const id = crypto.randomUUID();
    pending.set(id, { text, files, size, expires: Date.now() + 180000 });
    setTimeout(() => pending.delete(id),180000);
    return redirect(id);
  } catch { return redirect('invalid'); }
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'POST' || request.mode !== 'navigate' ||
      request.url !== self.location.origin + '/ledger/share-lead') return;
  event.respondWith(receive(request));
});
self.addEventListener('message', event => {
  if (event.origin !== self.location.origin || !event.source || !event.ports[0] ||
      event.data?.type !== 'biin-lead-share' || event.source.type !== 'window') return;
  const source = new URL(event.source.url);
  if (source.origin !== self.location.origin || !['/ledger/','/ledger/index.html'].includes(source.pathname)) return;
  prune();
  const id = event.data.id, item = pending.get(id);
  pending.delete(id);
  event.ports[0].postMessage(item ? {text:item.text,files:item.files} : null);
});
