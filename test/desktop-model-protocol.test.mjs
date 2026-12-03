import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { resolveApp, withApp } from '../src/app.mjs';
import { currentModelFromClient, listModelsFromClient, resolveModelFromClient, selectModelFromClient } from '../src/models.mjs';

// The current native submit pipeline carries the entire catalog
// model_extra_params object, not just its provider_id.
function catalogClient(configs, { buttonText, saved } = {}) {
  let open = false;
  const conversationId = '1234567890123456';
  const trigger = {
    getBoundingClientRect: () => ({ width: 1, height: 1 }),
    getAttribute: name => name === 'aria-controls' ? 'model-menu' : open ? 'open' : 'closed',
    querySelector: () => ({ innerText: buttonText }),
  };
  const items = configs.map(({ badge, legacyLabel, ...config }) => ({
    __reactFiberTest: { memoizedProps: { item: config, name: config.name } },
    innerText: [config.name, badge].filter(Boolean).join('\n'),
    querySelector: selector => {
      const text = legacyLabel ? config.name : badge;
      return text && selector.startsWith('span') ? { innerText: text } : null;
    },
    setAttribute(_name, value) { this.marker = value; },
    removeAttribute() { delete this.marker; },
  }));
  const markedItem = selector => items.find(item => item.marker && selector === `[data-doubao-cli-model-option="${item.marker}"]`);
  const menu = { getAttribute: () => open ? 'open' : 'closed', querySelectorAll: () => items };
  const context = vm.createContext({
    document: { querySelectorAll: () => [trigger], getElementById: () => menu, querySelector: markedItem },
    location: { href: `doubaowork://doubaowork-chat/chat${saved ? `/${conversationId}` : ''}` },
    URL, window: {}, crypto: { randomUUID: () => 'fixture-uuid' },
    performance: { getEntriesByType: () => [{ name: 'https://www.doubao.com/im/fixture?aid=1044603&device_id=42' }] },
    fetch: async () => ({ ok: true, json: async () => ({ downlink_body: { batch_get_conv_info_downlink_body: {
      conversation_info_list: [{ conversation_id: conversationId, extra: JSON.stringify(saved) }],
    } } }) }),
  });
  return {
    evaluate: async expression => structuredClone(await vm.runInContext(expression, context)),
    click: async selector => {
      if (selector === '[data-valid-btn="model-select-action-btn"]') { open = true; return; }
      const selected = markedItem(selector);
      assert(selected, 'the CLI must select the exact marked row');
      buttonText = selected.__reactFiberTest.memoizedProps.item.name;
      open = false;
    },
    pressEscape: async () => { open = false; },
  };
}

test('live model resolution preserves custom catalog metadata in object and serialized forms', async () => {
  const extra = { model_type: 'custom', provider_id: 'fixture-provider', memory_profile: '1000k_80',
    total_window_size: '1000000', disable_cot_summary: 'false' };
  for (const encoded of [extra, JSON.stringify(extra)]) {
    const resolved = await resolveModelFromClient(catalogClient([{ name: 'Fixture custom model', legacyLabel: true,
      model_item_key: 'fixture-custom', item_id: 10001, model_extra_params: encoded }]), 'Fixture custom model');
    assert.deepEqual(resolved.protocol, {
      key: 'fixture-custom', ndt: 10001, provider: 'fixture-provider', extraParams: extra,
    });
  }
});

test('desktop models use the native labels and keys for plain and badged menu rows', async () => {
  const configs = [
    { name: '自动', model_item_key: '9', item_id: 9 },
    { name: 'DeepSeek V4.1 Flash', model_item_key: '5101', item_id: 10001, badge: '1017 新版' },
  ];
  const draft = catalogClient(configs, { buttonText: 'DeepSeek V4.1 Flash\n低' });
  assert.deepEqual(await listModelsFromClient(draft), {
    current: 'DeepSeek V4.1 Flash', reasoning: '低',
    models: [
      { id: '9', name: '自动', selected: false },
      { id: '5101', name: 'DeepSeek V4.1 Flash', selected: true },
    ],
  });
  const conversation = catalogClient(configs, { saved: { model_item_key: '9', reasoning_effort: '5' } });
  const current = await withApp(resolveApp('work', {}), () => currentModelFromClient(conversation));
  assert.deepEqual(current, { id: '9', name: '自动', reasoning: '高' });
  const selected = await selectModelFromClient(catalogClient(configs, { buttonText: '自动' }), 'DeepSeek V4.1 Flash');
  assert.deepEqual(selected, { id: '5101', name: 'DeepSeek V4.1 Flash', reasoning: null, changed: true });
});
