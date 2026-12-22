const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const collaboration = require(path.join(process.env.CORE_BUILD_DIR, 'Collaboration.js'));
const home = require(path.join(process.env.CORE_BUILD_DIR, 'WorkspaceHome.js'));

test('native collaboration and home agree with OPC for both parties and a nonparticipant', async () => {
  const web = await import('../../../lib/order-inbox.mjs');
  const from = '123456';
  const to = '234567';
  const scenarios = [
    {}, { quote: {} }, { change: { by: to } }, { change: { by: from } },
    { pendingCost: {}, projectView: { allowCost: true } },
    { pendingCost: {}, projectView: { allowCost: false } }
  ];
  for (const status of ['invited', 'accepted', 'revision', 'delivered', 'approved', 'paid', 'settled', 'declined', 'cancelled']) {
    for (const code of [from, to, '222223']) {
      for (const changes of scenarios) {
        const order = { from, to, status, ...changes };
        assert.deepEqual(collaboration.orderActions(order, code), web.availableActions(order, code));
        assert.equal(collaboration.pendingOrder(order, code), web.pending(order, code));
        assert.equal(home.collaborationReminder(order, code), web.pendingLabel(order, code));
      }
    }
  }
});
