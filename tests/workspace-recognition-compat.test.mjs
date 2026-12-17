import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { recognizeProjectDocument } from '../cloud/project-recognition.mjs';
import { workspaceProjects } from '../cloud/workspace-ai.mjs';
import { legacyReceipt } from '../lib/receipt-compat.mjs';
import { normalizeReceiptResult } from '../lib/receipts.mjs';

test('独立工作台签章提示要求清晰签署栏字段并保留严格核验', async t => {
  const previousKey = process.env.ARK_API_KEY;
  process.env.ARK_API_KEY = randomBytes(24).toString('hex');
  t.after(() => {
    if (previousKey === undefined) delete process.env.ARK_API_KEY;
    else process.env.ARK_API_KEY = previousKey;
  });

  const clearMark = {
    party: '甲方', kind: 'seal', partyName: '示例客户', evidence: '甲方签署栏有完整圆章',
    visibility: 'clear', location: 'signature_block', confidence: 0.98
  };
  let request;
  const model = t.mock.method(globalThis, 'fetch', async (url, options) => {
    request = { url, ...JSON.parse(options.body) };
    return Response.json({ choices: [{
      finish_reason: 'stop',
      message: { content: JSON.stringify({
        marks: [clearMark, { ...clearMark, party: '乙方', location: 'header' }, { ...clearMark, visibility: 'unclear' }],
        warnings: []
      }) }
    }] });
  });

  const result = await recognizeProjectDocument({
    bytes: Buffer.from('synthetic fixture'),
    file: { name: '示例签署页.png', mime: 'image/png' },
    type: 'signature',
    provider: workspaceProjects(),
    render: async () => ({
      parts: [{ label: '第1页', page: 1, text: '', images: [{ mime: 'image/png', bytes: Buffer.from([1, 2, 3]) }] }]
    })
  });
  assert.equal(model.mock.callCount(), 1);
  assert.equal(request.url, 'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions');
  assert.equal(request.model, 'ark-code-latest');
  assert.match(request.messages[0].content, /"visibility":"clear"/);
  assert.match(request.messages[0].content, /"location":"signature_block"/);
  assert.deepEqual(result.signature.marks, [{
    party: clearMark.party, kind: clearMark.kind, partyName: clearMark.partyName, evidence: clearMark.evidence, page: 1
  }]);
});

test('鸿蒙兼容接口按实际票据识别来源标注本地 PDF、混合识别及视觉模型', () => {
  const invoice = '00001234567890123456';
  const { documents } = normalizeReceiptResult({ documents: [{
    kind: 'invoice', invoiceNumber: invoice, currency: 'CNY', totalAmount: 1060,
    confidence: { invoiceNumber: 0.99 }
  }] });
  const cases = [
    ['pdf-text', 'pdf-text', 'PDF 本地文本提取'],
    ['pdf-and-ai', 'synthetic-model', 'PDF 文本与豆包票据识别'],
    ['vision', 'synthetic-model', '豆包票据识别']
  ];
  for (const [source, model, label] of cases) {
    const reply = legacyReceipt({ source, model, documents });
    assert.equal(reply.source, label);
    assert.equal(reply.model, model);
    assert.equal(reply.invoice, invoice);
  }
});
