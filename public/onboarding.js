import { aiIcon } from './ai-icons.js';
export function criarOnboarding({ apresentarConta, $, enviar, usaTerminal, vincularSeletorPasta, conectarCli, focarProjeto }) {
  const modal = $('modal-onboarding');
  const form = $('onboarding-form');
  const erro = $('onboarding-erro');
  const caminho = $('onboarding-pasta');
  const nome = $('onboarding-nome');
  const seletor = $('onboarding-cli-id');
  const status = $('onboarding-cli-status');
  const texto = $('onboarding-texto');
  const pergunta = $('onboarding-pergunta');
  const avancar = $('onboarding-avancar');
  const pular = $('onboarding-pular');
  const pularCli = $('onboarding-pular-cli');
  const etapas = ['projeto', 'cli', 'pedido'];
  const titulos = ['Abra seu projeto', 'Conecte uma IA', 'Projeto pronto'];
  let inicializado = false;
  let nomeEditado = false;
  let etapa = 0;
  let projetoId = '';
  let ctx = { projetos: [], clis: [], contas: [] };
  let pendente = '';
  let escaneando = false;
  let cliEmTeste;
  let testeId = 0;

  vincularSeletorPasta('onboarding-escolher', 'onboarding-pasta', 'onboarding-erro');
  caminho.addEventListener('input', () => {
    if (!nomeEditado) {
      const pasta = caminho.value.trim().replace(/[\\/]+$/, '').split(/[\\/]/).pop();
      nome.value = pasta.slice(0, nome.maxLength);
    }
    renderizar();
  });
  nome.addEventListener('input', () => {
    nomeEditado = !!nome.value.trim();
    erro.textContent = '';
    renderizar();
  });

  function perguntaAtual() {
    return etapa === 2 && !pergunta.hidden && pergunta.open ? texto.value.trim() : '';
  }

  function renderizar() {
    const projeto = ctx.projetos.find(p => p.id === projetoId);
    const usarProjeto = $('onboarding-usar-projeto');
    usarProjeto.hidden = !projeto?.pastaValida;
    $('onboarding-retomar').textContent = projeto ? `Continuar com ${projeto.nome}` : '';
    $('onboarding-pasta-label').textContent = usarProjeto.hidden ? 'Pasta do projeto' : 'Outra pasta';
    usarProjeto.disabled = Boolean(pendente);
    nome.required = caminho.required = etapa === 0;
    $('onboarding-voltar').hidden = etapa === 0;
    $('onboarding-voltar').disabled = Boolean(pendente);
    pularCli.hidden = etapa !== 1 || ctx.iaConectada;
    pularCli.disabled = Boolean(pendente && pendente !== 'testar');
    $('onboarding-title').textContent = etapa === 1 && ctx.iaConectada ? 'IA conectada' : titulos[etapa];
    $('onboarding-progresso').textContent = `Passo ${etapa + 1} de ${etapas.length}`;
    $('onboarding-barra').value = etapa + 1;
    etapas.forEach((id, i) => { $(`onboarding-${id}`).hidden = i !== etapa; });

    if (etapa === 1) {
      const anterior = seletor.value;
      const instaladas = ctx.clis.filter(cli => cli.instalado);
      const opcoes = instaladas.map(cli => new Option(cli.nome, cli.id));
      if (!instaladas.length) opcoes.unshift(new Option('Nenhuma IA encontrada', ''));
      seletor.replaceChildren(...opcoes);
      seletor.value = (instaladas.find(cli => cli.id === anterior) || instaladas[0])?.id || '';
      $('onboarding-marca').innerHTML = seletor.value ? aiIcon(seletor.value) : '';
      $('onboarding-cli-escolha').hidden = $('onboarding-cli-ajuda').hidden = ctx.iaConectada;
      seletor.disabled = Boolean(pendente) || !instaladas.length;
      $('onboarding-scan').disabled = Boolean(pendente) || escaneando;
      const conectadas = ctx.contas.filter(c => c.pronta).map(c => c.nome);
      const mensagem = ctx.iaConectada ? conectadas.join(', ')
        : escaneando ? 'Procurando no computador…'
        : pendente ? 'Verificando conexão…'
        : instaladas.length ? 'Se precisar entrar na sua conta, faça login pelo terminal.'
        : 'Se você acabou de instalar uma CLI, busque de novo.';
      if (status.textContent !== mensagem) status.textContent = mensagem;
    }

    $('onboarding-atual').textContent = projeto?.nome || '';
    $('onboarding-local').textContent = projeto?.pasta || '';
    pergunta.hidden = usaTerminal || !ctx.iaConectada || !projeto?.agentes?.length;
    $('onboarding-pedido-ajuda').textContent = usaTerminal
      ? 'Selecione o Diretor ou um especialista na lateral e abra o terminal dele. Você pode conectar uma CLI em Configurações.'
      : !ctx.iaConectada
      ? 'Você já pode explorar o projeto. Para conversar com a equipe, conecte uma IA em Configurações.'
      : pergunta.hidden ? 'Adicione agentes em Configurações para começar a conversar.'
      : 'Tire dúvidas aqui. Para analisar arquivos, abra o projeto e escolha “Delegar tarefa”.';
    const enviarPergunta = Boolean(perguntaAtual());
    avancar.hidden = etapa === 1 && !ctx.iaConectada && !seletor.value;
    pularCli.classList.toggle('cfg-btn-primary', avancar.hidden);
    avancar.textContent = etapa === 0 ? 'Continuar'
      : etapa === 1 ? (ctx.iaConectada ? 'Continuar' : 'Testar e conectar')
      : enviarPergunta ? 'Enviar pergunta' : 'Abrir projeto';
    avancar.disabled = Boolean(pendente) || avancar.hidden ||
      (etapa === 0 && (!nome.value.trim() || !caminho.value.trim()));
    pular.hidden = etapa === 2 && !enviarPergunta;
    pular.disabled = Boolean(pendente && pendente !== 'testar');
    pular.textContent = etapa === 2 ? 'Abrir sem enviar' : 'Pular guia';
  }

  function mudarEtapa(nova) {
    etapa = nova;
    erro.textContent = '';
    renderizar();
    $('onboarding-title').focus();
  }

  function abrir(retomar = false) {
    if (modal.open) return;
    form.reset();
    pergunta.open = false;
    nomeEditado = false;
    const ativo = ctx.projetos.find(p => p.id === ctx.projetoAtivoId && p.pastaValida);
    projetoId = ativo?.id || '';
    mudarEtapa(retomar && ativo ? (ctx.iaConectada ? 2 : 1) : 0);
    modal.showModal();
    $('onboarding-title').focus();
  }

  function pedir(acao, dados) {
    erro.textContent = '';
    if (!enviar(dados)) {
      erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
      return false;
    }
    pendente = acao;
    renderizar();
    return true;
  }

  function pularOnboarding() {
    if (!pendente || pendente === 'testar') pedir('pular', { t: 'pularOnboarding' });
  }

  modal.addEventListener('cancel', e => {
    e.preventDefault();
    pularOnboarding();
  });
  pular.addEventListener('click', pularOnboarding);
  $('onboarding-voltar').addEventListener('click', () => mudarEtapa(etapa - 1));
  $('onboarding-usar-projeto').addEventListener('click', () => {
    mudarEtapa(1);
  });
  $('onboarding-pular-cli').addEventListener('click', () => {
    pendente = '';
    mudarEtapa(2);
  });
  $('onboarding-scan').addEventListener('click', () => {
    erro.textContent = '';
    escaneando = enviar({ t: 'escanearClis' });
    if (!escaneando) erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
    renderizar();
  });
  form.querySelectorAll('[data-pedido]').forEach(btn => {
    btn.addEventListener('click', () => {
      texto.value = btn.dataset.pedido;
      erro.textContent = '';
      renderizar();
      texto.focus();
    });
  });
  texto.addEventListener('input', () => {
    erro.textContent = '';
    renderizar();
  });
  pergunta.addEventListener('toggle', () => {
    erro.textContent = '';
    renderizar();
  });
  seletor.addEventListener('change', renderizar);

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (avancar.disabled) return;
    if (etapa === 0) {
      pedir('projeto', {
        t: 'criarProjetoLote', onboarding: true, nome: nome.value.trim(), pasta: caminho.value.trim(),
        abrirExistente: true, criarPasta: $('onboarding-criar-pasta').checked
      });
    } else if (etapa === 1 && ctx.iaConectada) {
      mudarEtapa(2);
    } else if (etapa === 1) {
      cliEmTeste = ctx.clis.find(cli => cli.id === seletor.value && cli.instalado);
      if (cliEmTeste) pedir('testar', {
        t: 'testarConta', onboarding: true,
        conta: { id: `onboarding-${++testeId}`, adapter: 'cli', comando: cliEmTeste.comando }
      });
    } else if (!perguntaAtual()) {
      pularOnboarding();
    } else if (/^\/model(?:\s|$)/i.test(perguntaAtual())) {
      erro.textContent = 'Abra o projeto e use /model no Terminal da CLI.';
      texto.focus();
    } else {
      pedir('pedido', {
        t: 'comando', onboarding: true, projetoId, texto: perguntaAtual(), modo: 'chat'
      });
    }
  });

  function atualizar(snapshot) {
    ctx = snapshot;
    if (!inicializado) {
      inicializado = true;
      if (ctx.estado === 'pendente' || (ctx.estado === null && !ctx.projetos.length && !ctx.contas.length)) {
        const abertura = $('abertura');
        const iniciar = (daAbertura = false) => {
          const prosseguir = () => abrir(ctx.estado === 'pendente');
          if (apresentarConta && ctx.estado == null && !ctx.projetos.length) apresentarConta(prosseguir, { daAbertura });
          else prosseguir();
        };
        if (abertura.open) abertura.addEventListener('close', () => iniciar(true), { once: true });
        else iniciar(false);
      }
    }
    if (modal.open) renderizar();
  }

  function receber(m) {
    if (m.t === 'clisEscaneadas') {
      escaneando = false;
      if (modal.open) renderizar();
      return false;
    }
    const acao = {
      projetoCriado: 'projeto', resultadoTesteConta: 'testar', contasIaAtualizadas: 'conectar',
      onboardingPedido: 'pedido', onboardingPulado: 'pular'
    }[m.t];
    if (!acao || (!m.onboarding && acao !== 'pedido' && acao !== 'pular')) return false;
    if (!modal.open || pendente !== acao) return true;
    if (acao === 'testar' && m.id !== `onboarding-${testeId}`) return true;
    pendente = '';
    if (!m.ok) {
      erro.textContent = m.erro || m.detalhe || 'Não foi possível avançar. Tente novamente.';
    } else if (acao === 'projeto') {
      if (projetoId !== m.projetoId) {
        pergunta.open = false;
        texto.value = '';
      }
      projetoId = m.projetoId;
      caminho.value = nome.value = '';
      nomeEditado = false;
      $('onboarding-criar-pasta').checked = false;
      focarProjeto(projetoId);
      mudarEtapa(1);
    } else if (acao === 'testar') {
      if (conectarCli(cliEmTeste)) pendente = 'conectar';
      else erro.textContent = 'Não foi possível salvar a conexão. Tente novamente.';
    } else if (acao === 'conectar') {
      mudarEtapa(2);
    } else {
      modal.close();
      if (etapa === 2 && projetoId) focarProjeto(projetoId, acao === 'pedido');
    }
    if (modal.open) renderizar();
    return true;
  }

  function desconectar() {
    if (!modal.open || (!pendente && !escaneando)) return;
    pendente = '';
    escaneando = false;
    erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
    renderizar();
  }

  return { abrir, atualizar, receber, desconectar };
}
