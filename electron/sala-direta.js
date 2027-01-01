import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { once } from 'node:events';
import { z } from 'zod';
import SecretStream from '@hyperswarm/secret-stream';
import { comRepositorio } from '../collaboration/codigo.js';
import { rotasDelegacao } from '../collaboration/delegacao.js';
import { rotasInspecao } from '../collaboration/inspecao.js';
const rotasEquipe = [...rotasDelegacao,...rotasInspecao];
import { abrirPiloto, ErroPiloto } from '../collaboration/store.js';

const codificar = b => Buffer.from(b).toString('base64url');
const limite = 256 * 1024;
const fim = Buffer.from('{"status":410}');
const identificador = z.int().positive();
const acesso = z.union([
  z.strictObject({ codigo: z.string().regex(/^[\w-]{43}$/), apelido: z.string().max(60) }),
  z.strictObject({ retomar: z.literal(true) })
]);
const mensagem = z.strictObject({
  id: identificador,
  acao: z.enum(['entrar','ler','publicar','pausar','sair','lerCodigo','publicarCodigo','retirarCodigo','parecer','lerReservas','reservar','liberar',...rotasEquipe.map(r=>r.acao)]),
  dados: z.unknown().optional()
});
const resposta = z.strictObject({ id: identificador, status: z.int(), dados: z.unknown().optional() });
const privada = ip => net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const erro = (status = 503) => new ErroPiloto(status, 'Sala indisponível.');

// A memória é fornecida pelo processo principal, nunca pelo renderer. Não inclui
// credenciais do banco, códigos de convite, eventos ou caminhos locais.
const chave32 = z.string().regex(/^[\w-]{43}$/).refine(c => codificar(Buffer.from(c,'base64url')) === c);
const nomePublico = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{M}\p{N} _.'-]+$/u);
const registro = z.strictObject({
  versao: z.literal(1), id: z.uuid(), nome: nomePublico, apelido: nomePublico,
  rede: z.enum(['internet','local']), semente: chave32,
  host: z.string().optional(), porta: z.int().min(1024).max(65535).optional()
});
const registroDireto = z.discriminatedUnion('modo', [
  registro.extend({
    modo: z.literal('hospedar'), permitirLan: z.boolean().optional(), numero: z.int().min(0).max(999),
    membros: z.array(comRepositorio(z.strictObject({
      id: z.string().regex(/^convite_[1-9]\d{0,2}$/), chave: chave32,
      nome: nomePublico, papel: z.enum(['observador','colaborador'])
    }))).max(999)
  }),
  registro.extend({ modo: z.literal('participar'), anfitriao: chave32 })
]);

function recuperar(modo, opcoes) {
  const leitura = opcoes.memoria?.ler();
  if (!leitura) throw erro(404);
  const dados = registroDireto.safeParse(leitura);
  if (!dados.success || dados.data.modo !== modo) throw erro();
  const { rede, host, porta } = dados.data;
  if (rede === 'local') {
    if (!porta || !host || !(privada(host) || (opcoes.host === '127.0.0.1' && host === opcoes.host))) throw erro();
  } else if (host || porta) throw erro();
  if (modo === 'hospedar') {
    const { membros, numero } = dados.data;
    if (new Set(membros.map(m => m.chave)).size !== membros.length ||
        new Set(membros.map(m => m.id)).size !== membros.length ||
        membros.some(m => Number(m.id.slice('convite_'.length)) > numero)) throw erro();
  }
  return dados.data;
}

function guardar(memoria, dados) {
  try { memoria.salvar(registroDireto.parse(dados)); }
  catch { throw erro(); }
}

export function interpretarConvite(valor, permitirLoopback = false) {
  const m = /^ayllu:\/\/sala\/1\/(internet|local\/([\d.]+):(\d{4,5}))\/([\w-]{43})#([\w-]{43})$/.exec(valor);
  if (!m || (m[2] && ((!privada(m[2]) && !(permitirLoopback && m[2] === '127.0.0.1')) || +m[3] < 1024 || +m[3] > 65535))) throw erro(400);
  const chave = Buffer.from(m[4], 'base64url');
  if (codificar(chave) !== m[4]) throw erro(400);
  return { host: m[2], porta: +m[3], chave, codigo: m[5] };
}

// O transporte só aceita operações fechadas. Nomes de arquivos são metadados
// do repositório e nunca são usados aqui para abrir arquivos ou executar Git.
function atender(canal, banco, sala, conhecidos, persistir, remover) {
  let membro;
  let operacoes = 0, inicio = Date.now();
  canal.on('error', () => canal.destroy());
  canal.setTimeout(12000);
  canal.on('data', bloco => {
    if (Date.now() - inicio > 1000) { inicio = Date.now(); operacoes = 0; }
    // Os 96 bytes adicionais cobrem o envelope JSON do protocolo direto.
    if (++operacoes > 40 || bloco.length > 2048 + 96) return canal.destroy();
    let pacote;
    try { pacote = mensagem.parse(JSON.parse(bloco.toString())); }
    catch { return canal.destroy(); }
    const { id, acao, dados } = pacote;
    const delegacao = rotasEquipe.find(r => r.acao === acao);
    const rota = '/v1/salas/' + sala.id;
    try {
      let resultado;
      if (!membro) {
        if (acao !== 'entrar') throw erro(403);
        const pedido = acesso.parse(dados);
        const chave = codificar(canal.remotePublicKey);
        let identidade = conhecidos.get(chave);
        if (!identidade) {
          if (pedido.retomar) throw erro(403);
          const aceito = banco.admitirConvidado(pedido.codigo, pedido.apelido, id => persistir(id, chave));
          identidade = { id: aceito.perfil.usuario.id, token: aceito.token };
          conhecidos.set(chave, identidade);
        }
        // Autentica pela chave do canal e sempre consulta a autorização atual.
        const perfil = banco.responder(identidade.token, 'GET', '/v1/me');
        if (!perfil.salas.length) throw erro(403);
        membro = identidade;
        resultado = { perfil, sala: perfil.salas[0] };
        canal.setTimeout(90_000);
      } else if (acao === 'ler') resultado = banco.responder(membro.token, 'GET', rota);
      else if (delegacao) resultado = banco.responder(membro.token, delegacao.metodo, rota + delegacao.rota, dados);
      else if (acao === 'lerReservas') resultado = banco.responder(membro.token, 'GET', rota + '/reservas', dados);
      else if (acao === 'reservar') resultado = banco.responder(membro.token, 'POST', rota + '/reservas', dados);
      else if (acao === 'liberar') resultado = banco.responder(membro.token, 'POST', rota + '/liberar', dados);
      else if (acao === 'lerCodigo') resultado = banco.responder(membro.token, 'GET', rota + '/codigo');
      else if (acao === 'publicarCodigo') resultado = banco.responder(membro.token, 'POST', rota + '/codigo', dados);
      else if (acao === 'retirarCodigo') resultado = banco.responder(membro.token, 'DELETE', rota + '/codigo', dados);
      else if (acao === 'parecer') resultado = banco.responder(membro.token, 'POST', rota + '/pareceres', dados);
      else if (acao === 'publicar') resultado = banco.responder(membro.token, 'POST', rota + '/eventos', dados);
      else if (acao === 'pausar') resultado = banco.responder(membro.token, 'POST', rota + '/pausar', {});
      else if (acao === 'sair') resultado = remover(membro.id);
      else throw erro(403);
      const bytes = Buffer.from(JSON.stringify({ id, status: 200, dados: resultado }));
      if (bytes.length > limite) return canal.destroy();
      // Um quadro válido pode exceder o buffer de escrita de 16 KiB.
      if (!canal.write(bytes)) {
        canal.pause();
        canal.once('drain', () => canal.resume());
      }
    } catch (e) {
      const status = e instanceof ErroPiloto ? e.status : 400;
      canal.write(Buffer.from(JSON.stringify({ id, status })));
      if (!membro) canal.end();
    }
  });
}

function transporteInternet(DHT, opcoes) {
  const dht = new DHT({ ephemeral: true, ...opcoes });
  dht.on('error', () => {});
  return dht;
}

export async function hospedar(pedido, sinal, opcoes = {}) {
  sinal.throwIfAborted();
  const anterior = pedido.retomar ? recuperar('hospedar', opcoes) : null;
  const { nome, apelido, rede } = anterior || pedido;
  const semente = anterior ? Buffer.from(anterior.semente, 'base64url') : randomBytes(32);
  const banco = abrirPiloto(':memory:');
  const token = banco.provisionar('anfitriao', apelido);
  const conhecidos = anterior ? banco.restaurarSalaDireta(anterior) : new Map();
  if (!anterior) banco.responder(token, 'POST', '/v1/salas', { nome });
  const perfil = banco.responder(token, 'GET', '/v1/me');
  const sala = perfil.salas[0];
  const rota = '/v1/salas/' + sala.id;
  const chaves = SecretStream.keyPair(semente);
  const canais = new Set();
  let encerrando = false;
  let servidor, dht, endereco, numero = anterior?.numero ?? 0;
  const base = { versao:1, modo:'hospedar', id:sala.id, nome:sala.nome, apelido:perfil.usuario.nome, rede, semente:codificar(semente) };
  function persistir(novoId, novaChave) {
    if (encerrando || sinal.aborted) throw erro(410);
    if (!opcoes.memoria) return;
    const porUsuario = new Map([...conhecidos].map(([chave, m]) => [m.id, chave]));
    if (novoId) porUsuario.set(novoId, novaChave);
    const membros = banco.membrosDaSala(sala.id).filter(m => m.id !== 'anfitriao')
      .map(m => ({...m, chave:porUsuario.get(m.id)}));
    guardar(opcoes.memoria, { ...base, membros, numero });
  }
  const limpeza = setInterval(banco.limpar, 3600000);
  limpeza.unref();
  sinal.addEventListener('abort', () => {
    clearInterval(limpeza);
    for (const canal of canais) canal.destroy();
    if (dht) {
      void servidor?.close().catch(()=>{});
      void dht.destroy({force:true}).catch(()=>{});
    } else servidor?.close();
    banco.fechar();
  }, {once:true});
  function receber(canal) {
    if (encerrando || sinal.aborted || canais.size >= 24) {
      canal.on('error', () => {});
      return canal.destroy();
    }
    canais.add(canal);
    canal.once('close', () => canais.delete(canal));
    // A saída só pode remover o próprio participante autenticado pelo canal.
    atender(canal, banco, sala, conhecidos, persistir, id => consultar('DELETE', rota + '/membros/' + id));
  }
  if (rede === 'local') {
    const host = anterior?.host || opcoes.host || Object.values(networkInterfaces()).flat().find(i => i && !i.internal && privada(i.address))?.address;
    if (!host) throw erro(422);
    servidor = net.createServer(socket => receber(new SecretStream(false, socket, { keyPair: chaves })));
    servidor.maxConnections = 24;
    servidor.listen(anterior?.porta ?? 0, host);
    try { await once(servidor, 'listening', {signal:sinal}); }
    catch (e) { throw erro(e.code === 'EADDRNOTAVAIL' ? 422 : 503); }
    servidor.on('error', () => {});
    base.host = host;
    base.porta = servidor.address().port;
    endereco = 'local/' + host + ':' + base.porta;
  } else {
    const {default:DHT} = await import('hyperdht');
    sinal.throwIfAborted();
    dht = transporteInternet(DHT, opcoes.dht);
    // O atalho LAN do HyperDHT divulga endereços locais durante a conexão.
    // Só habilitar em salas mistas com autorização explícita do anfitrião.
    if ((anterior || pedido).permitirLan === true) base.permitirLan = true;
    servidor = dht.createServer({shareLocalAddress:base.permitirLan === true}, receber);
    servidor.on('error', () => {});
    await servidor.listen(chaves);
    if (!servidor.relayAddresses.length) throw erro();
    endereco = 'internet';
  }
  sinal.throwIfAborted();
  const link = 'ayllu://sala/1/' + endereco + '/' + codificar(chaves.publicKey) + '#';
  function convidar(papel, repositorio) {
    sinal.throwIfAborted();
    if (encerrando) throw erro(410);
    if (numero >= 999) throw erro(429);
    const usuario = 'convite_' + (++numero);
    banco.provisionar(usuario, 'Convidado');
    const convite = banco.responder(token, 'POST', rota + '/convites', { usuario, papel, repositorio });
    return { ...convite, codigo: link + convite.codigo };
  }
  function consultar(metodo, caminho, dados) {
    sinal.throwIfAborted();
    if (encerrando) throw erro(410);
    if (caminho !== rota && !caminho.startsWith(rota + '/')) throw erro(403);
    if (metodo === 'POST' && caminho === rota + '/convites') throw erro(403);
    const alterar = caminho.startsWith(rota + '/membros/') && (metodo === 'DELETE' || metodo === 'POST');
    // Confirma a operação apenas depois de gravar a lista de acessos. Se a
    // gravação falhar a transação é desfeita e a interface recebe um erro.
    return banco.responder(token, metodo, caminho, dados, alterar ? persistir : undefined, {
      comNotas: caminho === rota + '/pausar'
    });
  }
  async function encerrar() {
    // O cofre já foi apagado. Recuse gravações enquanto notifica os convidados.
    encerrando = true;
    const ativos = [...canais].filter(c => c.connected && !c.destroying);
    if (!ativos.length) return;
    await Promise.race([
      Promise.all(ativos.map(c => new Promise(resolve => c.write(fim, resolve)))),
      new Promise(resolve => setTimeout(resolve, 250))
    ]);
  }
  const dados = { perfil, sala };
  if (!anterior) {
    dados.convite = convidar(pedido.papel, pedido.repositorio);
    persistir();
  }
  return { consultar, convidar, encerrar, dados };
}

export async function participar(pedido, sinal, opcoes = {}) {
  sinal.throwIfAborted();
  const anterior = pedido.retomar ? recuperar('participar', opcoes) : null;
  const destino = anterior
    ? { host: anterior.host, porta: anterior.porta, chave: Buffer.from(anterior.anfitriao, 'base64url') }
    : interpretarConvite(pedido.codigo, opcoes.host === '127.0.0.1');
  const semente = anterior ? Buffer.from(anterior.semente, 'base64url') : randomBytes(32);
  const chaves = SecretStream.keyPair(semente);
  let idSala = anterior?.id;
  let dht, canal, conexao, seq = 0, encerrada = false;
  const pendentes = new Map();
  sinal.addEventListener('abort', () => {
    canal?.destroy();
    if (dht) void dht.destroy({force:true}).catch(()=>{});
  }, {once:true});
  if (!destino.host) {
    const {default:DHT} = await import('hyperdht');
    sinal.throwIfAborted();
    dht = transporteInternet(DHT, opcoes.dht);
  }
  function pedir(acao, dados) {
    if (encerrada) throw erro(410);
    if (!canal?.connected || canal.destroying || pendentes.size >= 32) throw erro();
    const id = ++seq;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => canal?.destroy(), 8000);
      pendentes.set(id, r => {
        clearTimeout(timer);
        if (r.status === 200) resolve(r.dados);
        else reject(erro(r.status));
      });
      canal.write(Buffer.from(JSON.stringify({ id, acao, dados })));
    });
  }
  function conectar() {
    const tentativa = (async () => {
      sinal.throwIfAborted();
      const s = canal = dht ? dht.connect(destino.chave,{keyPair:chaves})
        : new SecretStream(true, net.connect(destino.porta, destino.host), {keyPair:chaves});
      s.on('error', () => s.destroy());
      s.once('close', () => {
        if (s !== canal) return;
        conexao = null;
        // Suspende a clonagem até que uma nova leitura confirme o acesso.
        opcoes.aoDesconectar?.();
        for (const rejeitar of pendentes.values()) rejeitar({status:encerrada ? 410 : 503});
        pendentes.clear();
      });
      s.on('data', bloco => {
        try {
          if (bloco.length > limite) return s.destroy();
          if (fim.equals(bloco)) {
            encerrada = true;
            return s.destroy();
          }
          const r = resposta.parse(JSON.parse(bloco.toString()));
          const resolver = pendentes.get(r.id);
          if (!resolver) return s.destroy();
          pendentes.delete(r.id);
          resolver(r);
        } catch { s.destroy(); }
      });
      try {
        s.setTimeout(18000);
        if (!await s.opened) throw erro();
        sinal.throwIfAborted();
        // Outra máquina pode ter ocupado o endereço local. Só o anfitrião
        // autenticado pode revogar um acesso lembrado durante a reconexão.
        if (!destino.chave.equals(s.remotePublicKey)) throw erro(idSala ? 503 : 403);
        s.setTimeout(90_000);
        const dados = await pedir('entrar', idSala ? {retomar:true} : {codigo:destino.codigo,apelido:pedido.apelido});
        if (idSala && dados.sala?.id !== idSala) throw erro(403);
        idSala = dados.sala.id;
        return dados;
      } catch (e) {
        s.destroy();
        if (conexao === tentativa) conexao = null;
        throw e;
      }
    })();
    return tentativa;
  }
  const dados = await (conexao = conectar());
  sinal.throwIfAborted();
  // Reiniciar o app não retoma a publicação da sessão anterior.
  if (anterior) await pedir('pausar');
  if (opcoes.memoria && !anterior) {
    guardar(opcoes.memoria, {
      versao:1, modo:'participar', nome:dados.sala.nome, apelido:pedido.apelido,
      id:idSala, anfitriao:codificar(destino.chave), semente:codificar(semente),
      ...(destino.host ? {rede:'local',host:destino.host,porta:destino.porta} : {rede:'internet'})
    });
  }
  const rota = '/v1/salas/' + dados.sala.id;
  async function consultar(metodo, caminho, corpo) {
    const acao = metodo === 'GET' && caminho === rota ? 'ler' :
      metodo === 'GET' && caminho === rota + '/reservas' ? 'lerReservas' :
      metodo === 'POST' && caminho === rota + '/reservas' ? 'reservar' :
      metodo === 'POST' && caminho === rota + '/liberar' ? 'liberar' :
      metodo === 'GET' && caminho === rota + '/codigo' ? 'lerCodigo' :
      metodo === 'POST' && caminho === rota + '/codigo' ? 'publicarCodigo' :
      metodo === 'DELETE' && caminho === rota + '/codigo' ? 'retirarCodigo' :
      metodo === 'POST' && caminho === rota + '/pareceres' ? 'parecer' :
      metodo === 'POST' && caminho === rota + '/eventos' ? 'publicar' :
      metodo === 'POST' && caminho === rota + '/pausar' ? 'pausar' :
      rotasEquipe.find(r => r.metodo === metodo && caminho === rota + r.rota)?.acao;
    if (!acao) throw erro(403);
    if (encerrada) throw erro(410);
    await (conexao ??= conectar());
    return pedir(acao, corpo);
  }
  async function encerrar() {
    // Uma saída explícita libera o apelido. Uma queda de rede preserva o vínculo.
    if (encerrada || !canal?.connected || canal.destroying) return;
    let timer;
    try {
      await Promise.race([pedir('sair'), new Promise(resolve => { timer = setTimeout(resolve, 600); })]);
    } catch { /* A saída local continua possível mesmo se a sala ficar indisponível. */ }
    finally { clearTimeout(timer); }
  }
  return { dados, consultar, encerrar };
}
