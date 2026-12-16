import { env } from './store.mjs';
export async function POST(request) { const owner = request.headers.get('oai-authenticated-user-id'); if (!owner)
    return Response.json({ error: '请先登录' }, { status: 401 }); const origin = request.headers.get('origin'); if (origin && origin !== new URL(request.url).origin)
    return Response.json({ error: '跨站写入被拒绝' }, { status: 403 }); if (!env.BUCKET || !env.DB)
    return Response.json({ error: '附件存储尚未就绪' }, { status: 503 }); const f = (await request.formData()).get('file'); if (!(f instanceof File) || f.size > 24 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', 'text/markdown', 'text/csv'].includes(f.type))
    return Response.json({ error: '支持PDF、图片、DOC/DOCX、XLSX与文字附件，单个不超过24MB；自动票据识别限8MB' }, { status: 400 }); const id = crypto.randomUUID(), key = owner + '/' + id; await env.BUCKET.put(key, f.stream(), { httpMetadata: { contentType: f.type } }); try {
    await env.DB.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').bind(id, owner, f.name.slice(0, 200), f.type, f.size, key, new Date().toISOString()).run();
}
catch {
    await env.BUCKET.delete(key);
    return Response.json({ error: '附件登记失败，请重试' }, { status: 500 });
} return Response.json({ id, name: f.name, size: f.size }); }
