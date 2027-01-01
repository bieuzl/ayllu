import { z } from 'zod';
import { rotasDelegacao } from '../collaboration/delegacao.js';
import { notasFinais, rotasInspecao } from '../collaboration/inspecao.js';
const rotasEquipe = [...rotasDelegacao,...rotasInspecao];
import { novaReserva, liberarReserva, reservasDaSala } from '../collaboration/coordenacao.js';
import { codigoDaSala, comRepositorio, novoParecer, publicacaoCodigo } from '../collaboration/codigo.js';

const canal = 'ayllu:colaboracao';
const limite = 256 * 1024;
const credencial = z.string().regex(/^[\w-]{43}$/);
const usuario = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const nome = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{M}\p{N} _.'-]+$/u);
const papelConvidado = z.enum(['observador', 'colaborador']);
const papel = z.enum(['responsavel', ...papelConvidado.options]);
const salaBase = z.strictObject({ id: z.uuid(), nome, papel });
const sala = comRepositorio(salaBase);
const perfil = z.strictObject({
  usuario: z.strictObject({ id: usuario, nome }),
  salas: z.array(sala).max(1000)
});
const participante = z.strictObject({
  id: usuario, nome, papel, online: z.boolean(), vistoEm: z.int().nonnegative().nullable()
});
const convite = z.strictObject({ usuario, papel: papelConvidado });
const gerado = z.strictObject({ id: z.uuid(), codigo: credencial, expiraEm: z.int().positive() });
const atividade = z.strictObject({
  agente: z.uuid(),
  rotulo: nome.optional(),
  funcao: z.enum(['diretor', 'frontend', 'backend', 'qa', 'design', 'prompt', 'integracao', 'release', 'agente']),
  estado: z.enum(['disponivel', 'executando', 'aguardando', 'concluido', 'erro', 'pausado']),
  sequencia: z.int().positive()
});
const detalhes = comRepositorio(salaBase.extend({
  membros: z.array(participante).max(1000),
  convites: z.array(convite.extend(gerado.omit({ codigo: true }).shape)).max(1000),
  eventos: z.array(atividade.extend({ autor: usuario, em: z.int().nonnegative() })).max(200)
}));
const conviteIndividual = comRepositorio(convite);
const ok = z.strictObject({ ok: z.literal(true) });
const pausa = ok.extend({ inspecao: notasFinais.optional() });
const link = z.string().max(220);
const resumoSalvo = z.object({
  versao:z.literal(1), modo:z.enum(['hospedar','participar']), id:z.uuid(),
  nome, apelido:nome, rede:z.enum(['local','internet'])
});
const pedido = z.discriminatedUnion('acao', [
  ...['memoria', 'retomar', 'esquecer', 'cancelar'].map(acao=>z.strictObject({acao:z.literal(acao)})),
  comRepositorio(z.strictObject({ acao: z.literal('hospedar'), lembrar:z.boolean().optional(), apelido:nome, nome, rede:z.enum(['local','internet']), permitirLan:z.boolean().optional(), papel:papelConvidado })),
  z.strictObject({ acao: z.literal('participar'), lembrar:z.boolean().optional(), apelido:nome, codigo:link }),
  comRepositorio(z.strictObject({ acao: z.literal('convidar'), papel:papelConvidado })),
  z.strictObject({ acao: z.literal('sair') }),
  z.strictObject({ acao: z.literal('conectar'), url: z.string().max(300), token: credencial }),
  z.strictObject({
    acao: z.literal('consultar'), metodo: z.enum(['GET', 'POST', 'DELETE']),
    rota: z.string().max(150), corpo: z.unknown().optional()
  })
]);

function obterOrigem(texto) {
  if (!/^(?:https:\/\/[a-z0-9.-]+(?::[1-9]\d{0,4})?|http:\/\/127\.0\.0\.1:[1-9]\d{3,4})\/?$/i.test(texto)) return;
  try {
    const url = new URL(texto);
    if (url.protocol === 'http:' && Number(url.port) < 1024) return;
    return url.origin;
  } catch { return; }
}

// Cada combinação de método e rota tem um único formato aceito nas duas direções.
function contrato(metodo, rota) {
  if (metodo === 'GET' && rota === '/v1/me') return [perfil];
  if (metodo === 'POST' && rota === '/v1/salas') return [sala, z.strictObject({ nome })];
  if (metodo === 'POST' && rota === '/v1/entrar') return [sala, z.strictObject({ codigo: credencial })];
  const partes = rota.split('/');
  if (partes[0] || partes[1] !== 'v1' || partes[2] !== 'salas' || !z.uuid().safeParse(partes[3]).success) return;
  if (metodo === 'GET' && partes.length === 4) return [detalhes];
  if (partes.length === 5) {
    const delegacao = rotasEquipe.find(r => r.metodo === metodo && r.rota === '/' + partes[4]);
    if (delegacao) return [delegacao.saida ?? ok, delegacao.entrada];
  }
  if (partes.length === 5 && partes[4] === 'reservas') {
    if (metodo === 'GET') return [reservasDaSala];
    if (metodo === 'POST') return [ok, novaReserva];
  }
  if (partes.length === 5 && partes[4] === 'codigo') {
    if (metodo === 'GET') return [codigoDaSala];
    if (metodo === 'POST') return [ok, publicacaoCodigo];
    if (metodo === 'DELETE') return [ok];
  }
  if (metodo === 'POST' && partes.length === 5) {
    if (partes[4] === 'liberar') return [ok, liberarReserva];
    if (partes[4] === 'pareceres') return [ok, novoParecer];
    if (partes[4] === 'convites') return [gerado, conviteIndividual];
    if (partes[4] === 'eventos') return [ok, atividade];
    if (partes[4] === 'pausar') return [pausa, z.strictObject({}).default({})];
  }
  if (metodo === 'POST' && partes.length === 6 && partes[4] === 'membros' && usuario.safeParse(partes[5]).success) {
    return [ok, z.strictObject({papel: papelConvidado})];
  }
  if (metodo === 'DELETE' && partes.length === 6) {
    if (partes[4] === 'convites' && z.uuid().safeParse(partes[5]).success) return [ok];
    if (partes[4] === 'membros' && usuario.safeParse(partes[5]).success) return [ok];
  }
}

async function decodificar(resposta) {
  if (Number(resposta.headers.get('content-length')) > limite ||
      !/^application\/json(?:;|$)/i.test(resposta.headers.get('content-type') ?? '')) {
    await resposta.body?.cancel();
    throw new Error();
  }
  const blocos = [];
  let tamanho = 0;
  for await (const bloco of resposta.body) {
    tamanho += bloco.length;
    if (tamanho > limite) throw new Error();
    blocos.push(bloco);
  }
  return JSON.parse(Buffer.concat(blocos).toString('utf8'));
}

const falha = (erro, status = 0) => ({ ok: false, status, erro });
const mensagens = {
  400: 'Confira os dados enviados.',
  401: 'Credencial inválida ou substituída. Conecte novamente.',
  403: 'Acesso negado ou convite inválido, vencido ou já utilizado.',
  404: 'Identidade ou recurso desconhecido.',
  409: 'Participante já cadastrado ou atualização desatualizada.',
  410: 'O anfitrião encerrou a sala. Peça um novo convite para participar de outra sessão.',
  422: 'Conecte-se a uma rede local ou use a opção Internet.',
  429: 'Aguarde alguns instantes para tentar novamente.',
  503: 'Não foi possível conectar. Confira a rede e se o anfitrião manteve a sala aberta.'
};

export function registrarColaboracao(ipcMain, validarEvento, solicitar = fetch, prazo = 8000, memoria) {
  let sessao;
  // A oferta só vem da admissão ou da leitura autenticada da sala atual.
  // O renderer não pode autorizar uma clonagem indicando qualquer repositório.
  function atualizarOferta(atual, acesso) {
    const repositorio = acesso?.papel === 'colaborador' && acesso.repositorio;
    const anterior = atual.oferta;
    if (repositorio && anterior?.id === acesso.id && anterior.repositorio === repositorio) return;
    atual.oferta = repositorio ? { id: acesso.id, repositorio, controle: new AbortController() } : null;
    anterior?.controle.abort();
  }
  function sair() {
    if (sessao) atualizarOferta(sessao);
    sessao?.controle.abort();
    sessao = undefined;
  }
  sair.ofertaGithub = (idSala, repositorio) => {
    const oferta = sessao?.oferta;
    return oferta && oferta.id === idSala && oferta.repositorio === repositorio ? oferta.controle.signal : null;
  };

  ipcMain.removeHandler(canal);
  ipcMain.handle(canal, async (evento, entrada) => {
    try {
      validarEvento(evento);
      if (!evento.senderFrame || evento.senderFrame !== evento.sender.mainFrame) return falha('Janela inválida.');
    } catch { return falha('Janela inválida.'); }

    if (sessao?.saindo) return falha('Encerrando a conexão.');
    if (entrada?.acao === 'conectar' && !sessao?.direta && !sessao?.iniciando) sair();
    const dados = pedido.safeParse(entrada);
    if (!dados.success) {
      if (entrada?.acao === 'hospedar' || entrada?.acao === 'participar') {
        return falha('Confira o link e os nomes. Use letras, números, espaços, ponto, hífen ou sublinhado.');
      }
      return falha('Confira a operação e as credenciais.');
    }
    const p = dados.data;
    if (p.acao === 'memoria') {
      const existe = memoria?.existe() ?? false;
      // A opção de lembrar continua sujeita à verificação efetiva em conectar.
      const disponivel = (!existe && memoria?.adiarConsulta) || (memoria?.disponivel() ?? false);
      let salva = null;
      if (disponivel && existe) {
        try { salva = resumoSalvo.parse(memoria.ler()); }
        catch { /* Permite esquecer um registro que o cofre não consegue abrir. */ }
      }
      return {ok:true, dados:{disponivel, existe, salva}};
    }
    if (p.acao === 'esquecer') {
      if (sessao) return falha('Desconecte da sala antes de esquecer o acesso.');
      try { memoria?.apagar(); return {ok:true}; }
      catch { return falha('Não foi possível apagar o acesso salvo.'); }
    }
    async function encerrarSessao(atual) {
      if (atual) {
        atual.saindo = true;
        atual.leitura = undefined;
        atualizarOferta(atual);
      }
      try {
        if (atual?.persistente && atual.pronta) memoria.apagar();
        await atual?.direta?.encerrar?.();
      } catch { return falha('Não foi possível encerrar a sala e apagar o acesso salvo.'); }
      finally { if (sessao === atual) sair(); }
      return { ok: true };
    }
    if (p.acao === 'cancelar') {
      if (sessao?.direta && sessao.pronta && !sessao.retomada) return encerrarSessao(sessao);
      if (sessao?.iniciando || sessao?.direta) sair();
      return {ok:true};
    }
    if (p.acao === 'sair') return encerrarSessao(sessao);

    if (p.acao === 'hospedar' || p.acao === 'participar' || p.acao === 'retomar') {
      if (sessao) return falha('Desconecte da sala atual primeiro.');
      const retomando = p.acao === 'retomar';
      const persistente = retomando || !!p.lembrar;
      let salva;
      if (persistente) {
        if (!memoria?.disponivel()) return falha('O cofre do sistema está indisponível.');
        if (!retomando && memoria.existe()) return falha('Esqueça o acesso anterior para guardar outra sala.');
        if (retomando) {
          try { salva = resumoSalvo.parse(memoria.ler()); }
          catch { return falha('O acesso salvo não pôde ser recuperado.'); }
        }
      }
      const modo = salva?.modo ?? p.acao;
      const atual = sessao = { controle:new AbortController(), pronta:false, iniciando:true, persistente, retomada:retomando };
      let timer;
      const prazoSala = new Promise((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(new Error()), 24000);
      });
      try {
        const direto = await import('./sala-direta.js');
        atual.controle.signal.throwIfAborted();
        const iniciar = modo === 'hospedar' ? direto.hospedar : direto.participar;
        // Um cadastro recebido da rede só vai ao cofre após validar a resposta inteira.
        let registro;
        const opcoes = persistente ? {memoria:{
          ler:memoria.ler,
          salvar(valor) {
            atual.controle.signal.throwIfAborted();
            if (atual.pronta) memoria.salvar(valor);
            else registro = valor;
          }
        }} : {};
        opcoes.aoDesconectar = () => {
          atual.leitura = undefined;
          atualizarOferta(atual);
        };
        const entradaDireta = retomando ? {retomar:true} : p;
        const salaDireta = await Promise.race([iniciar(entradaDireta, atual.controle.signal, opcoes), prazoSala]);
        atual.controle.signal.throwIfAborted();
        const resultado = z.strictObject({perfil, sala, convite:gerado.extend({ codigo:link }).optional()}).parse(salaDireta.dados);
        if (resultado.perfil.salas.length !== 1 || resultado.perfil.salas[0].id !== resultado.sala.id ||
            resultado.perfil.salas[0].papel !== resultado.sala.papel ||
            resultado.perfil.salas[0].repositorio !== resultado.sala.repositorio ||
            (modo === 'participar' && (resultado.convite || resultado.sala.papel === 'responsavel')) ||
            (salva && (resultado.sala.id !== salva.id || resultado.convite))) throw new Error();
        if (registro) {
          const metadados = resumoSalvo.parse(registro);
          if (metadados.id !== resultado.sala.id || modo !== metadados.modo) throw new Error();
          try { memoria.salvar(registro); }
          catch {
            // O link já foi consumido. Libere o lugar aceito antes de desconectar.
            if (modo === 'participar') await salaDireta.encerrar();
            return falha(modo === 'participar'
              ? 'O cofre não conseguiu salvar o acesso. Peça outro convite e tente novamente.'
              : 'O cofre não conseguiu salvar a sala. Verifique o cofre ou desmarque a opção de lembrar.');
          }
          registro = null;
        } else if (persistente && !retomando) throw new Error();
        atual.iniciando = false;
        atual.direta = salaDireta;
        atual.pronta = true;
        atualizarOferta(atual, resultado.sala);
        return {ok:true, dados:resultado};
      } catch (e) {
        const internet = salva ? salva.rede === 'internet' : p.codigo?.startsWith('ayllu://sala/1/internet/');
        if (modo === 'participar' && internet && (!e.status || e.status === 503)) {
          return falha('A conexão direta pela Internet falhou. Confira se a sala está aberta. No mesmo Wi-Fi, peça um convite de rede local. Em redes diferentes, verifique se a rede permite UDP ou use um servidor de equipe.',503);
        }
        if (e.status === 409 && modo === 'participar') return falha('Esse nome já está em uso na sala. Escolha outro.',409);
        if (retomando && e.status === 403) return falha('Acesso recusado. Confira a sala ou peça um novo convite.',403);
        return falha(mensagens[e.status] || mensagens[503], e.status || 503);
      } finally {
        clearTimeout(timer);
        if (sessao === atual && !atual.pronta) sair();
      }
    }
    if (p.acao === 'convidar') {
      if (!sessao?.direta?.convidar) return falha('Somente o anfitrião pode convidar.',403);
      try { return {ok:true, dados:sessao.direta.convidar(p.papel,p.repositorio)}; }
      catch { return falha('Não foi possível gerar outro convite.'); }
    }

    const conectar = p.acao === 'conectar';
    if (conectar) {
      if (sessao) return falha('Desconecte da sala atual primeiro.');
      const origem = obterOrigem(p.url);
      if (!origem || origem === new URL(evento.senderFrame.url).origin) {
        return falha('Use uma origem HTTPS ou o endereço local do piloto.');
      }
      sessao = { origem, token: p.token, controle: new AbortController(), pronta: false };
    } else if (!sessao?.pronta) {
      return falha('Conecte-se à colaboração.');
    }

    const atual = sessao;
    const { metodo, rota, corpo } = conectar ? { metodo: 'GET', rota: '/v1/me' } : p;
    const [saida, esquema = z.undefined()] = contrato(metodo, rota) || [];
    const envio = esquema.safeParse(corpo);
    if (!saida || !envio.success || (atual.token && envio.data && JSON.stringify(envio.data).includes(atual.token))) return falha('Operação de colaboração inválida.');
    // Uma consulta atrasada não pode restabelecer uma oferta revogada.
    const entradaSala = rota === '/v1/entrar';
    const observa = saida === detalhes || entradaSala;
    const vez = Symbol();
    if (observa || saida === pausa || saida === perfil || saida === sala) {
      atual.leitura = vez;
      if (saida !== detalhes || (atual.oferta && rota !== '/v1/salas/' + atual.oferta.id)) atualizarOferta(atual);
    }
    function confirmar(acesso) {
      if (!observa || sessao !== atual || atual.leitura !== vez) return;
      if (acesso && saida === detalhes && rota !== '/v1/salas/' + acesso.id) {
        atualizarOferta(atual);
        throw new Error('Sala inesperada.');
      }
      atualizarOferta(atual, acesso);
    }
    if (atual.direta) {
      try {
        const resultado = saida.parse(await atual.direta.consultar(metodo, rota, envio.data));
        if (atual !== sessao) return falha('Conexão encerrada.');
        confirmar(resultado);
        return {ok:true, dados:resultado};
      } catch (e) {
        confirmar();
        if ((e.status === 410 || (e.status === 403 && metodo === 'GET' && saida === detalhes)) && sessao === atual) {
          sair();
          if (atual.persistente) {
            try { memoria.apagar(); }
            catch { return falha('Acesso encerrado. Esqueça o registro salvo neste computador.', e.status); }
          }
        }
        return falha(mensagens[e.status] || mensagens[503],e.status || 503);
      }
    }
    const sinal = AbortSignal.any([atual.controle.signal, AbortSignal.timeout(prazo)]);
    try {
      const resposta = await solicitar(atual.origem + rota, {
        method: metodo, signal: sinal, redirect: 'error', credentials: 'omit',
        headers: {
          Authorization: 'Bearer ' + atual.token,
          ...(saida === pausa && { Prefer: 'return=representation' }),
          ...(metodo === 'POST' && { 'Content-Type': 'application/json' })
        },
        body: JSON.stringify(envio.data)
      });
      if (!resposta.ok) {
        confirmar();
        await resposta.body?.cancel();
        if (resposta.status === 401 && atual === sessao) sair();
        return falha(mensagens[resposta.status] ?? 'Falha no serviço de colaboração.', resposta.status);
      }
      const resultado = saida.safeParse(await decodificar(resposta));
      if (atual !== sessao) return falha('Conexão encerrada.');
      if (!resultado.success || JSON.stringify(resultado.data).includes(atual.token)) {
        confirmar();
        return falha('Resposta inválida do serviço de colaboração.');
      }
      confirmar(resultado.data);
      atual.pronta = true;
      return { ok: true, dados: resultado.data };
    } catch {
      confirmar();
      return falha(sinal.aborted ? 'Conexão cancelada ou tempo esgotado.' : 'Não foi possível consultar a colaboração.');
    } finally {
      if (conectar && !atual.pronta && sessao === atual) sair();
    }
  });
  return sair;
}
