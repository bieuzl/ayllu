import { criarSimulacao } from './director-plan.js';
import { consultarLocal, elemento } from './inspection.js';
import { desenharRevisao, ocuparRevisao } from './delivery-review.js';

const rotulos = {
  agendada: 'Agendada', cancelada: 'Cancelada',
  preparando: 'Preparando ambiente', preparoFalhou: 'Preparação pendente',
  executando: 'Em execução', interrompida: 'Interrompida', revisao: 'Em revisão',
  verificando: 'Verificando', aceita: 'Aceita'
};
const resultados = { concluida: 'Concluída', interrompida: 'Interrompida', executando: 'Em execução' };
const provas = { aprovada: 'Passou', falhou: 'Falhou', desatualizada: 'Desatualizada' };
const estadosCI = { semChecks: 'Sem checks informados', pendente: 'Checks em andamento', passou: 'Checks passaram',
  falhou: 'Checks falharam', desatualizado: 'A revisão do PR mudou' };
const precisaAcao = ['preparoFalhou', 'interrompida', 'revisao'];
const arquivoDeTeste = /(?:^|\/)(?:tests?|specs?|__tests__|\.github\/workflows)(?:\/|$)|\.(?:test|spec)\.|(?:^|\/)(?:package\.json|[^/]+\.config\.[^/]+)$/i;

export function criarPainelEntregas({ $, esc, enviar, projetoAtivo, coordenacao, uso, memorizar }) {
  const dialog = $('modal-fichas-entrega');
  const detalhe = $('ficha-detalhe');
  const form = $('ficha-form');
  const agendando = () => $('ficha-momento').value === 'agendar';
  let projetoId = '';
  let fichaId = '';
  let modo = 'carregando';
  let ficha;
  let ultimo;
  let atalho, reserva, confirmando=false;
  let focoAnterior;
  let preferido = '';
  const ajudaComando = $('ficha-verificacao-ajuda').textContent;
  function explicarComando() {
    $('ficha-verificacao-ajuda').textContent = $('ficha-comando').value.trim() === 'git diff --check HEAD'
      ? 'Verificação básica de espaços e marcadores de conflito em arquivos rastreados. Para testar o comportamento, substitua pelo comando de testes do projeto.'
      : ajudaComando;
  }
  $('ficha-comando').oninput = explicarComando;
  let agentes = [], aprovacao=true;
  const plano=criarSimulacao({ $, projetoAtivo, uso, dados:()=>({agentes,especialistas,aprovacao,reserva}) });
  let fichas = [];
  let sequencia = 0;
  let ticket = '';
  let previaPr;
  let comparacaoPrs;
  let erroPrs = '';
  let especialistas = [];
  let rascunhoParecer = { agenteId: '', pergunta: '' };
  const pendentes = new Map();

  function feedback(texto = '') {
    $('fichas-feedback').textContent = texto;
    $('fichas-feedback').hidden = !texto;
  }

  function solicitar(acao, dados = {}) {
    const canal = ['listar', 'abrir'].includes(acao) ? acao : 'alterar';
    const pendente = pendentes.get(canal);
    if (pendente && (canal !== 'abrir' || pendente.id === dados.id)) return;
    const requestId = `ficha-${++sequencia}`;
    if (!enviar({ t: 'fichaEntrega', acao, requestId, projetoId, ...dados })) {
      feedback('A conexão com o Ayllu foi interrompida.');
      return;
    }
    clearTimeout(pendente?.timer);
    const timer = setTimeout(() => {
      pendentes.delete(canal);
      if (acao === 'compararPrs') {
        erroPrs = 'O GitHub demorou a responder. Confira a conexão e tente novamente.';
        mostrarPrs(ultimo);
      } else feedback('A consulta demorou mais que o esperado.');
      atualizarBotoes();
    }, acao === 'publicarPr' ? 285000 : acao === 'compararPrs' ? 45000 : 18000);
    pendentes.set(canal, { acao, requestId, id: dados.id, timer });
    if (canal === 'alterar' || acao === 'abrir' && !pendentes.has('alterar') && !ficha) feedback();
    atualizarBotoes();
    return requestId;
  }

  function opcoesAgentes(atual, anterior, permitirIndisponiveis = false) {
    return `<option value="" disabled ${atual ? '' : 'selected'}>Selecione um agente</option>` + agentes.map(a =>
      `<option value="${esc(a.id)}" ${a.id === atual ? 'selected' : ''} ${a.disponivel || permitirIndisponiveis ? '' : 'disabled'}>${esc(`${a.nome} · ${a.motor}${a.id === anterior ? ' · anterior' : ''}${a.disponivel ? '' : ' · indisponível agora'}`)}</option>`
    ).join('');
  }

  function agentesFormulario() {
    const select = $('ficha-agente');
    const permitidos = agentes.filter(a => a.disponivel || agendando());
    const alvo = preferido || select.value;
    const atual = permitidos.some(a => a.id === alvo) ? alvo : preferido ? '' : permitidos[0]?.id;
    const html = opcoesAgentes(atual, undefined, agendando());
    if (select.dataset.opcoes !== html) {
      select.dataset.opcoes = html;
      select.innerHTML = html;
    }
    plano.atualizar();
    atualizarBotoes();
  }

  function renderizarLista() {
    const ordenadas = [...fichas].sort((a, b) => Number(precisaAcao.includes(b.estado)) - Number(precisaAcao.includes(a.estado)));
    const lista = $('fichas-lista');
    const html = ordenadas.map(item => {
      const cota = item.estado === 'interrompida' && item.motivo.includes('limite de uso');
      const proxima = cota ? 'Cota atingida · Escolher agente' : rotulos[item.estado];
      return `<li><button type="button" data-ficha-id="${esc(item.id)}" aria-current="${item.id === fichaId}">
        <strong>${esc(item.pedido)}</strong><small>${esc([item.agente, proxima].filter(Boolean).join(' · '))}</small></button></li>`;
    }).join('');
    if (lista.dataset.conteudo === html) return;
    const foco = lista.contains(document.activeElement) ? document.activeElement.dataset.fichaId : '';
    lista.dataset.conteudo = html;
    lista.innerHTML = html;
    if (foco) [...lista.querySelectorAll('[data-ficha-id]')].find(botao => botao.dataset.fichaId === foco)?.focus();
  }

  function renderizarGit() {
    const { worktree, preparo } = ficha;
    if (!worktree) return '';
    return `<section class="ficha-secao ficha-git"><div><h4>Worktree</h4>
      <p><code>${esc(worktree.branch)}</code></p><p class="fichas-nota">Origem ${esc(worktree.origem)} · ${esc(worktree.commit.slice(0, 8))}</p></div>
      ${preparo?.concluido || ficha.estado === 'preparoFalhou' ? '<button type="button" class="cfg-btn" data-ficha-acao="abrirPasta">Abrir pasta</button>' : ''}
      ${preparo?.comando ? `<p class="fichas-nota">Preparação <code>${esc(preparo.comando)}</code></p>` : ''}
      ${preparo?.saida ? `<details class="fichas-nota" data-preservar="preparo" ${ficha.estado === 'preparoFalhou' ? 'open' : ''}><summary>Saída da preparação</summary><pre>${esc(preparo.saida)}</pre></details>` : ''}</section>`;
  }

  function renderizarPr(pronta) {
    if (!ficha.worktree) return '';
    const { pr, checkout } = ficha;
    const anterior = pr ? `<p><a class="ficha-link" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">PR #${esc(pr.numero)} · ${esc(pr.repositorio)}</a></p>
      <p class="fichas-nota">CI no GitHub · ${esc(pr.consultadoEm ? (estadosCI[pr.ci] || '') : 'Aguardando consulta')}</p>
      <button type="button" class="cfg-btn" data-ficha-acao="consultarPr">Atualizar CI</button>` : '';
    const previa = pronta && previaPr?.revisao === checkout.head ? `<div class="ficha-previa-pr">
      <p><strong>${esc(previaPr.titulo)}</strong></p>
      <p class="fichas-nota">${esc(previaPr.repositorio)} · ${esc(previaPr.branch)} → ${esc(previaPr.base)}</p>
      <pre>${esc(previaPr.corpo)}</pre>
      <details><summary>Arquivos que vão para o PR</summary><ul>${previaPr.arquivos.map(nome => `<li><code>${esc(nome)}</code></li>`).join('')}</ul></details>
      <div class="ficha-acoes"><button type="button" class="cfg-btn-primary" data-ficha-acao="publicarPr">${pr ? 'Publicar revisão e atualizar PR' : 'Publicar branch e abrir PR em rascunho'}</button>
        <button type="button" class="cfg-btn" data-ficha-acao="fecharPrevia">Voltar</button></div></div>` : '';
    if (!pronta && !anterior && !['revisao', 'aceita'].includes(ficha.estado)) return '';
    const preparar = pronta && (!pr || pr.revisao !== checkout.head) && !previa;
    return `<section class="ficha-secao"><h4>Pull request</h4>${anterior}${previa}
      ${preparar ? `<button type="button" class="cfg-btn" data-ficha-acao="prepararPr">${pr ? 'Preparar atualização do PR' : 'Preparar PR em rascunho'}</button>` : ''}
      ${!pronta && !pr ? '<p class="fichas-nota">Crie um commit e execute a verificação nessa revisão para preparar o PR.</p>' : ''}</section>`;
  }

  function renderizarConsultas(assinatura = ficha.checkout.assinatura) {
    const consultas = ficha.consultas || [];
    const responsavel = ficha.tentativas.at(-1);
    if (!responsavel && !consultas.length) return '';
    const parecerPendente = consultas.some(c => c.estado === 'consultando');
    const podeConsultar = !parecerPendente && ['interrompida', 'revisao', 'aceita'].includes(ficha.estado);
    const podeAplicar = podeConsultar && ['revisao', 'aceita'].includes(ficha.estado) && agentes.some(a => a.id === responsavel?.agenteId && a.disponivel);
    const equipe = especialistas.filter(a => a.id !== responsavel?.agenteId);
    const historico = consultas.map(c => `<li>
      <strong>${esc(c.remetente)} → ${esc(c.agente)}</strong>
      <small class="ficha-metadata">${esc(c.motor)} · ${esc(new Date(c.inicio).toLocaleString())}${c.revisao ? ` · ${esc(c.revisao.slice(0, 8))}` : ''}
      ${podeConsultar && c.assinatura && c.assinatura !== assinatura ? ' · Antes das alterações atuais' : ''}</small>
      <p>${esc(c.pergunta)}</p>
      ${c.estado === 'consultando' ? '<p class="fichas-nota" role="status">Aguardando parecer…</p>' : `<details data-preservar="consulta-${esc(c.id)}" ${c === consultas.at(-1) ? 'open' : ''}>
        <summary>${c.estado === 'respondida' ? 'Parecer' : 'Consulta interrompida'}</summary><p>${esc(c.resposta)}</p>
        ${podeAplicar && c.assinatura === assinatura && c.estado === 'respondida' ? `<button type="button" class="cfg-btn" data-ficha-acao="aplicarParecer" data-consulta-id="${esc(c.id)}">Pedir ajuste a ${esc(responsavel.agente)}</button>` : ''}</details>`}</li>`).join('');
    const formulario = podeConsultar && equipe.some(a => a.disponivel) ? `<details class="ficha-consulta-form" data-preservar="pedir-parecer">
      <summary>Pedir parecer</summary>
      <label for="ficha-parecer-agente">Especialista</label>
      <select id="ficha-parecer-agente"><option value="" disabled ${rascunhoParecer.agenteId ? '' : 'selected'}>Selecione um especialista</option>${equipe.map(a =>
        `<option value="${esc(a.id)}" ${a.id === rascunhoParecer.agenteId ? 'selected' : ''} ${a.disponivel ? '' : 'disabled'}>${esc(`${a.nome} · ${a.motor}`)}</option>`).join('')}</select>
      <label for="ficha-parecer-pergunta">Pergunta ou ponto a revisar</label>
      <textarea id="ficha-parecer-pergunta" rows="2" maxlength="1600">${esc(rascunhoParecer.pergunta)}</textarea>
      <button type="button" class="cfg-btn" data-ficha-acao="pedirParecer">Enviar consulta</button></details>` : '';
    const nota = podeConsultar && !formulario ? '<p class="fichas-nota">Aguardando outro especialista disponível.</p>' : '';
    if (!historico && !formulario && !nota) return '';
    return `<section class="ficha-secao"><h4>Colaboração</h4>${historico ? `<ol class="ficha-consultas">${historico}</ol>` : ''}${formulario}${nota}</section>`;
  }

  function mostrarPrs(dados) {
    const raiz = detalhe.querySelector('[data-prs]');
    if (!raiz) return;
    const { assinatura, repositorio } = dados;
    raiz.hidden = !assinatura || !repositorio;
    if (raiz.hidden) return;
    const r = comparacaoPrs?.assinatura === assinatura && comparacaoPrs.repositorio === repositorio ? comparacaoPrs : null;
    raiz.dataset.consultado = String(Boolean(r));
    const resumo = r && (r.consultados ? (r.consultados === 1 ? '1 PR consultado' : r.consultados + ' PRs consultados')
      + (r.coincidencias.length ? '' : ' · Nenhum arquivo em comum nos resultados') : 'Nenhum outro PR disponível nesta consulta');
    const html = `<div class="ficha-revisao-topo">
      <span>GitHub · ${esc(repositorio)} → ${esc(ficha.worktree.origem)}</span>
      <button class="cfg-btn" data-ficha-acao="compararPrs" type="button">${r ? 'Atualizar PRs' : 'Comparar com PRs abertos'}</button>
    </div>
    ${erroPrs ? `<p class="rev-aviso">${esc(erroPrs)}</p>` : ''}
    ${!r ? '<small>Consulta de leitura com a CLI gh. Os arquivos são comparados neste computador.</small>'
      : `<small>${esc(resumo)} · ${esc(new Date(r.consultadoEm).toLocaleTimeString('pt-BR'))}</small>
      ${r.parcial ? '<p class="rev-aviso">Comparação parcial. Confira os demais arquivos e PRs no GitHub.</p>' : ''}
      ${r.coincidencias.map(pr => `<details open>
        <summary><strong>PR #${esc(pr.numero)}</strong> · ${pr.arquivos.length === 1 ? '1 arquivo em comum' : pr.arquivos.length + ' arquivos em comum'}</summary>
        <ul>${pr.arquivos.map(arquivo => `<li><code>${esc(arquivo)}</code></li>`).join('')}</ul>
        <a class="ficha-link" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">Abrir PR #${esc(pr.numero)} no GitHub ↗</a>
      </details>`).join('')}`}`;
    if (raiz.dataset.conteudo !== html) {
      raiz.dataset.conteudo = html;
      raiz.innerHTML = html;
    }
  }


  function renderizarDetalhe(dados = {}) {
    if (!ficha || modo !== 'ficha') return;
    const anterior = ficha.tentativas.at(-1);
    const prova = ficha.verificacao;
    const revisando = ficha.estado === 'revisao' || ficha.estado === 'aceita';
    const ativo = ['preparando', 'executando', 'verificando'].includes(ficha.estado) || ficha.consultas?.some(c => c.estado === 'consultando');
    const podeRetomar = ficha.estado === 'preparoFalhou' || dados.podeRetomar;
    const recuperada = ficha.recuperacoes?.at(-1);
    const prontaPr = revisando && prova?.situacao === 'aprovada' && prova.limpa && prova.revisao === ficha.checkout.head;
    const selecionado = detalhe.querySelector('#ficha-retomar-agente')?.value || '';
    const html = `<div class="ficha-estado" data-estado="${ficha.estado}">${rotulos[ficha.estado]}</div>
      <h3 class="ficha-pedido">${esc(ficha.pedido)}</h3>
      ${ficha.motivo ? `<p>${esc(ficha.motivo)}</p>` : ''}
      ${ficha.renovaEm && ficha.estado === 'interrompida' ? `<p class="fichas-nota">Renovação informada para ${esc(new Date(ficha.renovaEm).toLocaleString())}.</p>` : ''}
      ${anterior && !ativo ? `<div class="ficha-revisao-topo">
        <span>${esc(anterior.agente)} · <code>${esc((dados.commitAtual || ficha.checkout.head).slice(0, 8))}</code></span>
        <button type="button" class="cfg-btn" data-ficha-acao="atualizar">Atualizar comparação</button>
      </div><div data-revisao></div><section class="ficha-secao ficha-prs" data-prs aria-live="polite" hidden></section>` : ''}
      ${dados.recuperacao ? `<section class="ficha-secao">
        <h4>Retomar com as alterações locais</h4>
        <p>A comparação mostra a pasta atual em relação à origem da entrega. Confira também o que está no stage do Git.</p>
        <p class="fichas-nota">${dados.recuperacao.total === 1 ? '1 arquivo alterado' : dados.recuperacao.total + ' arquivos alterados'} ·
          Versão registrada <code>${esc(ficha.checkout.assinatura.slice(0, 8))}</code> → atual <code>${esc(dados.recuperacao.assinatura.slice(0, 8))}</code></p>
        <p class="fichas-nota">A confirmação só atualiza o registro da ficha. Os arquivos ficam intactos e você decide quando retomar.</p>
        <button type="button" class="cfg-btn" data-ficha-acao="confirmarRecuperacao">Confirmar versão atual</button>
      </section>` : ''}
      ${renderizarGit()}
      ${ficha.historicoPlano?.length ? `<section class="ficha-secao"><h4>Plano do Diretor</h4><ol>${ficha.historicoPlano.map(s=>`<li>${esc(s)}</li>`).join('')}</ol></section>` : ''}
      ${recuperada ? `<p class="fichas-nota">Última recuperação confirmada em ${esc(new Date(recuperada.em).toLocaleString('pt-BR'))} ·
        <code>${esc(recuperada.anterior.slice(0,8))}</code> → <code>${esc(recuperada.atual.slice(0,8))}</code></p>` : ''}
      <section class="ficha-secao"><h4>Critérios de aceite</h4><ul>${ficha.criterios.map(c => `<li>${esc(c)}</li>`).join('')}</ul></section>
      ${ficha.agendamento ? `<section class="ficha-secao"><h4>Agendamento</h4>
        <p>${esc(new Date(ficha.agendamento.para).toLocaleString())}</p>
        <p class="fichas-nota">${esc(`${ficha.agendamento.agente} · ${ficha.agendamento.motor}`)}</p></section>` : ''}
      ${ficha.tentativas.length ? `<section class="ficha-secao"><h4>Histórico da entrega</h4><ol>${ficha.tentativas.map(t => `<li class="ficha-tentativa">
        <strong>${esc(t.agente)}</strong> <span class="fichas-nota">· ${esc(t.motor)} · ${resultados[t.resultado]}</span>
        <small class="ficha-metadata">${esc(new Date(t.inicio).toLocaleString())}</small>
        ${t.resumo || t.ultimaAcao ? `<details ${t === anterior ? 'open' : ''}><summary>Resumo da tentativa</summary><p>${esc(t.resumo)}</p>
        ${t.ultimaAcao ? `<p class="fichas-nota"><code>${esc(t.ultimaAcao)}</code></p>` : ''}</details>` : ''}</li>`).join('')}</ol></section>
      <section class="ficha-secao"><h4>Alterações registradas</h4>
        <p class="fichas-nota">${esc(ficha.checkout.branch)} · ${esc(ficha.checkout.head.slice(0, 8))}</p>
        ${ficha.arquivos.length ? `<ul>${ficha.arquivos.map(c => `<li><code>${esc(c)}</code>${arquivoDeTeste.test(c) ? ' <small class="ficha-revisar-arquivo">· Revisar verificação</small>' : ''}</li>`).join('')}</ul>` : '<p class="fichas-nota">Nenhuma alteração registrada.</p>'}
      </section>` : ''}
      ${renderizarConsultas(dados.assinatura || undefined)}
      <section class="ficha-secao"><h4>Verificação</h4><p><code>${esc(ficha.comando)}</code></p>
        ${prova ? `<p class="ficha-verificacao" data-verificacao="${prova.situacao}"><strong>${provas[prova.situacao]}</strong>${prova.codigo == null ? '' : ` · código de saída ${prova.codigo}`} <span class="fichas-nota">· ${esc(new Date(prova.em).toLocaleString())}</span></p>
          ${prova.revisao ? `<p class="ficha-metadata">Revisão <code>${esc(prova.revisao.slice(0, 8))}</code>${prova.limpa ? '' : ' · com alterações locais'}</p>` : ''}
          ${prova.saida ? `<details data-preservar="saida" ${prova.situacao === 'falhou' ? 'open' : ''}><summary>Saída do comando</summary><pre>${esc(prova.saida)}</pre></details>` : ''}`
        : `<p class="fichas-nota">${ficha.estado === 'verificando' ? 'Executando o comando de verificação.' : 'Aguardando execução da verificação.'}</p>`}
      </section>
      ${renderizarPr(prontaPr)}
      <div class="ficha-acoes">
        ${ficha.estado === 'agendada' ? '<button type="button" class="cfg-btn" data-ficha-acao="cancelarAgendamento">Cancelar agendamento</button>' : ''}
        ${podeRetomar ? `<select id="ficha-retomar-agente" aria-label="Agente para continuar">${opcoesAgentes(selecionado, anterior?.agenteId)}</select>
          ${ficha.estado === 'preparoFalhou' ? '<button type="button" class="cfg-btn-primary" data-ficha-acao="repetirPreparo">Repetir preparação</button>' : '<button type="button" class="cfg-btn-primary" data-ficha-acao="retomar">Retomar entrega</button>'}` : ''}
        ${revisando && dados.podeCriarCommit ? '<button type="button" class="cfg-btn" data-ficha-acao="criarCommit">Criar commit local</button>' : ''}
        ${revisando ? `<button type="button" class="cfg-btn" data-ficha-acao="verificar">${ticket ? 'Confirmar execução' : prova ? 'Verificar novamente' : 'Executar verificação'}</button>` : ''}
        ${ficha.estado === 'aceita' && memorizar ? '<button type="button" class="cfg-btn" data-ficha-acao="memorizar">Preparar memória do projeto</button>' : ''}
        ${ficha.estado === 'revisao' && prova?.situacao === 'aprovada' ? '<button type="button" class="cfg-btn-primary" data-ficha-acao="aceitar">Aceitar entrega</button>' : ''}
        ${ativo ? '<button type="button" class="cfg-btn" data-ficha-acao="cancelar">Interromper</button>' : ''}
      </div>`;
    if (detalhe.dataset.conteudo !== html) {
      const abertos = [...detalhe.querySelectorAll('details[open][data-preservar]')].map(el => el.dataset.preservar);
      const anterior = document.activeElement;
      const campo = detalhe.contains(anterior) && ['ficha-parecer-agente', 'ficha-parecer-pergunta'].includes(anterior.id) ? anterior : null;
      detalhe.dataset.conteudo = html;
      detalhe.innerHTML = html;
      for (const el of detalhe.querySelectorAll('details[data-preservar]')) el.open ||= abertos.includes(el.dataset.preservar);
      if (campo) {
        const atual = detalhe.querySelector(`#${campo.id}`);
        atual?.focus({ preventScroll: true });
        if (campo instanceof HTMLTextAreaElement) atual?.setSelectionRange(campo.selectionStart, campo.selectionEnd);
      }
    }
    mostrarPrs(dados);
    const raiz = detalhe.querySelector('[data-revisao]');
    if (raiz) {
      const { diff, aviso, conflitos, assinatura } = dados;
      const id = ficha.id;
      desenharRevisao(raiz, {
        diff, aviso, conflitos, assinatura, abrirFicha, fichas, comentarios: ficha.comentarios, ocupado: pendentes.has('alterar'),
        revisor: Boolean(revisando && assinatura && anterior),
        gravar: comentario => solicitar('comentar', { id, assinatura, comentario }),
        ajustar: comentarioId => solicitar('ajustar', { id, assinatura, comentarioId })
      });
    }
    atualizarBotoes();
  }

  function atualizarBotoes() {
    const ocupado = confirmando || pendentes.has('alterar');
    ocuparRevisao(detalhe.querySelector('[data-revisao]'), ocupado);
    $('ficha-iniciar').disabled = ocupado || !$('ficha-agente').value;
    $('ficha-nova').disabled = ocupado;
    for (const botao of detalhe.querySelectorAll('[data-ficha-acao]')) {
      if (botao.dataset.fichaAcao === 'compararPrs') {
        botao.disabled = ocupado;
        botao.textContent = pendentes.get('alterar')?.acao === 'compararPrs' ? 'Consultando GitHub…'
          : botao.closest('[data-prs]').dataset.consultado === 'true' ? 'Atualizar PRs' : 'Comparar com PRs abertos';
        continue;
      }
      if (botao.dataset.fichaAcao === 'atualizar') {
        botao.disabled = ocupado || pendentes.has('abrir');
        botao.textContent = pendentes.has('abrir') ? 'Atualizando…' : 'Atualizar comparação';
        continue;
      }
      botao.disabled = ocupado || (['retomar', 'repetirPreparo'].includes(botao.dataset.fichaAcao) && !detalhe.querySelector('#ficha-retomar-agente')?.value);
      if (botao.dataset.fichaAcao === 'pedirParecer') {
        botao.disabled ||= !especialistas.some(a => a.id === rascunhoParecer.agenteId && a.disponivel) || !rascunhoParecer.pergunta.trim();
      }
    }
  }

  function atualizarAgendamento() {
    $('ficha-agendamento').hidden = !agendando();
    $('ficha-horario').required = agendando();
    $('ficha-iniciar').textContent = agendando() ? 'Agendar ficha' : 'Criar e iniciar';
    agentesFormulario();
  }

  function mudar(modoNovo) {
    modo = modoNovo;
    form.hidden = modo !== 'nova';
    detalhe.hidden = modo === 'nova';
    feedback();
  }

  let revisaoLocal=0;
  function exibirNotasLocais(projeto) {
    const vez=++revisaoLocal;
    const painel=$('ficha-notas-linha');
    painel.hidden=true; painel.querySelector('div').replaceChildren();
    if (!projeto) return;
    consultarLocal(projeto,'pendencias').then(({notas})=>{
      if (vez!==revisaoLocal || projeto!==projetoId || !notas.length) return;
      painel.hidden=false;
      painel.open=notas.length<=3;
      painel.querySelector('summary').textContent=(notas.length===1?'1 comentário de inspeção em aberto':notas.length+' comentários de inspeção em aberto')+' · revisar antes de iniciar';
      const lista=painel.querySelector('div');
      lista.replaceChildren(elemento('p','Veja a versão em Arquivos. Os comentários não são enviados à IA.'));
      for (const n of notas) lista.append(elemento('strong',n.caminho+' · linha '+n.linha+' · '+n.autor),elemento('p',n.texto));
    }).catch(()=>{});
  }
  function nova(dados = {}) {
    exibirNotasLocais(projetoId);
    fichaId = '';
    ficha = null;
    ticket = '';
    previaPr = null;
    rascunhoParecer = { agenteId: '', pergunta: '' };
    mudar('nova');
    detalhe.replaceChildren();
    detalhe.dataset.conteudo = '';
    form.reset();
    $('plano-diretor').open=false;
    form.querySelector('.ficha-preparo-form').open = false;
    const p = projetoAtivo();
    const rapida = Boolean(dados.isolada);
    reserva=dados.reserva;
    $('ficha-momento').disabled=$('ficha-agente').disabled=!!reserva;
    $('ficha-reserva').hidden=!reserva;
    $('ficha-reserva').textContent=reserva ? 'Reserva da equipe · '+dados.arquivos.join(', ')+'. A reserva será conferida ao iniciar e liberada ao aceitar ou cancelar a entrega.' : '';
    if (dados.delegada) $('ficha-reserva').textContent+=' Pedido recebido de outro participante. Revise as instruções antes de iniciar no seu computador.';
    comparacaoPrs = null;
    erroPrs = '';
    preferido = dados.agenteId || '';
    $('ficha-agente').value = '';
    $('ficha-titulo').textContent = rapida ? 'Tarefa isolada' : 'Nova ficha de entrega';
    $('ficha-isolamento').textContent = p?.gitInfo?.commits?.length
      ? 'Uma pasta e uma branch próprias a partir do último commit de ' + p.gitInfo.branch + '. Edições locais ficam na pasta principal.'
      : 'O isolamento exige uma branch com pelo menos um commit na raiz do projeto. Sem isso, use o terminal na pasta principal e execute uma tarefa por vez.';
    $('ficha-comando').value = p?.comandoPosEntrega || (rapida ? 'git diff --check HEAD' : '');
    explicarComando();
    $('ficha-pedido').value = dados.pedido || '';
    if (rapida) $('ficha-criterios').value = 'Atender ao pedido, preservar o restante do projeto e indicar como validar a mudança.';
    if (reserva) $('ficha-criterios').value=dados.arquivos.map(a=>'Edite somente os arquivos reservados. Caminho autorizado '+JSON.stringify(a)).join('\n');
    $('ficha-agente').dataset.opcoes = '';
    atualizarAgendamento();
    renderizarLista();
    if (preferido && !$('ficha-agente').value) feedback('O agente escolhido está indisponível. Selecione outro responsável ou agende para mais tarde.');
    $('ficha-pedido').focus();
  }

  function abrirFicha(id) {
    if (pendentes.has('alterar')) return;
    fichaId = id;
    comparacaoPrs = null;
    erroPrs = '';
    ficha = null;
    ticket = '';
    previaPr = null;
    rascunhoParecer = { agenteId: '', pergunta: '' };
    mudar('ficha');
    detalhe.innerHTML = '<p class="fichas-nota">Carregando a ficha…</p>';
    detalhe.dataset.conteudo = '';
    renderizarLista();
    solicitar('abrir', { id });
  }

  function limparPedidos() {
    for (const pedido of pendentes.values()) clearTimeout(pedido.timer);
    pendentes.clear();
  }

  function abrirDialog(id = '', dados) {
    const p = projetoAtivo();
    if (!p?.pastaValida || dialog.open) return;
    focoAnterior = document.activeElement;
    atalho = dados;
    projetoId = p.id;
    fichaId = id;
    ficha = null;
    fichas = [];
    agentes = [];
    especialistas = [];
    ticket = '';
    previaPr = null;
    mudar('carregando');
    detalhe.innerHTML = '<p class="fichas-nota">Carregando as entregas…</p>';
    detalhe.dataset.conteudo = '';
    $('fichas-projeto').textContent = p.nome;
    renderizarLista();
    dialog.showModal();
    solicitar('listar');
  }
  $('btn-fichas-entrega').onclick = () => abrirDialog();
  $('fichas-fechar').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    limparPedidos();
    (focoAnterior?.isConnected ? focoAnterior : $('btn-fichas-entrega')).focus();
  });
  $('ficha-nova').onclick = () => nova();
  $('ficha-agente').onchange = () => { preferido = $('ficha-agente').value; atualizarBotoes(); };
  $('ficha-momento').onchange = atualizarAgendamento;
  $('fichas-lista').onclick = e => {
    const botao = e.target.closest('[data-ficha-id]');
    if (botao) abrirFicha(botao.dataset.fichaId);
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (confirmando || pendentes.has('alterar')) return;
    const pedido = {
      pedido: $('ficha-pedido').value, criterios: $('ficha-criterios').value.split('\n').map(c => c.trim()).filter(Boolean),
      comando: $('ficha-comando').value, agenteId: $('ficha-agente').value,
      colaboracao: $('ficha-colaboracao').checked, ...plano.opcoes(),
      preparo: { comando: $('ficha-setup').value, arquivosLocais: $('ficha-locais').value.split('\n').map(linha => linha.trim()).filter(Boolean) }
    };
    if (reserva || (!agendando() && coordenacao?.aplicavel(projetoId))) {
      const vinculo=reserva, projeto=projetoId;
      confirmando=true;
      atualizarBotoes();
      feedback('Conferindo a reserva com a equipe…');
      try {
        if (vinculo) await coordenacao.confirmar(vinculo,projeto,pedido);
        else await coordenacao.conferirPedido(projeto,pedido);
        if (dialog.open && modo==='nova' && vinculo===reserva && projeto===projetoId &&
            $('ficha-pedido').value===pedido.pedido && $('ficha-agente').value===pedido.agenteId && !agendando()) {
          coordenacao.associar(vinculo,solicitar('iniciar',{pedido}));
        }
      } catch (e) { if (dialog.open && vinculo===reserva) feedback(e.message); }
      finally { confirmando=false; atualizarBotoes(); }
      return;
    }
    if (agendando()) {
      const para = new Date($('ficha-horario').value).getTime();
      if (!(para > Date.now())) {
        feedback('Escolha uma data e hora futuras.');
        $('ficha-horario').focus();
        return;
      }
      solicitar('agendar', { pedido, para });
    } else solicitar('iniciar', { pedido });
  };
  detalhe.onchange = e => {
    if (e.target.id === 'ficha-parecer-agente') rascunhoParecer.agenteId = e.target.value;
    atualizarBotoes();
  };
  detalhe.oninput = e => {
    if (e.target.id !== 'ficha-parecer-pergunta') return;
    rascunhoParecer.pergunta = e.target.value;
    atualizarBotoes();
  };
  detalhe.onclick = e => {
    const botao = e.target.closest('[data-ficha-acao]');
    const acao = botao?.dataset.fichaAcao;
    if (!acao || !fichaId) return;
    if (acao === 'memorizar' && ultimo?.ficha?.estado === 'aceita' && ultimo.ficha.projetoId === projetoAtivo()?.id) {
      const ficha = ultimo.ficha;
      dialog.close();
      memorizar(ficha);
      return;
    }
    if (acao === 'compararPrs') {
      comparacaoPrs = null;
      erroPrs = '';
      mostrarPrs(ultimo);
      solicitar('compararPrs', { id: fichaId, assinatura: ultimo.assinatura, repositorio: ultimo.repositorio });
      return;
    }
    if (acao === 'atualizar') {
      feedback();
      solicitar('abrir', { id: fichaId });
      return;
    }
    const dados = { id: fichaId };
    if (acao === 'confirmarRecuperacao') {
      dados.anterior = ficha.checkout.assinatura;
      dados.assinatura = ultimo.recuperacao.assinatura;
    }
    if (acao === 'criarCommit') dados.assinatura = ultimo.assinatura;
    if (['retomar', 'repetirPreparo'].includes(acao)) dados.agenteId = detalhe.querySelector('#ficha-retomar-agente').value;
    if (acao === 'pedirParecer') dados.consulta = { ...rascunhoParecer };
    if (acao === 'aplicarParecer') dados.consultaId = botao.dataset.consultaId;
    if (acao === 'fecharPrevia') { previaPr = null; renderizarDetalhe(ultimo); return; }
    if (acao === 'publicarPr') dados.previaId = previaPr?.id;
    if (acao === 'verificar' && ticket) {
      dados.approvalId = ticket;
      ticket = '';
    }
    solicitar(acao, dados);
  };

  function receber(m) {
    if (!dialog.open || m.projetoId !== projetoId) return;
    if (m.t === 'fichaEntregaAlterada') {
      const lista = pendentes.get('listar');
      if (lista) lista.recarregar = true;
      else solicitar('listar');
      if (m.id === fichaId) {
        const aberta = pendentes.get('abrir');
        if (aberta?.id === fichaId) aberta.recarregar = true;
        else solicitar('abrir', { id: fichaId });
      }
      return;
    }
    const registro = [...pendentes].find(([, p]) => p.requestId === m.requestId);
    if (!registro) return;
    const [canal, pedido] = registro;
    clearTimeout(pedido.timer);
    pendentes.delete(canal);
    atualizarBotoes();
    if (canal === 'abrir' && pedido.id !== fichaId) return;
    if (pedido.recarregar) queueMicrotask(() => {
      if (dialog.open && m.projetoId === projetoId && (canal !== 'abrir' || pedido.id === fichaId)) {
        solicitar(canal, canal === 'abrir' ? { id: fichaId } : {});
      }
    });
    if (!m.ok) {
      if (pedido.acao === 'compararPrs') {
        erroPrs = m.erro;
        mostrarPrs(ultimo);
      } else feedback(m.erro);
      if (canal === 'alterar' && fichaId) solicitar('abrir', { id: fichaId });
      return;
    }
    if (m.agentes) agentes = m.agentes;
    if (typeof m.aprovacao==='boolean') aprovacao=m.aprovacao;
    if (m.especialistas) especialistas = m.especialistas;
    if (canal === 'listar') {
      fichas = m.fichas;
      renderizarLista();
      if (modo === 'carregando') {
        if (atalho) nova(atalho);
        else if (fichaId || fichas.length) abrirFicha(fichaId || fichas[0].id);
        else nova();
      }
      else if (modo === 'nova') agentesFormulario();
      return;
    }
    if (m.comparacaoPrs && pedido.id === fichaId) {
      erroPrs = '';
      comparacaoPrs = m.comparacaoPrs;
      mostrarPrs(ultimo);
      return;
    }
    if (m.approvalId) {
      ticket = m.approvalId;
      feedback(`Confirme a execução de ${ficha.comando} nesta pasta.`);
      renderizarDetalhe(ultimo);
      return;
    }
    if (m.previaPr) {
      previaPr = m.previaPr;
      renderizarDetalhe(ultimo);
      return;
    }
    if (m.acao === 'publicarPr') previaPr = null;
    if (m.acao === 'pedirParecer') rascunhoParecer = { agenteId: '', pergunta: '' };
    if (['criarCommit', 'ajustar', 'aplicarParecer', 'aceitar', 'retomar'].includes(m.acao)) ticket = '';
    // Espere a prévia completa para manter a comparação aberta ao salvar uma nota.
    if (m.ficha && m.acao !== 'comentar') {
      if (ficha?.id === m.ficha.id && ficha.atualizadoEm > m.ficha.atualizadoEm) return;
      if (ultimo?.assinatura && ultimo.assinatura !== m.assinatura) {
        ticket = '';
        erroPrs = '';
        comparacaoPrs = null;
      }
      const mudou = fichaId !== m.ficha.id;
      fichaId = m.ficha.id;
      ficha = m.ficha;
      if (mudou || modo !== 'ficha') mudar('ficha');
      ultimo = m;
      renderizarDetalhe(m);
      renderizarLista();
    }
    if (canal === 'alterar') {
      solicitar('listar');
      if (fichaId) solicitar('abrir', { id: fichaId });
    }
  }

  setInterval(() => {
    if (!document.hidden && dialog.open && fichaId && !['cancelada', 'agendada'].includes(ficha?.estado)
        && !pendentes.size && !detalhe.querySelector('.rev-editor')) solicitar('abrir', { id: fichaId });
  }, 15000);
  return {
    receber,
    abrirDaCidade: abrirDialog,
    isolar: dados => abrirDialog('', { ...dados, isolada: true }),
    sincronizar(p) {
      $('btn-fichas-entrega').disabled = !p?.pastaValida;
      if (dialog.open && projetoId !== p?.id) dialog.close();
    },
    desconectar() {
      limparPedidos();
      if (dialog.open) feedback('A conexão com o Ayllu foi interrompida.');
      atualizarBotoes();
    },
    reconectar() {
      if (!dialog.open) return;
      feedback();
      solicitar('listar');
      if (fichaId) solicitar('abrir', { id: fichaId });
    }
  };
}
