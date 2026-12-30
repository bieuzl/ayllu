// Retratos representativos da função. A sala nunca solicita a aparência ou o nome do agente local.
import { gerarRetratoDataURL } from './world.js';
import { icone } from './icons.js';
import { agruparAtividade } from './shared-activity.js';

const retratos = {
  diretor: { pele:'#e0ac82', cabelo:'#1f1b18', camisa:'#1d4ed8', acessorio:'gravata' },
  frontend: { pele:'#c6865c', cabelo:'#1a1718', camisa:'#0284c7', estilo:1, acessorio:'headset' },
  backend: { pele:'#8d5534', cabelo:'#181516', camisa:'#2563eb', acessorio:'oculos' },
  qa: { pele:'#f6d2b8', cabelo:'#d49b38', camisa:'#16a34a', estilo:2, acessorio:'oculos' },
  design: { cabelo:'#b4532a', camisa:'#db2777', estilo:2, acessorio:'oculos' },
  prompt: { pele:'#f6d2b8', cabelo:'#6e3b23', camisa:'#c77d28', estilo:2, acessorio:'oculos' },
  integracao: { pele:'#e0ac82', camisa:'#e11d48', estilo:1, acessorio:'headset' },
  release: { pele:'#9c623e', cabelo:'#1a1718', camisa:'#ea580c', estilo:3, acessorio:'headset' },
  agente: { camisa:'#348e83', estilo:1 }
};

// Uma pessoa com vários agentes não deve ocupar todas as posições da prévia.
export function retratoEquipe(funcao) {
  return gerarRetratoDataURL('sala-' + funcao, retratos[funcao]);
}

export function agentesRemotos({ membros, eventos, usuarioId, semSinal }) {
  if (!usuarioId) return [];
  const pessoas = new Map(membros.map(m => [m.id, m]));
  if (!pessoas.has(usuarioId)) return [];
  const atuais = [...agruparAtividade(eventos).values()].map(h => h.at(-1))
    .filter(e => e.autor !== usuarioId && pessoas.has(e.autor))
    .sort((a,b) => b.em - a.em);
  const vistos = new Set(), primeiros = [], outros = [];
  for (const e of atuais) {
    const pessoa = pessoas.get(e.autor);
    const estado = semSinal ? 'semSinal' : !pessoa.online ? 'ausente' : e.estado;
    const item = { nome:pessoa.nome, funcao:e.funcao, estado, rotulo:e.rotulo || '' };
    (vistos.has(e.autor) ? outros : primeiros).push(item);
    vistos.add(e.autor);
  }
  return primeiros.concat(outros);
}

export function criarMapaEquipe({ abrir, t }) {
  const funcoes = { diretor:t('Diretor','Director'), frontend:'Frontend', backend:'Backend', qa:'QA',
    design:'Design', prompt:'Prompt', integracao:t('Integração','Integration'), release:'Release', agente:t('Agente','Agent') };
  const estados = { disponivel:t('Disponível','Available'), executando:t('Em execução','Running'),
    aguardando:t('Aguardando','Waiting'), concluido:t('Concluiu','Completed'), erro:t('Erro','Error'),
    pausado:t('Em pausa','Paused'), ausente:t('Ausente','Away'), semSinal:t('Sem sinal','Offline') };

  const faixa = document.createElement('div');
  faixa.id = 'mapa-equipe';
  faixa.hidden = true;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.id = 'mapa-equipe-abrir';
  botao.setAttribute('aria-haspopup','dialog');
  botao.setAttribute('aria-controls','equipe');
  botao.onclick = () => abrir();
  faixa.append(botao);
  document.getElementById('palco').append(faixa);

  let assinatura;
  function limpar() {
    if (faixa.hidden) return;
    faixa.hidden = true;
    assinatura = null;
    botao.replaceChildren();
    botao.removeAttribute('aria-label');
    botao.removeAttribute('title');
  }

  function atualizar(dados) {
    const { salaId, nome, projetoId } = dados;
    if (!salaId || !projetoId) return limpar();
    const agentes = agentesRemotos(dados);
    if (!agentes.length) return limpar();
    const lista = agentes.slice(0, 3);
    const chave = JSON.stringify([salaId, projetoId, nome, agentes.length, lista]);
    if (assinatura === chave) return;
    assinatura = chave;

    const topo = document.createElement('span');
    topo.className = 'me-topo';
    topo.innerHTML = icone('users', 15) + '<strong></strong><span></span>' + icone('chevronRight', 14);
    topo.querySelector('strong').textContent = nome;
    topo.querySelector('span').textContent = String(agentes.length);
    const detalhes = [t('Abrir sala','Open room') + ' · ' + nome];
    const linhas = lista.map(a => {
      const linha = document.createElement('span');
      linha.className = 'me-pessoa';
      linha.dataset.estado = a.estado;
      const foto = document.createElement('img');
      foto.alt = '';
      foto.src = retratoEquipe(a.funcao);
      const titulo = document.createElement('strong'), status = document.createElement('small');
      const pessoa = document.createElement('bdi'), papel = document.createElement('span');
      pessoa.textContent = a.nome;
      papel.textContent = ' · ' + funcoes[a.funcao];
      titulo.append(pessoa, papel);
      status.textContent = estados[a.estado] + (a.rotulo ? ' · ' + a.rotulo : '');
      detalhes.push(titulo.textContent + ' · ' + status.textContent);
      linha.append(foto, titulo, status);
      return linha;
    });
    if (agentes.length > lista.length) detalhes.push('+' + (agentes.length - lista.length));
    botao.title = detalhes.join('\n');
    botao.setAttribute('aria-label', detalhes.join(', '));
    botao.replaceChildren(topo, ...linhas);
    faixa.hidden = false;
  }
  return { atualizar, limpar };
}
