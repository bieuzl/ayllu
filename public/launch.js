// O perfil do Electron persiste mesmo quando o servidor precisa trocar de porta.
const abertura = document.getElementById('abertura');
const reduzir = matchMedia('(prefers-reduced-motion: reduce)');
const estreia = window.aylluBridge?.primeiraAbertura;
if (typeof estreia === 'boolean' && !reduzir.matches && performance.getEntriesByType('navigation')[0]?.type !== 'reload') {
  iniciar();
}

function iniciar() {
  const canvas = abertura.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  abertura.classList.toggle('estreia', estreia);
  const fechar = () => abertura.close();
  const fim = new AbortController();
  const opt = { signal: fim.signal };
  abertura.addEventListener('click', fechar, opt);
  abertura.addEventListener('animationend', e => {
    if (e.target === abertura) fechar();
  }, opt);
  reduzir.addEventListener('change', fechar, opt);
  let quadro;
  const limite = setTimeout(fechar, estreia ? 3000 : 550);
  abertura.addEventListener('close', () => {
    window.__aylluAberturaEncerrada = performance.now();
    fim.abort();
    cancelAnimationFrame(quadro);
    clearTimeout(limite);
    canvas.width = 0;
  }, { once: true });
  const paisagem = prepararPaisagem(ctx);
  const inicio = performance.now();
  window.__aylluAmanhecerInicio = inicio;
  function pintar(t) {
    const progresso = estreia ? Math.min(1, (t - inicio) / 1500) : 1;
    paisagem(1 - (1 - progresso) ** 3, (t - inicio) / 1000);
    if (estreia && abertura.open) quadro = requestAnimationFrame(pintar);
  }
  abertura.showModal();
  pintar(inicio);
}

// A serra e a floresta são geradas uma vez. Só a luz e a água mudam durante a abertura.
function prepararPaisagem(ctx) {
  const h = 540, w = Math.round(h * innerWidth / innerHeight);
  ctx.canvas.width = w;
  const centro = w / 2, margem = 312;
  const serra = document.createElement('canvas');
  serra.width = w;
  serra.height = margem;
  const terra = serra.getContext('2d');
  let semente = 2026;
  const sorteio = () => (semente = semente * 16807 % 2147483647) / 2147483647;
  const cores = ['#567c88', '#325d70', '#174456', '#0d3042', '#071d2b'];
  for (const [i, cor] of cores.entries()) {
    let ruido = 0;
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x - centro) / centro;
      ruido = ruido * .93 + (sorteio() - .5) * 4;
      const pico = Math.abs(Math.sin(x * .012 + i * 17)) * 47 + Math.sin(x * .046 + i) * 9;
      const y = Math.round(margem - (Math.sqrt(d) * (154 - i * 26 + pico) + ruido) + i * 9);
      if (y >= margem) continue;
      terra.fillStyle = cor;
      terra.fillRect(x, y, 1, margem - y);
      if (i === 0 && y < 180) {
        terra.fillStyle = '#fccea1';
        terra.fillRect(x, y, 1, Math.round((180 - y) * sorteio() * .18));
      }
      if (i < 3 || sorteio() > .27) continue;
      const alt = (4 + sorteio() * 26) * d;
      for (let j = 0; j < 3; j++) {
        terra.beginPath();
        terra.moveTo(x, y - alt * (1 - j * .23));
        terra.lineTo(x - alt * .18, y - alt * (.4 - j * .23));
        terra.lineTo(x + alt * .18, y - alt * (.4 - j * .23));
        terra.fill();
      }
    }
  }
  const ceu = ctx.createLinearGradient(0, 0, 0, margem);
  ceu.addColorStop(0, '#04131f');
  ceu.addColorStop(.58, '#104058');
  ceu.addColorStop(.85, '#4e8998');
  ceu.addColorStop(1, '#efa975');
  const agua = ctx.createLinearGradient(0, margem, 0, h);
  agua.addColorStop(0, '#297c8c');
  agua.addColorStop(.35, '#0a3446');
  agua.addColorStop(1, '#04131e');
  const estrelas = Array.from({ length: 180 }, () => [sorteio() * w, sorteio() * 203, sorteio()]);
  return (luz, t) => {
    ctx.fillStyle = ceu;
    ctx.fillRect(0, 0, w, margem);
    ctx.fillStyle = '#e1f8ff';
    for (const [x, y, brilho] of estrelas) {
      ctx.globalAlpha = brilho * .7;
      ctx.fillRect(x, y, 1.1, 1.1);
    }
    const sol = 332 - luz * 89;
    const halo = ctx.createRadialGradient(centro, sol, 10, centro, sol, 170);
    halo.addColorStop(0, '#ffcb62');
    halo.addColorStop(.26, '#fc913887');
    halo.addColorStop(1, '#f7863c00');
    ctx.globalAlpha = luz;
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, margem);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(centro, sol, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#fff4af';
    ctx.fill();
    ctx.drawImage(serra, 0, 0);
    ctx.fillStyle = agua;
    ctx.fillRect(0, margem, w, h - margem);
    // Reflexos da linha da costa e do sol com ondulação de amplitude crescente.
    for (let y = 0; y < h - margem; y += 2) {
      const onda = Math.sin(y * 43 + t * 2.8) + Math.cos(y * 9 - t * 2);
      const dx = onda * (2 + y * .09);
      ctx.globalAlpha = .7 * (1 - y / (h - margem));
      ctx.drawImage(serra, 0, margem - y - 2, w, 2, dx - 42, margem + y, w + 84, 2);
      ctx.globalAlpha = luz * Math.exp(-y / 25) * (.7 + onda * .14);
      ctx.fillStyle = '#ffd488';
      const largo = 10 + y * .4 + onda * 4;
      ctx.fillRect(centro - largo + 3 * dx, margem + y, largo * 2, 1.6);
    }
    ctx.globalAlpha = (1 - luz) * .85;
    ctx.fillStyle = '#05131f';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  };
}

// O último quadro continua atrás do login durante a saída da marca. Isso evita
// revelar o mapa entre o fechamento da abertura e a resolução da conta.
if (window.aylluBridge?.conta) {
  const fundo = document.createElement('canvas');
  fundo.className = 'fundo-amanhecer';
  fundo.setAttribute('aria-hidden', 'true');

  function liberar() {
    fundo.remove();
    fundo.width = 0;
  }

  window.addEventListener('ayllu:perfil-atualizado', ({ detail: { perfil } }) => {
    if (perfil?.handle || perfil?.offline) {
      liberar();
    } else if (!fundo.isConnected) {
      fundo.height = 540;
      const ctx = fundo.getContext('2d');
      if (ctx) prepararPaisagem(ctx)(1, estreia ? 2.6 : 0);
      document.body.append(fundo);
    }
  });
  document.getElementById('conta-entrada').addEventListener('close', liberar);
}
