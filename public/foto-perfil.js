const DATA_IMG_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=\s]+$/i;

function iniciais(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'A';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function resolverSrcAvatar(avatarUrl, foto) {
  if (typeof foto === 'string' && foto.trim()) {
    const limpa = foto.trim();
    return DATA_IMG_RE.test(limpa) ? limpa : 'data:image/jpeg;base64,' + limpa;
  }
  if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
    const limpa = avatarUrl.trim();
    if (/^https:\/\//i.test(limpa) || DATA_IMG_RE.test(limpa)) return limpa;
  }
  return '';
}

export function renderizarAvatar(alvo, avatarUrl, nome, foto) {
  if (!alvo) return;
  alvo.replaceChildren();
  const src = resolverSrcAvatar(avatarUrl, foto);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { if (alvo.contains(img)) alvo.textContent = iniciais(nome); };
    alvo.append(img);
    return;
  }
  alvo.textContent = iniciais(nome);
}

// Reamostrar em canvas preserva a orientação e descarta EXIF, nome e caminho.
async function miniatura(arquivo) {
  if (arquivo.size > 5 * 1024 * 1024) throw new Error('Escolha uma foto de até 5 MB.');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(arquivo.type))
    throw new Error('Escolha uma imagem JPG, PNG ou WebP.');
  const imagem = await createImageBitmap(arquivo).catch(() => null);
  if (!imagem) throw new Error('Não foi possível abrir essa imagem.');
  try {
    const { width, height } = imagem;
    const lado = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#343c3b';
    ctx.fillRect(0, 0, 192, 192);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imagem, (width - lado) / 2, (height - lado) / 2, lado, lado, 0, 0, 192, 192);
    return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
  } finally { imagem.close(); }
}

export function criarEditorFoto($, perfilPessoal) {
  const campo = id => $('perfil-foto-' + id);
  const avatarBtn = $('perfil-avatar-btn');
  const arquivo = campo('arquivo');
  const escolher = campo('escolher');
  const cancelar = campo('cancelar');
  const salvar = campo('salvar');
  const remover = campo('remover');
  const aviso = campo('aviso');
  const gatilho = avatarBtn || escolher;
  let perfil, foto, previa, geracao = 0, ocupado = false;

  function temFotoPersonalizada() {
    return Boolean(foto || (typeof perfil?.avatarUrl === 'string' && /^data:image\//i.test(perfil.avatarUrl.trim())));
  }

  function desenhar() {
    renderizarAvatar($('perfil-avatar'), perfil?.avatarUrl, perfil?.nome, previa || foto);
    renderizarAvatar($('conta-avatar'), perfil?.avatarUrl, perfil?.nome, foto);
    const temFoto = temFotoPersonalizada();
    if (escolher) {
      escolher.textContent = temFoto ? 'Trocar foto' : 'Adicionar foto';
      escolher.hidden = !!previa;
    }
    if (avatarBtn) {
      avatarBtn.setAttribute('aria-label', temFoto ? 'Alterar foto de perfil' : 'Adicionar foto de perfil');
      avatarBtn.classList.toggle('tem-previa', Boolean(previa));
      avatarBtn.disabled = ocupado || !perfil;
    }
    if (remover) remover.hidden = !temFoto || !!previa;
    if (salvar) salvar.hidden = !previa;
    if (cancelar) cancelar.hidden = !previa;
    for (const botao of [salvar, cancelar, escolher, remover]) {
      if (botao) botao.disabled = ocupado;
    }
  }

  // A sessão pode trocar enquanto o navegador decodifica a imagem ou aguarda o cofre.
  async function executar(tarefa, aplicar, foco = true) {
    const atual = ++geracao;
    ocupado = true;
    if (aviso) aviso.textContent = '';
    desenhar();
    try {
      const resultado = await tarefa();
      if (atual === geracao) aplicar(resultado);
    } catch (erro) {
      if (atual !== geracao) return;
      if (aviso) aviso.textContent = erro.message;
    } finally {
      if (atual === geracao) {
        ocupado = false;
        desenhar();
        if (foco) (previa ? salvar : gatilho)?.focus();
      }
    }
  }

  const abrirSeletor = () => {
    if (!ocupado && perfil && arquivo) arquivo.click();
  };
  if (avatarBtn) avatarBtn.onclick = abrirSeletor;
  if (escolher) escolher.onclick = abrirSeletor;

  if (arquivo) {
    arquivo.onchange = () => {
      const item = arquivo.files[0];
      arquivo.value = '';
      if (!item || !perfil || ocupado) return;
      void executar(() => miniatura(item), resultado => { previa = resultado; });
    };
  }

  if (cancelar) {
    cancelar.onclick = () => {
      previa = null;
      if (aviso) aviso.textContent = '';
      desenhar();
      gatilho?.focus();
    };
  }

  function confirmar(valor) {
    const contaAtual = perfil;
    if (!contaAtual || !perfilPessoal) return;
    const nuvemOnline = contaAtual.origem === 'nuvem' && !contaAtual.offline && Boolean(contaAtual.handle);
    void executar(
      async () => {
        if (nuvemOnline) {
          const avatarUrl = valor ? 'data:image/jpeg;base64,' + valor : null;
          const res = await perfilPessoal.pedir('perfilSalvar', {
            handle: contaAtual.handle,
            nome: contaAtual.nome,
            avatarUrl
          });
          await perfilPessoal.pedir('fotoSalvar', { conta: contaAtual.id, foto: valor }).catch(() => {});
          const salvoUrl = res?.perfil && 'avatarUrl' in res.perfil ? res.perfil.avatarUrl : avatarUrl;
          return { nuvem: true, avatarUrl: salvoUrl };
        }
        await perfilPessoal.pedir('fotoSalvar', { conta: contaAtual.id, foto: valor });
        return { nuvem: false, avatarUrl: null };
      },
      resultado => {
        previa = null;
        if (resultado?.nuvem) {
          foto = null;
          const estadoAtual = perfilPessoal.obterEstado?.() || {};
          const perfilAtual = estadoAtual.perfil || contaAtual;
          const proximoPerfil = { ...perfilAtual, avatarUrl: resultado.avatarUrl ?? null };
          perfil = proximoPerfil;
          perfilPessoal.atualizarEstado?.({ ...estadoAtual, perfil: proximoPerfil });
        } else {
          foto = valor;
        }
      }
    );
  }

  if (salvar) salvar.onclick = () => confirmar(previa);
  if (remover) remover.onclick = () => confirmar(null);

  return proximo => {
    const mudou = perfil?.id !== proximo?.id;
    perfil = proximo;
    if (!mudou) {
      if (perfil?.origem === 'nuvem' && !perfil?.offline && perfil?.avatarUrl) {
        foto = null;
      }
      return desenhar();
    }
    geracao++;
    ocupado = false;
    foto = previa = null;
    if (aviso) aviso.textContent = '';
    if (arquivo) arquivo.value = '';
    if (!perfil || !perfilPessoal) return desenhar();
    const usarCacheLocal = !perfil.avatarUrl || perfil.origem !== 'nuvem' || Boolean(perfil.offline);
    if (!usarCacheLocal) return desenhar();
    void executar(
      () => perfilPessoal.pedir('fotoConsultar', { conta: perfil.id }),
      resultado => { foto = resultado?.foto || null; },
      false
    );
  };
}
