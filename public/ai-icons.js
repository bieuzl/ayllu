// Only local, allow-listed names reach the image URL. Model versions share a family mark.
const families = new Set(('amp antigravity claude cline codex cursor deepseek gemini githubcopilot goose grok hermesagent kilocode kimi kiro meta mistral ollama openai opencode openrouter qoder qwen roocode trae xiaomimimo zai minimax perplexity cohere microsoft huggingface nvidia groq anthropic aider continue factory codebuff').split(' '));
const aliases = new Map(Object.entries({
  agy: 'antigravity', copilot: 'githubcopilot', vibe: 'mistral', droid: 'factory',
  hermes: 'hermesagent', mimo: 'xiaomimimo', cn: 'continue', qodercli: 'qoder',
  kilo: 'kilocode', roo: 'roocode', glm: 'zai', zhipu: 'zai', llama: 'meta',
  gpt: 'openai', chatgpt: 'openai', sonnet: 'claude', haiku: 'claude', opus: 'claude',
  gemma: 'gemini', mixtral: 'mistral', codestral: 'mistral', phi: 'microsoft',
  moonshot: 'kimi', claudecode: 'claude', geminicli: 'gemini'
}));

function identify(text = '') {
  const words = String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.includes('codex')) return 'codex';
  if (words.includes('claude')) return 'claude';
  for (const word of words) {
    if (/^o[134]$/.test(word)) return 'openai';
    const base = word.replace(/\d+$/, '');
    if (families.has(base)) return base;
    if (aliases.has(base)) return aliases.get(base);
  }
  return '';
}

export function aiFamily(source, override) {
  if (typeof source === 'string') return identify(source);
  if (!source) return identify(override);
  const model = override || source.modelo || '';
  return identify(model.split('/').at(-1)) || identify(model) ||
    identify(source.cliId) || identify(source.comando?.split(/[\\/]/).at(-1)) ||
    identify(source.nome) || identify(source.adapter) || identify(source.id);
}

export function aiIcon(source, size = 16, override) {
  const family = aiFamily(source, override) || 'generic';
  return `<img class="ai-mark" aria-hidden="true" alt="" width="${size}" height="${size}" src="/ai/${family}.svg">`;
}

export function aiGroup(accounts) {
  const unique = new Map(accounts.map(c => [aiFamily(c), c]));
  return [...unique.values()].slice(0, 3).map(c => aiIcon(c)).join('');
}
