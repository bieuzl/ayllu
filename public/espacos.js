import { atividadePublica } from './shared-activity.js';
import { renderizarAvatar } from './foto-perfil.js';

const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/;
const papeis = { proprietario: 'Proprietário', admin: 'Administrador', colaborador: 'Colaborador', observador: 'Observador' };
const gerencia = papel => ['proprietario', 'admin'].includes(papel);

function item(tipo, texto, classe) {
  const n = document.createElement(tipo);
  if (texto) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}

function campo(rotulo, tipo = 'text') {
  const input = item('input');
  input.type = tipo;
  input.autocomplete = 'off';
  input.placeholder = rotulo;
  input.setAttribute('aria-label', rotulo);
  input.maxLength = tipo === 'email' ? 254 : 64;
  input.required = true;
  return input;
}

function escolha(rotulo, opcoes, atual) {
  const select = item('select');
  select.setAttribute('aria-label', rotulo);
  for (const [k, v] of Object.entries(opcoes)) select.add(new Option(v, k));
  select.value = atual;
  return select;
}

function nomeComHandle(membro) {
  if (!membro) return 'Integrante';
  const base = membro.nome || 'Integrante';
  return membro.handle ? `${base} (@${membro.handle})` : base;
}

export function criarEspacos({ $, pedir, projetos, abrirProjeto, compartilhar, agente, reconectar }) {
  const dialog = $('conta-espacos');
  const menu = $('espacos-menu');
  const conteudo = $('espacos-conteudo');
  const aviso = $('espacos-status');
  let perfil = null;
  let ultimoPerfilId = null;
  let lista = [];
  let atual = null;
  let publicando = null;
  let pulso = null;
  let consulta = null;
  let ocupado = false;
  let versao = 0;

  const msg = texto => { aviso.textContent = texto; };

  async function agir(fn) {
    if (ocupado) return;
    ocupado = true;
    msg('');
    try { await fn(); } catch (e) { msg(e.message); }
    finally { ocupado = false; }
  }

  function botao(texto, fn, classe) {
    const b = item('button', texto, classe);
    b.type = 'button';
    b.onclick = () => agir(() => fn(b));
    return b;
  }

  function confirmar(texto, fn) {
    return botao(texto, b => {
      const linhaEl = item('div', null, 'linha-conta');
      const nao = botao('Cancelar', () => linhaEl.replaceWith(b));
      linhaEl.append(nao, botao('Confirmar', fn, 'perigo'));
      b.replaceWith(linhaEl);
      nao.focus();
    }, 'perigo');
  }

  function form(controles, texto, fn) {
    const f = item('form');
    const enviar = item('button', texto, 'primaria');
    f.append(...controles, enviar);
    f.onsubmit = e => { e.preventDefault(); void agir(fn); };
    return f;
  }

  function linha(nome, dica, ...itens) {
    const l = item('div', null, 'linha-conta');
    const area = item('span', nome);
    if (dica) area.append(item('small', dica));
    l.append(area, ...itens);
    return l;
  }

  function bannerOffline() {
    if (!perfil?.offline) return null;
    const box = item('div', null, 'espacos-offline-banner');
    box.append(item('p', 'Modo offline · espaços em cache. Você ainda pode abrir salas diretas na rede local.'));
    if (reconectar) {
      box.append(botao('Reconectar', async () => {
        const res = await reconectar();
        if (!dialog.open) return;
        if (res?.perfil) {
          perfil = { ...res.perfil, nuvemDisponivel: res.nuvem };
          if (!perfil.offline) {
            await carregar(atual?.id);
            msg('Conexão restabelecida.');
          } else {
            pessoal();
            msg('Ainda sem conexão com a internet.');
          }
        }
      }, 'primaria'));
    }
    return box;
  }

  function navegar() {
    menu.replaceChildren();
    if (!perfil) return;
    const adicionar = (nome, id, fn) => {
      const b = botao(nome, fn);
      if (id === atual?.id) b.setAttribute('aria-current', 'true');
      menu.append(b);
    };
    adicionar('Meu espaço', undefined, () => pessoal());
    for (const espaco of lista) adicionar(espaco.nome, espaco.id, () => selecionar(espaco));
    if (publicando) {
      menu.append(botao('Parar de compartilhar atividade', async () => {
        await parar();
        if (atual && dialog.open && perfil) await selecionar(atual);
      }, 'perigo'));
    }
  }

  function sala(projeto) {
    dialog.close();
    compartilhar?.abrir(projeto);
  }

  function pessoal() {
    versao++;
    clearInterval(consulta);
    consulta = null;
    atual = null;
    navegar();
    if (!perfil) return;

    const cabecalhoWrap = item('div', null, 'espacos-pessoal-cabecalho');
    const avatarEl = item('span', null, 'espacos-cabecalho-avatar');
    avatarEl.setAttribute('aria-hidden', 'true');
    renderizarAvatar(avatarEl, perfil.avatarUrl, perfil.nome);
    const cabecalho = item('h3', perfil.nome);
    if (perfil.handle) {
      cabecalho.append(item('span', '@' + perfil.handle, 'espacos-handle-chip'));
    }
    cabecalhoWrap.append(avatarEl, cabecalho);
    const blocos = [];
    const offline = bannerOffline();
    if (offline) blocos.push(offline);
    blocos.push(cabecalhoWrap);
    blocos.push(item('p', perfil.offline
      ? 'Sua conta do Ayllu está em modo offline. Os arquivos dos projetos ficam neste computador.'
      : 'Crie uma equipe ou use um convite. Seus arquivos ficam neste computador.'));
    conteudo.replaceChildren(...blocos);

    if (!perfil.offline) {
      const nome = campo('Nome da equipe');
      const codigo = campo('Código do convite');
      codigo.maxLength = 100;
      conteudo.append(
        item('h4', 'Criar espaço de equipe'),
        form([nome], 'Criar', async () => {
          const { id } = await pedir('criar', { nome: nome.value });
          await carregar(id);
        }),
        item('h4', 'Entrar com convite'),
        form([codigo], 'Entrar', async () => {
          const { id } = await pedir('entrar', { codigo: codigo.value.trim().replace(/^ayllu:\/\/espaco\//, '') });
          await carregar(id);
        })
      );
    }

    conteudo.append(
      item('h4', 'Salas ao vivo'),
      item('p', 'Convide alguém para observar, comentar ou colaborar com seus agentes.'),
      botao('Abrir salas', () => sala(), 'destacado')
    );
    conteudo.append(item('h4', 'Projetos neste computador'));
    if (!projetos().length) conteudo.append(item('p', 'Os projetos que você abrir vão aparecer aqui.'));
    for (const p of projetos()) {
      conteudo.append(linha(
        p.nome,
        'Local',
        botao('Convidar', () => sala(p)),
        botao('Abrir', () => { dialog.close(); abrirProjeto(p.id); })
      ));
    }
  }

  async function carregar(id) {
    const v = ++versao;
    const dados = await pedir('listar');
    if (v !== versao || !dialog.open || !perfil) return;
    if (Array.isArray(dados?.espacos)) lista = dados.espacos;
    const sel = lista.find(x => x.id === id);
    if (sel) await selecionar(sel);
    else if (!atual && !id) navegar();
    else pessoal();
  }

  function indicar() {
    const marca = $('conta-abrir');
    if (!marca) return;
    marca.classList.toggle('compartilhando', Boolean(publicando));
    if (publicando) {
      marca.title = 'Compartilhando atividade em ' + publicando.nome;
      marca.setAttribute('aria-label', marca.title);
    } else if (perfil) {
      const handleTxt = perfil.handle ? ` (@${perfil.handle})` : '';
      const offlineTxt = perfil.offline ? ' · Modo offline' : '';
      marca.title = `${perfil.nome}${handleTxt}${offlineTxt} · Menu do Ayllu`;
      marca.setAttribute('aria-label', marca.title);
    } else {
      marca.setAttribute('aria-label', 'Menu do Ayllu');
    }
    if (dialog.open) navegar();
  }

  async function parar() {
    clearInterval(pulso);
    pulso = null;
    const anterior = publicando;
    publicando = null;
    if (anterior) {
      indicar();
      await anterior.pendente?.catch(() => {});
      try { await pedir('pausar', { espaco: anterior.espaco, projeto: anterior.projeto }); }
      catch { msg('A atividade expira após um minuto sem atualização.'); }
    }
  }

  async function publicar(projeto, local) {
    const v = versao;
    await parar();
    if (v !== versao || !dialog.open || !perfil || !atual) return;
    const envio = publicando = { espaco: atual.id, nome: atual.nome, projeto, local };
    indicar();
    let emCurso = false;
    async function atualizar() {
      if (emCurso || publicando !== envio) return;
      emCurso = true;
      try {
        const projetoLocal = projetos().find(x => x.id === envio.local);
        if (!projetoLocal) return parar();
        const agentes = (projetoLocal.agentes || [])
          .map(a => agente(a.id))
          .filter(a => a?.projetoId === envio.local)
          .slice(0, 100)
          .map(a => atividadePublica(a, projetoLocal.revisaoAtiva));
        envio.pendente = pedir('presenca', { espaco: envio.espaco, projeto, agentes });
        await envio.pendente;
      } catch (e) {
        if (publicando === envio) {
          clearInterval(pulso);
          pulso = null;
          publicando = null;
          indicar();
          msg(e.message);
        }
      } finally { emCurso = false; }
    }
    await atualizar();
    if (publicando === envio) pulso = setInterval(atualizar, 20000);
  }

  function atividade(p, membros) {
    const bloco = item('div');
    for (const presenca of p.presencas) {
      const m = membros.find(x => x.id === presenca.usuario);
      bloco.append(linha(nomeComHandle(m), presenca.agentes.map(a => a.funcao + ' · ' + a.estado).join('  /  ') || 'Online'));
    }
    if (!p.presencas.length) bloco.append(item('small', 'Sem atividade compartilhada agora.'));
    return bloco;
  }

  async function selecionar(espaco) {
    const v = ++versao;
    const rpc = (acao, dados = {}) => pedir(acao, { ...dados, espaco: espaco.id });
    const dados = await rpc('consultar');
    if (v !== versao || !dialog.open || !perfil) return;
    clearInterval(consulta);
    consulta = null;
    atual = espaco;
    navegar();
    const recarregar = () => selecionar(espaco);
    const mudar = async (acao, d) => { await rpc(acao, d); await recarregar(); };

    if (espaco.local) {
      const locais = projetos();
      const vinculados = locais.filter(x => dados.projetos.includes(x.id));
      const opcoesLocais = locais.filter(x => !dados.projetos.includes(x.id));
      conteudo.replaceChildren(
        item('h3', espaco.nome),
        item('p', 'Espaço pessoal neste computador. Para compartilhar um projeto, abra uma sala e escolha quem pode participar.')
      );
      if (opcoesLocais.length) {
        const local = escolha('Projeto local', Object.fromEntries(opcoesLocais.map(x => [x.id, x.nome])), opcoesLocais[0].id);
        conteudo.append(form([local], 'Adicionar projeto', () => mudar('vincular', { local: local.value })));
      }
      if (!locais.length) conteudo.append(item('p', 'Abra uma pasta no Ayllu para adicioná-la aqui.'));
      for (const projeto of vinculados) {
        conteudo.append(linha(
          projeto.nome,
          null,
          botao('Abrir', () => { dialog.close(); abrirProjeto(projeto.id); }),
          botao('Convidar', () => sala(projeto)),
          botao('Tirar do espaço', () => mudar('desvincular', { local: projeto.id }))
        ));
      }
      conteudo.append(
        item('h4', 'Gerenciar espaço'),
        item('p', 'Excluir este espaço mantém as pastas e os projetos no Ayllu.'),
        confirmar('Excluir espaço', async () => { await rpc('excluir'); await carregar(); })
      );
      return;
    }

    const dono = dados.papel === 'proprietario';
    const gestor = gerencia(dados.papel);
    const permissoes = { observador: papeis.observador, colaborador: papeis.colaborador };
    if (dono) permissoes.admin = papeis.admin;
    const corpo = conteudo;
    const pos = corpo.scrollTop;
    const itensIniciais = [];
    const offline = bannerOffline();
    if (offline) itensIniciais.push(offline);
    itensIniciais.push(
      item('h3', espaco.nome),
      item('p', papeis[dados.papel] + ' · ' + dados.membros.length + ' na equipe'),
      item('h4', 'Projetos e presença'),
      item('p', 'Só a função e o estado dos agentes são publicados. A atividade para ao sair da conta ou fechar o app.')
    );
    corpo.replaceChildren(...itensIniciais);

    const blocos = new Map();
    for (const p of dados.projetos) {
      const detalhes = item('details');
      const sum = item('summary', p.nome + ' · ' + papeis[p.acesso]);
      const bloco = atividade(p, dados.membros);
      blocos.set(p.id, bloco);
      corpo.append(linha(p.nome, papeis[p.acesso]), bloco);
      if (p.acesso !== 'observador' && projetos().length) {
        if (publicando?.projeto === p.id) {
          corpo.append(botao('Parar de compartilhar', async () => { await parar(); if (dialog.open && perfil) await recarregar(); }, 'perigo'));
        } else {
          const local = escolha('Projeto local para ' + p.nome, Object.fromEntries(projetos().map(x => [x.id, x.nome])), projetos()[0].id);
          corpo.append(form([local], 'Compartilhar atividade', async () => { await publicar(p.id, local.value); if (dialog.open && perfil) await recarregar(); }));
        }
      }
      if (gestor) {
        sum.textContent = 'Permissões de ' + p.nome;
        detalhes.append(sum);
        for (const m of dados.membros.filter(m => !gerencia(m.papel))) {
          const nivel = escolha('Acesso de ' + m.nome, { herdar: 'Padrão da equipe', nenhum: 'Sem acesso', observador: 'Observador', colaborador: 'Colaborador' }, p.permissoes?.[m.id] || 'herdar');
          detalhes.append(linha(nomeComHandle(m), null, nivel, botao('Aplicar', () => mudar('acesso', { projeto: p.id, membro: m.id, acesso: nivel.value }))));
        }
        corpo.append(detalhes);
      }
    }

    if (gestor) {
      const titulo = campo('Nome do projeto');
      corpo.append(form([titulo], 'Adicionar projeto', () => mudar('projeto', { nome: titulo.value })));

      // Convite por @handle (envia notificação direta ao usuário)
      const handleInput = campo('@handle');
      handleInput.maxLength = 32;
      handleInput.autocapitalize = 'off';
      handleInput.spellcheck = false;
      handleInput.setAttribute('aria-label', 'Identificador (@) do convidado');
      const cargoHandle = escolha('Papel do convidado por @', permissoes, 'observador');

      corpo.append(
        item('h4', 'Convidar integrante'),
        item('div', 'Convidar por @', 'espacos-subtitulo'),
        item('p', 'Envie um convite direto pelo identificador @ da pessoa. Ela receberá na Central de notificações.'),
        form([handleInput, cargoHandle], 'Enviar convite', async () => {
          const limpo = handleInput.value.trim().replace(/^@+/, '').toLowerCase();
          if (!HANDLE_RE.test(limpo)) {
            throw new Error('Informe um @ válido (3 a 24 caracteres: letras minúsculas, números, ., _ ou -).');
          }
          const res = await rpc('convidarHandle', { papel: cargoHandle.value, handle: limpo });
          handleInput.value = '';
          await recarregar();
          if (!dialog.open || atual !== espaco) return;
          msg('Convite enviado para @' + (res?.handle || limpo) + '.');
        })
      );

      // Convite por link / código (mantido lado a lado)
      const email = campo('E-mail do convidado (opcional)', 'email');
      email.required = false;
      const cargo = escolha('Papel do convidado por link', permissoes, 'observador');
      corpo.append(
        item('div', 'Gerar link de convite', 'espacos-subtitulo'),
        item('p', 'O convite vale por 7 dias e só funciona uma vez. Sem e-mail, quem tiver o código poderá entrar.'),
        form([email, cargo], 'Gerar link de convite', async () => {
          const { codigo } = await rpc('convidar', { papel: cargo.value, ...(email.value ? { email: email.value } : {}) });
          await recarregar();
          if (!dialog.open || atual !== espaco) return;
          const link = campo('Convite gerado');
          link.value = 'ayllu://espaco/' + codigo;
          link.readOnly = true;
          corpo.prepend(linha('Envie o convite', 'Copie agora. O código não será exibido novamente.', link, botao('Copiar', async () => {
            link.select();
            await navigator.clipboard.writeText(link.value);
            msg('Convite copiado.');
          })));
          corpo.scrollTop = 0;
        })
      );

      for (const c of dados.convites || []) {
        const destino = c.handle ? '@' + c.handle : (c.email || 'Com código');
        corpo.append(linha(destino, papeis[c.papel] + ' · até ' + new Date(c.expira).toLocaleDateString(), confirmar('Revogar', () => mudar('revogar', { convite: c.id }))));
      }
    }

    corpo.append(item('h4', 'Integrantes'));
    for (const m of dados.membros) {
      const controles = [];
      if (gestor && m.id !== perfil.id && m.papel !== 'proprietario' && (dono || m.papel !== 'admin')) {
        const cargo = escolha('Papel de ' + m.nome, permissoes, m.papel);
        controles.push(
          cargo,
          botao('Salvar', () => mudar('papel', { membro: m.id, papel: cargo.value })),
          confirmar('Remover', () => mudar('remover', { membro: m.id }))
        );
      }
      const row = item('div', null, 'linha-conta espacos-membro-row');
      const idBox = item('div', null, 'espacos-membro-id');
      const avatarEl = item('span', null, 'espacos-membro-avatar');
      avatarEl.setAttribute('aria-hidden', 'true');
      renderizarAvatar(avatarEl, m.avatarUrl, m.nome);
      const info = item('div', null, 'espacos-membro-info');
      info.append(item('span', nomeComHandle(m), 'espacos-membro-nome'));
      const cargoTexto = String(m.cargo || '').trim();
      const metaTexto = [papeis[m.papel], cargoTexto].filter(Boolean).join(' · ');
      if (metaTexto) info.append(item('small', metaTexto, 'espacos-membro-meta'));
      idBox.append(avatarEl, info);
      row.append(idBox, ...controles);
      corpo.append(row);
    }

    if (gestor && dados.eventos?.length) {
      const historico = item('details');
      historico.append(item('summary', 'Histórico de acessos'));
      const acoes = {
        convidar: 'Gerou convite',
        convidarHandle: 'Convidou por @',
        entrar: 'Entrou na equipe',
        revogar: 'Revogou convite',
        remover: 'Removeu integrante',
        papel: 'Alterou papel',
        acesso: 'Alterou acesso',
        projeto: 'Adicionou projeto'
      };
      const nome = id => {
        const m = dados.membros.find(x => x.id === id);
        return m ? nomeComHandle(m) : 'Ex-integrante ' + id.slice(0, 8);
      };
      for (const ev of dados.eventos) {
        const detalhe = [
          nome(ev.autor),
          ev.alvo && ev.alvo !== ev.autor ? nome(ev.alvo) : null,
          dados.projetos.find(p => p.id === ev.projeto)?.nome,
          papeis[ev.acesso] || ({ nenhum: 'Sem acesso', herdar: 'Padrão da equipe' })[ev.acesso],
          new Date(ev.quando).toLocaleString()
        ].filter(Boolean).join(' · ');
        historico.append(linha(ev.acao === 'remover' && ev.alvo === ev.autor ? 'Saiu da equipe' : (acoes[ev.acao] || ev.acao), detalhe));
      }
      corpo.append(historico);
    }

    corpo.append(
      item('h4', 'Sala direta'),
      item('p', 'A sala tem convite e permissões próprios. O espaço não dá acesso ao código nem à conta GitHub.'),
      botao('Abrir salas', () => sala(), 'destacado')
    );
    corpo.append(confirmar(dono ? 'Excluir espaço' : 'Sair do espaço', async () => {
      if (publicando?.espaco === espaco.id) await parar();
      if (dono) await rpc('excluir');
      else await rpc('remover', { membro: perfil.id });
      await carregar();
    }));

    corpo.scrollTop = pos;
    let lendo = false;
    consulta = setInterval(async () => {
      if (lendo || ocupado || document.hidden) return;
      lendo = true;
      try {
        const novo = await rpc('consultar');
        if (v !== versao || ocupado || !dialog.open || !perfil) return;
        const semPresencas = d => JSON.stringify(d, (k, x) => k === 'presencas' ? undefined : x);
        if (semPresencas(novo) !== semPresencas(dados)) { await recarregar(); return; }
        for (const p of novo.projetos) blocos.get(p.id)?.replaceChildren(...atividade(p, novo.membros).childNodes);
      } catch {
        if (v !== versao || !dialog.open || !perfil) return;
        if (publicando?.espaco === espaco.id) await parar();
        if (v !== versao || !dialog.open || !perfil) return;
        msg('Espaço temporariamente indisponível. Mantendo os espaços em cache.');
      } finally { lendo = false; }
    }, 15000);
  }

  dialog.onclose = () => {
    versao++;
    clearInterval(consulta);
    consulta = null;
    menu.replaceChildren();
    conteudo.replaceChildren();
    msg('');
  };

  $('espacos-fechar').onclick = () => dialog.close();

  function abrir(conta, espacoId) {
    if (conta?.id && conta.id !== ultimoPerfilId) {
      lista = [];
      ultimoPerfilId = conta.id;
    }
    perfil = conta;
    msg('');
    pessoal();
    if (!dialog.open) dialog.showModal();
    if (!perfil?.offline) {
      void carregar(espacoId).catch(e => {
        if (dialog.open) msg(e.message);
      });
    }
  }

  function recarregarSeAberto(espacoId) {
    if (!dialog.open || !perfil || perfil.offline) return;
    void carregar(espacoId || atual?.id).catch(e => {
      if (dialog.open) msg(e.message);
    });
  }

  function encerrar() {
    versao++;
    clearInterval(consulta);
    clearInterval(pulso);
    consulta = null;
    pulso = null;
    publicando = null;
    lista = [];
    ultimoPerfilId = null;
    atual = null;
    perfil = null;
    if (dialog.open) dialog.close();
    const marca = $('conta-abrir');
    if (marca) {
      marca.classList.remove('compartilhando');
      marca.setAttribute('aria-label', 'Menu do Ayllu');
    }
  }

  return { abrir, encerrar, recarregarSeAberto, pararAtividade: parar };
}
