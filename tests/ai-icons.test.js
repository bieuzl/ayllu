import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { AGENT_PROFILES } from '../build-ts/src/config/agent-profiles.js';
import { aiFamily, aiIcon, aiGroup } from '../public/ai-icons.js';

test('cada CLI e modelo do catálogo possui uma marca local', () => {
  for (const profile of Object.values(AGENT_PROFILES)) {
    for (const name of [profile.id, ...profile.models]) {
      const family = aiFamily(name);
      assert.ok(family, name);
      assert.ok(existsSync(new URL('../public/ai/' + family + '.svg', import.meta.url)), name);
    }
  }
});

test('prioriza o modelo efetivo, agrupa famílias e não monta URLs com entradas livres', () => {
  assert.equal(aiFamily({adapter:'ollama', modelo:'qwen2.5-coder:7b'}), 'qwen');
  assert.equal(aiFamily({adapter:'openai', modelo:'openrouter/anthropic/claude-3.7-sonnet'}), 'claude');
  assert.equal(aiFamily({cliId:'codex', modelo:'o3'}, 'gemini-2.5-pro'), 'gemini');
  assert.equal(aiFamily({comando:'C:\\bin\\cursor-agent.exe'}), 'cursor');
  assert.equal(aiFamily('gpt-5-codex'), 'codex');
  assert.equal(aiGroup(['gpt-4o', 'gpt-5', 'gemini']), aiIcon('openai') + aiIcon('gemini'));
  assert.match(aiIcon('"><script>alert(1)</script>'), /src="\/ai\/generic.svg"/);
});
