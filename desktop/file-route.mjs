import { env } from './store.mjs';
export async function GET(request, { params }) { const owner = request.headers.get('oai-authenticated-user-id'); if (!owner)
    return new Response('Unauthorized', { status: 401 }); const { id } = await params; const f = await env.DB.prepare('SELECT * FROM ledger_uploads WHERE id=? AND owner=?').bind(id, owner).first(); if (!f)
    return new Response('Not found', { status: 404 }); const o = await env.BUCKET.get(f.object_key); if (!o)
    return new Response('Not found', { status: 404 }); return new Response(o.body, { headers: { 'Content-Type': f.mime, 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(f.name), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } }); }
