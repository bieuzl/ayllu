import fs from 'node:fs';

let assetsCache = null;

function carregarAssets() {
  if (assetsCache) return assetsCache;
  const lerDataUri = (nome) => {
    try {
      const buf = fs.readFileSync(new URL('./assets/' + nome, import.meta.url));
      return 'data:image/webp;base64,' + buf.toString('base64');
    } catch {
      return '';
    }
  };
  assetsCache = {
    vale: lerDataUri('retorno-vale.webp'),
    mark: lerDataUri('retorno-mark.webp')
  };
  return assetsCache;
}

const PROVEDORES = {
  github: {
    nome: 'GitHub',
    svg: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.8-.25.8-.55v-2.17c-3.25.71-3.95-1.37-3.95-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.73.08-.71.08-.71 1.17.08 1.78 1.2 1.78 1.2 1.04 1.78 2.72 1.27 3.39.98.11-.75.41-1.27.74-1.56-2.6-.3-5.34-1.3-5.34-5.8 0-1.28.46-2.33 1.21-3.15-.12-.3-.52-1.5.12-3.12 0 0 .99-.32 3.2 1.2a11 11 0 0 1 5.86 0c2.23-1.52 3.21-1.2 3.21-1.2.65 1.62.25 2.82.13 3.12.75.82 1.2 1.87 1.2 3.15 0 4.52-2.75 5.5-5.36 5.79.42.36.79 1.07.79 2.16v3.18c0 .31.22.66.81.55A11.6 11.6 0 0 0 12 .7Z"/></svg>'
  },
  google: {
    nome: 'Google',
    svg: '<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285f4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h6a5.2 5.2 0 0 1-2.2 3.4v2.8h3.6c2-1.9 3.2-4.6 3.2-8.2Z"/><path fill="#34a853" d="M12 23c3 0 5.5-1 7.4-2.6l-3.6-2.8a6.6 6.6 0 0 1-10-3.5H2v2.8A11 11 0 0 0 12 23Z"/><path fill="#fbbc05" d="M5.8 14.1a7 7 0 0 1 0-4.2V7.1H2A11 11 0 0 0 2 17Z"/><path fill="#ea4335" d="M12 5.4c1.7 0 3.2.6 4.3 1.7l3.3-3.2A11 11 0 0 0 2 7.1l3.8 2.8A6.5 6.5 0 0 1 12 5.4Z"/></svg>'
  }
};

const MARCA_FALLBACK_SVG = '<svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M7 25L16 7L25 25" stroke="#f5bf74" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.5 20.5L16 13.5L20.5 20.5" stroke="#f5bf74" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.5 25H19.5" stroke="#f5bf74" stroke-width="2" stroke-linecap="round"/></svg>';

export const CSP_RETORNO = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

export function renderizarPaginaRetorno({ provedor = 'github', ok = true } = {}) {
  const { vale, mark } = carregarAssets();
  const prov = PROVEDORES[provedor] || PROVEDORES.github;
  const titulo = ok ? 'Login concluído' : 'Login não concluído';
  const tituloAba = ok ? 'Ayllu · Login concluído' : 'Ayllu · Login cancelado';
  const descricao = ok
    ? 'Sua conta do Ayllu foi conectada. Volte ao aplicativo — você já pode fechar esta aba.'
    : 'A autorização foi cancelada ou recusada. Volte ao Ayllu se quiser tentar entrar novamente.';
  const statusLabel = ok ? 'Conectado' : 'Cancelado';
  const estadoClasse = ok ? 'ok' : 'erro';
  const favicon = mark ? `<link rel="icon" type="image/webp" href="${mark}">` : '';
  const marcaImg = mark
    ? `<img src="${mark}" alt="Ayllu" width="46" height="46">`
    : MARCA_FALLBACK_SVG;
  const marcaMini = mark
    ? `<img class="art-logo" src="${mark}" alt="" width="28" height="28">`
    : '';
  const fundoAmbiente = vale
    ? `<img class="ambient-art" src="${vale}" alt="" aria-hidden="true">`
    : '';
  const arteLateral = vale
    ? `<img class="art-img" src="${vale}" alt="" aria-hidden="true">`
    : '';
  const iconeStatus = ok
    ? '<svg class="check-svg" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path class="check-path" d="M4.5 10.4L8.3 14.2L15.8 6.4" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    : '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5.5 5.5L14.5 14.5M14.5 5.5L5.5 14.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${tituloAba}</title>
${favicon}
<style>
*,*::before,*::after{box-sizing:border-box}
:root{
  --bg:#080a0f;
  --panel:#11141c;
  --tile:#181c26;
  --line:rgba(255,255,255,.09);
  --line-soft:rgba(255,255,255,.06);
  --ink:#f6f7fa;
  --sub:#a4aebf;
  --muted:#788296;
  --gold:#f5bf74;
  --ok:#34d399;
  --err:#f87171;
}
html,body{height:100%}
body{
  margin:0;
  min-height:100dvh;
  display:grid;
  place-items:center;
  padding:28px;
  background:var(--bg);
  color:var(--ink);
  font:400 15px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",Roboto,Inter,sans-serif;
  -webkit-font-smoothing:antialiased;
  overflow-x:hidden;
  position:relative;
}
.ambient{
  position:fixed;
  inset:0;
  overflow:hidden;
  pointer-events:none;
  z-index:0;
}
.ambient-art{
  position:absolute;
  inset:-10%;
  width:120%;
  height:120%;
  object-fit:cover;
  opacity:.17;
  filter:blur(54px) saturate(1.15);
  transform:scale(1.06);
}
.ambient::after{
  content:"";
  position:absolute;
  inset:0;
  background:
    radial-gradient(ellipse 68% 52% at 32% 18%,rgba(245,191,116,.11),transparent 68%),
    radial-gradient(ellipse 80% 70% at 50% 100%,rgba(8,10,15,.92),rgba(8,10,15,.55) 60%,rgba(8,10,15,.82) 100%);
}
.card{
  position:relative;
  z-index:1;
  width:min(860px,100%);
  min-height:492px;
  display:grid;
  grid-template-columns:46.5% 53.5%;
  background:var(--panel);
  border:1px solid var(--line);
  border-radius:20px;
  overflow:hidden;
  box-shadow:0 36px 96px rgba(0,0,0,.64);
  animation:cardIn 460ms cubic-bezier(.22,1,.36,1) both;
}
.art{
  position:relative;
  background:#0d141d;
  overflow:hidden;
  min-height:240px;
}
.art-img{
  position:absolute;
  inset:0;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:54% 48%;
  transform:scale(1.02);
}
.art::before{
  content:"";
  position:absolute;
  inset:0;
  background:radial-gradient(circle at 75% 35%,rgba(255,212,136,.24),transparent 42%);
  mix-blend-mode:screen;
  animation:dawnBreath 6.5s ease-in-out infinite;
  z-index:1;
}
.art::after{
  content:"";
  position:absolute;
  inset:0;
  background:
    linear-gradient(180deg,rgba(8,10,15,.12) 0%,rgba(8,10,15,0) 42%,rgba(8,10,15,.84) 100%),
    linear-gradient(90deg,transparent 76%,rgba(17,20,28,.9) 100%);
  z-index:2;
}
.art-brand{
  position:absolute;
  left:22px;
  right:22px;
  bottom:22px;
  z-index:3;
  display:flex;
  align-items:center;
  gap:11px;
  padding:11px 14px;
  border-radius:12px;
  background:rgba(13,16,23,.62);
  backdrop-filter:blur(14px);
  -webkit-backdrop-filter:blur(14px);
  border:1px solid rgba(255,255,255,.11);
}
.art-logo{
  width:30px;
  height:30px;
  border-radius:8px;
  object-fit:cover;
  flex-shrink:0;
}
.art-brand-txt{min-width:0}
.art-brand-txt strong{
  display:block;
  font-size:13.5px;
  font-weight:600;
  letter-spacing:-.01em;
  color:#f9fafb;
  line-height:1.2;
}
.art-brand-txt span{
  display:block;
  font-size:11.5px;
  color:rgba(229,233,240,.72);
  margin-top:2px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.panel{
  display:flex;
  flex-direction:column;
  justify-content:center;
  padding:46px 46px 38px;
  background:
    radial-gradient(ellipse 90% 55% at 50% 0%,rgba(245,191,116,.055),transparent 64%),
    var(--panel);
}
.bridge{
  display:inline-flex;
  align-items:center;
  gap:0;
  margin-bottom:28px;
}
.tile{
  width:48px;
  height:48px;
  border-radius:13px;
  background:var(--tile);
  border:1px solid var(--line);
  display:grid;
  place-items:center;
  overflow:hidden;
  color:var(--ink);
  flex-shrink:0;
}
.tile-mark img{
  width:100%;
  height:100%;
  object-fit:cover;
  display:block;
}
.link-rail{
  display:flex;
  align-items:center;
  width:66px;
  position:relative;
  justify-content:center;
}
.link-rail::before{
  content:"";
  position:absolute;
  left:4px;
  right:4px;
  height:1px;
  background:linear-gradient(90deg,rgba(245,191,116,.38),rgba(255,255,255,.16));
}
.badge{
  position:relative;
  z-index:1;
  width:28px;
  height:28px;
  border-radius:999px;
  display:grid;
  place-items:center;
  background:var(--panel);
  border:1.5px solid var(--ok);
  color:var(--ok);
  animation:popIn 420ms cubic-bezier(.22,1,.36,1) 140ms both;
}
.card.erro .badge{
  border-color:var(--err);
  color:var(--err);
}
.check-path{
  stroke-dasharray:24;
  stroke-dashoffset:24;
  animation:drawCheck 440ms cubic-bezier(.22,1,.36,1) 260ms forwards;
}
h1{
  margin:0 0 10px;
  font-size:27px;
  font-weight:650;
  line-height:1.18;
  letter-spacing:-.03em;
  color:var(--ink);
}
.lead{
  margin:0 0 28px;
  font-size:14.5px;
  line-height:1.62;
  color:var(--sub);
  max-width:38ch;
}
.meta{
  border-top:1px solid var(--line-soft);
  border-bottom:1px solid var(--line-soft);
  margin-bottom:26px;
}
.meta-row{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:16px;
  padding:12px 0;
  font-size:13px;
}
.meta-row+.meta-row{border-top:1px solid var(--line-soft)}
.meta-k{color:var(--muted)}
.meta-v{
  display:inline-flex;
  align-items:center;
  gap:8px;
  color:var(--ink);
  font-weight:500;
}
.meta-v.mono{
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:12px;
  color:var(--sub);
  font-weight:400;
}
.dot{
  width:7px;
  height:7px;
  border-radius:50%;
  background:var(--ok);
}
.card.erro .dot{background:var(--err)}
.foot{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:14px;
  flex-wrap:wrap;
}
.hint{
  display:inline-flex;
  align-items:center;
  gap:6px;
  font-size:12.5px;
  color:var(--muted);
}
kbd{
  display:inline-grid;
  place-items:center;
  min-width:22px;
  height:22px;
  padding:0 6px;
  border-radius:6px;
  background:rgba(255,255,255,.06);
  border:1px solid rgba(255,255,255,.12);
  color:#d9dee8;
  font:500 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;
}
.ready-tag{
  font-size:12px;
  color:var(--gold);
  font-weight:500;
  display:inline-flex;
  align-items:center;
  gap:7px;
}
.card.erro .ready-tag{color:var(--err)}
.ready-bar{
  width:42px;
  height:3px;
  border-radius:999px;
  background:rgba(245,191,116,.2);
  overflow:hidden;
  position:relative;
}
.ready-bar::after{
  content:"";
  position:absolute;
  inset:0;
  background:var(--gold);
  border-radius:999px;
  transform-origin:left center;
  animation:fillBar 900ms cubic-bezier(.22,1,.36,1) 180ms both;
}
@keyframes cardIn{
  from{opacity:0;transform:translateY(10px) scale(.985)}
  to{opacity:1;transform:none}
}
@keyframes popIn{
  from{opacity:0;transform:scale(.82)}
  to{opacity:1;transform:none}
}
@keyframes drawCheck{
  to{stroke-dashoffset:0}
}
@keyframes fillBar{
  from{transform:scaleX(0)}
  to{transform:scaleX(1)}
}
@keyframes dawnBreath{
  0%,100%{opacity:.65}
  50%{opacity:1}
}
@media (max-width:760px){
  body{padding:16px}
  .card{grid-template-columns:1fr;min-height:auto;max-width:440px}
  .art{height:210px;min-height:210px}
  .art::after{background:linear-gradient(180deg,rgba(8,10,15,.08) 0%,rgba(17,20,28,.92) 100%)}
  .panel{padding:30px 26px 28px}
  h1{font-size:23px}
}
@media (prefers-reduced-motion:reduce){
  .card,.badge,.art::before,.ready-bar::after{animation:none}
  .check-path{animation:none;stroke-dashoffset:0}
}
</style>
</head>
<body>
<div class="ambient" aria-hidden="true">${fundoAmbiente}</div>
<main class="card ${estadoClasse}">
  <section class="art" aria-hidden="true">
    ${arteLateral}
    <div class="art-brand">
      ${marcaMini}
      <div class="art-brand-txt">
        <strong>Ayllu</strong>
        <span>Cidade de agentes colaborativos</span>
      </div>
    </div>
  </section>
  <section class="panel">
    <div class="bridge" aria-hidden="true">
      <div class="tile tile-mark">${marcaImg}</div>
      <div class="link-rail">
        <span class="badge">${iconeStatus}</span>
      </div>
      <div class="tile">${prov.svg}</div>
    </div>
    <h1>${titulo}</h1>
    <p class="lead">${descricao}</p>
    <div class="meta">
      <div class="meta-row">
        <span class="meta-k">Provedor</span>
        <span class="meta-v"><span class="dot" aria-hidden="true"></span>${prov.nome} · ${statusLabel}</span>
      </div>
      <div class="meta-row">
        <span class="meta-k">Destino</span>
        <span class="meta-v mono">Conexão local segura · 127.0.0.1</span>
      </div>
    </div>
    <div class="foot">
      <span class="hint"><kbd>⌘</kbd><kbd>W</kbd> <span>para fechar esta aba</span></span>
      ${ok ? '<span class="ready-tag"><span class="ready-bar" aria-hidden="true"></span>Ayllu pronto</span>' : '<span class="ready-tag">Tente novamente no app</span>'}
    </div>
  </section>
</main>
</body>
</html>`;
}
