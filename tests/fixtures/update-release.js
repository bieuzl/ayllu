import http from 'node:http';
import { once } from 'node:events';

const github = 'https://api.github.com/repos/bieuzl/ayllu/releases/latest';
const releases = 'https://github.com/bieuzl/ayllu/releases';

export function asset(name, url = `${releases}/download/v2.1.0/${name}`) {
  return { name, browser_download_url: url };
}

export function release(tag = 'v2.1.0', campos = {}) {
  const version = tag.replace(/^v/, '');
  const download = name => asset(name, releases + '/download/' + tag + '/' + name);
  return {
    tag_name: tag,
    html_url: `${releases}/tag/${tag}`,
    draft: false,
    prerelease: false,
    published_at: '2026-12-08T12:00:00Z',
    body: '## Melhorias\n- Desempenho na Cidade. [Detalhes](https://example.org)\n<script>alert(1)</script>',
    assets: [
      download('Ayllu-' + version + '-mac-arm64.dmg'),
      download('Ayllu-' + version + '-mac-arm64.zip'),
      download('Ayllu-' + version + '-win-x64-portable.exe'),
      download('Ayllu-Setup-' + version + '-win-x64.exe')
    ],
    ...campos
  };
}

export async function iniciarGitHubDeTeste(t) {
  let responder = (_q, r) => json(r, release());
  const pedidos = [];
  const server = http.createServer((q, r) => {
    pedidos.push(q.headers);
    responder(q, r);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const original = globalThis.fetch;
  const endpoint = `http://127.0.0.1:${server.address().port}/releases/latest`;
  t.mock.method(globalThis, 'fetch', (url, options) => original(url === github ? endpoint : url, options));
  return { pedidos, responderCom: fn => { responder = fn; } };
}

export function json(r, dados, status = 200) {
  r.writeHead(status, { 'content-type': 'application/json' });
  r.end(JSON.stringify(dados));
}
