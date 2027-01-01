import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { criarInspecao, rotasInspecao } from './inspecao.js';
import { criarDelegacoes, rotasDelegacao } from './delegacao.js';
import { novaReserva, liberarReserva, ordenarReservas, limiteReservas } from './coordenacao.js';
import { comRepositorio, limiteParticipantes, novoParecer, publicacaoCodigo } from './codigo.js';

const dia = 86_400_000;
const segredo = () => randomBytes(32).toString('base64url');
const resumo = valor => createHash('sha256').update(valor).digest('hex');
const identificador = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const nome = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{M}\p{N} _.'-]+$/u);
const novaSala = z.strictObject({ nome });
const novoPapel = z.strictObject({ papel: z.enum(['observador', 'colaborador']) });
const novoConvite = comRepositorio(novoPapel.extend({ usuario: identificador }));
const entrada = z.strictObject({ codigo: z.string().regex(/^[\w-]{43}$/) });
const evento = z.strictObject({
  agente: z.uuid(),
  rotulo: nome.optional(),
  funcao: z.enum(['diretor', 'frontend', 'backend', 'qa', 'design', 'prompt', 'integracao', 'release', 'agente']),
  estado: z.enum(['disponivel', 'executando', 'aguardando', 'concluido', 'erro', 'pausado']),
  sequencia: z.int().positive().max(Number.MAX_SAFE_INTEGER - 1)
});
const vazio = z.strictObject({});

export class ErroPiloto extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function exigir(condicao, status = 403, mensagem = 'Sem acesso a esta sala.') {
  if (!condicao) throw new ErroPiloto(status, mensagem);
}

function validar(schema, valor) {
  const resultado = schema.safeParse(valor);
  exigir(resultado.success, 400, 'Dados inválidos.');
  return resultado.data;
}

// Banco exclusivo do serviço, nunca o banco de projetos locais do Ayllu.
export function abrirPiloto(arquivo, agora = Date.now) {
  const db = new DatabaseSync(arquivo);
  const exec = (sql, ...args) => db.prepare(sql).run(...args);
  const um = (sql, ...args) => db.prepare(sql).get(...args);
  const todos = (sql, ...args) => db.prepare(sql).all(...args);
  let delegacoes, inspecao;
  try {
    if (um("SELECT name FROM sqlite_schema WHERE type = 'table'") &&
        !um("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'piloto_usuarios'")) {
      throw new Error('Use um banco exclusivo da colaboração.');
    }
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      PRAGMA secure_delete = ON;
      PRAGMA temp_store = MEMORY;
      CREATE TEMP TABLE ids_reserva(
        sala TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, em INTEGER NOT NULL,
        PRIMARY KEY(sala,id)
      );
      CREATE INDEX temp.ids_reserva_autor ON ids_reserva(sala,autor,em);
      CREATE TEMP TABLE reservas(
        ordem INTEGER PRIMARY KEY, sala TEXT NOT NULL, autor TEXT NOT NULL, agente TEXT NOT NULL,
        repositorio TEXT NOT NULL, id TEXT NOT NULL, dados TEXT NOT NULL, em INTEGER NOT NULL,
        UNIQUE(sala,id), UNIQUE(sala,autor,agente,repositorio)
      );
      CREATE TEMP TABLE versoes_codigo(
        sala TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, em INTEGER NOT NULL,
        PRIMARY KEY(sala,id)
      );
      CREATE INDEX temp.versoes_por_pessoa ON versoes_codigo(sala,autor,em);
      CREATE TEMP TABLE codigo(
        sala TEXT NOT NULL, autor TEXT NOT NULL, id TEXT NOT NULL, dados TEXT NOT NULL, em INTEGER NOT NULL,
        PRIMARY KEY(sala,autor), UNIQUE(sala,id)
      );
      CREATE TEMP TABLE pareceres(
        sala TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, em INTEGER NOT NULL, decisao TEXT NOT NULL,
        PRIMARY KEY(sala,id,autor),
        FOREIGN KEY(sala,id) REFERENCES codigo(sala,id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS piloto_usuarios(id TEXT PRIMARY KEY, nome TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS salas(id TEXT PRIMARY KEY, nome TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS membros(
        sala TEXT REFERENCES salas, usuario TEXT REFERENCES piloto_usuarios, papel TEXT NOT NULL,
        PRIMARY KEY(sala,usuario)
      );
      CREATE TABLE IF NOT EXISTS convites(
        id TEXT PRIMARY KEY, sala TEXT REFERENCES salas, usuario TEXT REFERENCES piloto_usuarios,
        papel TEXT NOT NULL, codigo_hash TEXT UNIQUE NOT NULL, expiraEm INTEGER NOT NULL,
        UNIQUE(sala,usuario)
      );
      CREATE TABLE IF NOT EXISTS repositorios_convite(
        convite TEXT PRIMARY KEY REFERENCES convites(id) ON DELETE CASCADE, repositorio TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS repositorios_membro(
        sala TEXT NOT NULL, usuario TEXT NOT NULL, repositorio TEXT NOT NULL,
        PRIMARY KEY(sala,usuario),
        FOREIGN KEY(sala,usuario) REFERENCES membros(sala,usuario) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS eventos(
        id INTEGER PRIMARY KEY, sala TEXT, autor TEXT, agente TEXT, funcao TEXT, estado TEXT,
        sequencia INTEGER NOT NULL, em INTEGER NOT NULL,
        FOREIGN KEY(sala,autor) REFERENCES membros(sala,usuario) ON DELETE CASCADE,
        UNIQUE(sala,autor,agente,sequencia)
      );
      CREATE INDEX IF NOT EXISTS eventos_sala ON eventos(sala,id);
      CREATE INDEX IF NOT EXISTS eventos_expiracao ON eventos(em);
    `);
    inspecao = criarInspecao({db, exec, um, todos, validar, exigir});
    delegacoes = criarDelegacoes({db, exec, um, todos, validar, exigir});
    if (!todos('PRAGMA table_info(eventos)').some(c => c.name === 'rotulo')) {
      db.exec("ALTER TABLE eventos ADD COLUMN rotulo TEXT NOT NULL DEFAULT ''");
    }
  } catch (e) {
    db.close();
    throw e;
  }

  // Só o operador local gera credenciais. Em rotação a chave antiga perde o acesso imediatamente.
  function provisionar(id, apelido) {
    const token = segredo();
    validar(identificador, id);
    validar(nome, apelido);
    exigir(!um('SELECT 1 FROM piloto_usuarios WHERE id=?', id), 409, 'Identidade já cadastrada.');
    exec('INSERT INTO piloto_usuarios VALUES(?,?,?)', id, apelido.trim(), resumo(token));
    return token;
  }

  function renovar(id) {
    const token = segredo();
    exigir(exec('UPDATE piloto_usuarios SET token_hash=? WHERE id=?', resumo(token), validar(identificador, id)).changes,
      404, 'Identidade desconhecida.');
    return token;
  }

  // Presença não sobrevive à reinicialização do serviço.
  const presenca = new Map();
  function limpar() {
    const instante = agora();
    inspecao.limpar(instante);
    delegacoes.limpar(instante);
    exec('DELETE FROM reservas WHERE em<=?', instante - 90000);
    exec('DELETE FROM ids_reserva WHERE em<=?', instante - dia);
    exec('DELETE FROM codigo WHERE em<=?', instante - 90000);
    exec('DELETE FROM versoes_codigo WHERE em<=?', instante - dia);
    exec('DELETE FROM eventos WHERE em<=?', instante - 7 * dia);
    exec('DELETE FROM convites WHERE expiraEm<=?', instante);
    for (const [chave, visto] of presenca) if (visto <= instante - dia) presenca.delete(chave);
  }

  function retirarAcessoCodigo(sala, autor) {
    delegacoes.retirarAcesso(sala, autor);
    exec('DELETE FROM codigo WHERE sala=? AND autor=?', sala, autor);
    exec('DELETE FROM pareceres WHERE sala=? AND autor=?', sala, autor);
    exec('DELETE FROM reservas WHERE sala=? AND autor=?', sala, autor);
  }

  // As tabelas TEMP participam da transação de autorização. Se o cofre do
  // anfitrião falhar, o rollback também desfaz a retirada de publicações.
  function codigoEquipe(sala, autor, papel, metodo, recurso, dados, em, token) {
    exec('DELETE FROM codigo WHERE sala=? AND em<=?', sala, em - 90000);
    if (metodo === 'GET' && recurso === '/codigo') {
      const itens = todos('SELECT dados,autor,em,id FROM codigo WHERE sala=? ORDER BY autor', sala).map(item => ({
        ...JSON.parse(item.dados), autor:item.autor, em:item.em,
        pareceres:todos('SELECT autor,em,decisao FROM pareceres WHERE sala=? AND id=? ORDER BY autor', sala, item.id)
      }));
      return { itens };
    }
    exigir(papel !== 'observador');
    if (metodo === 'DELETE' && recurso === '/codigo') {
      exigir(dados === undefined, 400, 'Dados inválidos.');
      exec('DELETE FROM codigo WHERE sala=? AND autor=?', sala, autor);
      return { ok:true };
    }
    exigir(metodo === 'POST', 404, 'Rota desconhecida.');
    if (recurso === '/pareceres') {
      const { id, decisao } = validar(novoParecer, dados);
      const alvo = um('SELECT autor FROM codigo WHERE sala=? AND id=?', sala, id);
      exigir(alvo, 409, 'Publicação desatualizada.');
      exigir(alvo.autor !== autor);
      const revisores = um('SELECT count(*) AS n FROM pareceres WHERE sala=? AND id=? AND autor<>?', sala, id, autor);
      exigir(revisores.n < limiteParticipantes, 429, 'Limite de pareceres atingido.');
      exec('INSERT OR REPLACE INTO pareceres VALUES(?,?,?,?,?)', sala, id, autor, em, decisao);
      return { ok:true };
    }
    const item = validar(publicacaoCodigo, dados);
    const texto = JSON.stringify(item);
    exigir(!texto.includes(token), 400, 'Dados inválidos.');
    const anterior = um('SELECT id,dados FROM codigo WHERE sala=? AND autor=?', sala, autor);
    if (anterior?.id === item.id) {
      exigir(anterior.dados === texto, 409, 'Publicação alterada.');
      exec('UPDATE codigo SET em=? WHERE sala=? AND autor=?', em, sala, autor);
      exec('UPDATE versoes_codigo SET em=? WHERE sala=? AND id=?', em, sala, item.id);
      return { ok:true };
    }
    // Um pacote atrasado não pode reativar uma versão retirada nem transferir
    // votos. Retemos somente os identificadores usados no último dia.
    exec('DELETE FROM versoes_codigo WHERE sala=? AND em<=?', sala, em - dia);
    exigir(!um('SELECT 1 FROM versoes_codigo WHERE sala=? AND id=?', sala, item.id), 409, 'Publicação desatualizada.');
    exigir(um('SELECT count(*) AS n FROM versoes_codigo WHERE sala=? AND autor=?', sala, autor).n < 4096,
      429, 'Limite de versões atingido.');
    exigir(anterior || um('SELECT count(*) AS n FROM codigo WHERE sala=?', sala).n < limiteParticipantes,
      429, 'Limite de publicações atingido.');
    exec('INSERT INTO versoes_codigo VALUES(?,?,?,?)', sala, item.id, autor, em);
    exec('DELETE FROM codigo WHERE sala=? AND autor=?', sala, autor);
    exec('INSERT INTO codigo VALUES(?,?,?,?,?)', sala, autor, item.id, texto, em);
    return { ok:true };
  }

  // A fila é calculada na leitura. Desse modo, uma expiração, remoção de
  // permissão ou liberação promove o próximo grupo na mesma visão da sala.
  function coordenar(sala, autor, papel, metodo, recurso, dados, em, token) {
    exec('DELETE FROM reservas WHERE sala=? AND em<=?', sala, em - 90000);
    if (metodo === 'GET' && recurso === '/reservas') {
      exigir(dados === undefined, 400, 'Dados inválidos.');
      const grupos = todos('SELECT dados,autor,em FROM reservas WHERE sala=? ORDER BY ordem', sala)
        .map(r => ({...JSON.parse(r.dados), autor:r.autor, em:r.em}));
      return { itens:ordenarReservas(grupos) };
    }
    exigir(papel !== 'observador');
    exigir(metodo === 'POST', 404, 'Rota desconhecida.');
    if (recurso === '/liberar') {
      const { id } = validar(liberarReserva, dados);
      const dono = um('SELECT autor FROM ids_reserva WHERE sala=? AND id=?', sala, id);
      exigir(dono?.autor === autor);
      exec('DELETE FROM reservas WHERE sala=? AND id=? AND autor=?', sala, id, autor);
      return { ok:true };
    }
    const pedido = validar(novaReserva, dados);
    const texto = JSON.stringify(pedido);
    exigir(!texto.includes(token), 400, 'Dados inválidos.');
    const { id, agente, repositorio } = pedido;
    const anterior = um('SELECT autor,dados FROM reservas WHERE sala=? AND id=?', sala, id);
    if (anterior) {
      exigir(anterior.autor === autor && anterior.dados === texto, 409, 'Reserva alterada.');
      exec('UPDATE reservas SET em=? WHERE sala=? AND id=?', em, sala, id);
      exec('UPDATE ids_reserva SET em=? WHERE sala=? AND id=?', em, sala, id);
      return { ok:true };
    }
    // Não restaure por engano um pedido liberado ao receber uma renovação antiga.
    exec('DELETE FROM ids_reserva WHERE sala=? AND em<=?', sala, em - dia);
    exigir(!um('SELECT 1 FROM ids_reserva WHERE sala=? AND id=?', sala, id), 409, 'Reserva expirada.');
    exigir(!um('SELECT 1 FROM reservas WHERE sala=? AND autor=? AND agente=? AND repositorio=?',
      sala, autor, agente, repositorio), 409, 'Já há uma reserva para este agente.');
    exigir(um('SELECT count(*) AS n FROM reservas WHERE sala=?', sala).n < limiteReservas,
      429, 'Limite de reservas da sala atingido.');
    exigir(um('SELECT count(*) AS n FROM ids_reserva WHERE sala=? AND autor=?', sala, autor).n < 4096,
      429, 'Limite de solicitações atingido.');
    exec('INSERT INTO ids_reserva VALUES(?,?,?,?)', sala, id, autor, em);
    exec('INSERT INTO reservas(sala,autor,agente,repositorio,id,dados,em) VALUES(?,?,?,?,?,?,?)',
      sala, autor, agente, repositorio, id, texto, em);
    return { ok:true };
  }

  // Só o próprio participante e o cofre do anfitrião recebem a sugestão.
  // A lista pública de membros e a lista de convites não incluem o campo.
  function acessoIndividual(acesso) {
    if (acesso.repositorio == null || acesso.papel !== 'colaborador') delete acesso.repositorio;
    return acesso;
  }

  function processar(token, metodo, rota, dados, comNotas) {
    const usuario = um('SELECT id,nome FROM piloto_usuarios WHERE token_hash=?', resumo(token));
    exigir(usuario, 401, 'Credencial inválida.');
    const autor = usuario.id;
    const em = agora();
    if (metodo === 'GET' && rota === '/v1/me') {
      const salas = todos(`SELECT id,nome,papel,repositorio FROM salas JOIN membros ON id=sala
        LEFT JOIN repositorios_membro USING(sala,usuario) WHERE usuario=? ORDER BY nome,id`, autor).map(acessoIndividual);
      return { usuario, salas };
    }
    if (metodo === 'POST' && rota === '/v1/salas') {
      const { nome } = validar(novaSala, dados);
      const id = randomUUID();
      exec('INSERT INTO salas VALUES(?,?)', id, nome);
      exec('INSERT INTO membros VALUES(?,?,?)', id, autor, 'responsavel');
      return { id, nome, papel: 'responsavel' };
    }
    if (metodo === 'POST' && rota === '/v1/entrar') {
      const { codigo } = validar(entrada, dados);
      const convite = um(`SELECT sala,papel,repositorio FROM convites LEFT JOIN repositorios_convite ON convite=id
        WHERE codigo_hash=? AND usuario=? AND expiraEm>?`, resumo(codigo), autor, em);
      exigir(convite, 403, 'Convite inválido, usado ou expirado.');
      exec('DELETE FROM convites WHERE sala=? AND usuario=?', convite.sala, autor);
      exec('INSERT INTO membros VALUES(?,?,?)', convite.sala, autor, convite.papel);
      if (convite.repositorio && convite.papel === 'colaborador') {
        exec('INSERT INTO repositorios_membro VALUES(?,?,?)', convite.sala, autor, convite.repositorio);
      }
      return acessoIndividual({ id: convite.sala, ...um('SELECT nome FROM salas WHERE id=?', convite.sala),
        papel: convite.papel, repositorio: convite.repositorio });
    }

    const partes = /^\/v1\/salas\/([a-f0-9-]{36})(\/.*)?$/.exec(rota);
    exigir(partes, 404, 'Rota desconhecida.');
    const [, sala, recurso = ''] = partes;
    const acesso = um(`SELECT id,nome,papel,repositorio FROM salas JOIN membros ON id=sala
      LEFT JOIN repositorios_membro USING(sala,usuario) WHERE sala=? AND usuario=?`, sala, autor);
    exigir(acesso);
    const dono = acesso.papel === 'responsavel';
    const chave = sala + ':' + autor;
    if (rotasInspecao.some(r=>r.rota===recurso)) return inspecao.processar(sala,autor,acesso.papel,metodo,recurso,dados,em,token);
    if (rotasDelegacao.some(r => r.rota === recurso)) {
      return delegacoes.processar(sala, autor, acesso.papel, metodo, recurso, dados, em, token);
    }
    if (recurso === '/reservas' || recurso === '/liberar') {
      return coordenar(sala, autor, acesso.papel, metodo, recurso, dados, em, token);
    }
    if (recurso === '/codigo' || recurso === '/pareceres') {
      return codigoEquipe(sala, autor, acesso.papel, metodo, recurso, dados, em, token);
    }
    if (metodo === 'GET' && !recurso) {
      presenca.set(chave, em);
      const membros = todos(`SELECT id,nome,papel FROM membros JOIN piloto_usuarios ON usuario=id WHERE sala=?
        ORDER BY papel='responsavel' DESC,nome,id`, sala).map(membro => {
        const vistoEm = presenca.get(sala + ':' + membro.id) ?? null;
        return { ...membro, vistoEm, online: vistoEm !== null && em - vistoEm < 45_000 };
      });
      const convites = dono ? todos('SELECT id,usuario,papel,expiraEm FROM convites WHERE sala=? AND expiraEm>?', sala, em) : [];
      const eventos = todos(`SELECT autor,agente,funcao,estado,sequencia,em,rotulo FROM eventos
        WHERE sala=? AND em>? ORDER BY id DESC LIMIT 200`, sala, em - 7 * dia).reverse();
      for (const e of eventos) if (!e.rotulo) delete e.rotulo;
      return { ...acessoIndividual(acesso), membros, convites, eventos };
    }
    if (metodo === 'POST' && recurso === '/convites') {
      exigir(dono);
      const { usuario, papel, repositorio } = validar(novoConvite, dados);
      exigir(um('SELECT 1 FROM piloto_usuarios WHERE id=?', usuario), 404, 'Identidade desconhecida.');
      exigir(!um('SELECT 1 FROM membros WHERE sala=? AND usuario=?', sala, usuario), 409, 'Já participa desta sala.');
      const id = randomUUID(), codigo = segredo(), expiraEm = em + dia;
      // Reemitir invalida o convite anterior, mesmo quando só muda o papel.
      exec('DELETE FROM convites WHERE sala=? AND usuario=?', sala, usuario);
      exec('INSERT INTO convites VALUES(?,?,?,?,?,?)', id, sala, usuario, papel, resumo(codigo), expiraEm);
      if (repositorio) exec('INSERT INTO repositorios_convite VALUES(?,?)', id, repositorio);
      return { id, codigo, expiraEm };
    }
    if (metodo === 'DELETE' && recurso.startsWith('/convites/')) {
      exigir(dono);
      const id = validar(z.uuid(), recurso.slice('/convites/'.length));
      exec('DELETE FROM convites WHERE sala=? AND id=?', sala, id);
      return { ok: true };
    }
    if (metodo === 'POST' && recurso.startsWith('/membros/')) {
      const id = validar(identificador, recurso.slice('/membros/'.length));
      exigir(dono && id !== autor);
      const { papel } = validar(novoPapel, dados);
      exigir(exec("UPDATE membros SET papel=? WHERE sala=? AND usuario=? AND papel<>'responsavel'", papel, sala, id).changes,
        404, 'Participante desconhecido.');
      if (papel === 'observador') {
        exec('DELETE FROM repositorios_membro WHERE sala=? AND usuario=?', sala, id);
        exec('DELETE FROM eventos WHERE sala=? AND autor=?', sala, id);
        retirarAcessoCodigo(sala, id);
      }
      return { ok: true };
    }
    if (metodo === 'DELETE' && recurso.startsWith('/membros/')) {
      const id = validar(identificador, recurso.slice('/membros/'.length));
      exigir(dono && id !== autor);
      exec('DELETE FROM membros WHERE sala=? AND usuario=?', sala, id);
      retirarAcessoCodigo(sala, id);
      exec('DELETE FROM convites WHERE sala=? AND usuario=?', sala, id);
      presenca.delete(sala + ':' + id);
      return { ok: true };
    }
    if (metodo === 'POST' && recurso === '/pausar') {
      validar(vazio, dados);
      // A última leitura e a retirada acontecem na mesma transação. Só o
      // responsável recebe as notas, sem enviar arquivos nem manter a cópia.
      const final = dono && comNotas
        ? inspecao.processar(sala, autor, acesso.papel, 'GET', '/inspecao', undefined, em, token).atual
        : null;
      inspecao.retirar(sala, autor);
      delegacoes.retirarAcesso(sala, autor);
      exec('DELETE FROM reservas WHERE sala=? AND autor=?', sala, autor);
      exec('DELETE FROM codigo WHERE sala=? AND autor=?', sala, autor);
      presenca.delete(chave);
      exec(`INSERT INTO eventos(sala,autor,agente,funcao,estado,sequencia,em,rotulo)
        SELECT sala,autor,agente,funcao,'pausado',sequencia+1,?,rotulo FROM eventos WHERE id IN
          (SELECT MAX(id) FROM eventos WHERE sala=? AND autor=? AND em>? GROUP BY agente)
        AND estado<>'pausado'`, em, sala, autor, em - 7 * dia);
      return final ? { ok: true, inspecao: { id: final.id, notas: final.notas } } : { ok: true };
    }
    if (metodo === 'POST' && recurso === '/eventos') {
      exigir(acesso.papel !== 'observador');
      const { agente, funcao, estado, sequencia, rotulo = '' } = validar(evento, dados);
      exigir(!rotulo.includes(token), 400, 'Rótulo inválido.');
      const ultimo = um(`SELECT sequencia,estado,funcao,rotulo FROM eventos WHERE sala=? AND autor=? AND agente=?
        ORDER BY sequencia DESC LIMIT 1`, sala, autor, agente);
      if (ultimo && sequencia <= ultimo.sequencia) {
        exigir(sequencia === ultimo.sequencia && funcao === ultimo.funcao && estado === ultimo.estado && rotulo === ultimo.rotulo,
          409, 'Evento antigo ou conflitante.');
      } else {
        exec('INSERT INTO eventos(sala,autor,agente,funcao,estado,sequencia,em,rotulo) VALUES(?,?,?,?,?,?,?,?)',
          sala, autor, agente, funcao, estado, sequencia, em, rotulo);
      }
      presenca.set(chave, em);
      return { ok: true };
    }
    throw new ErroPiloto(404, 'Rota desconhecida.');
  }

  function responder(token, metodo, rota, dados, antesDeConfirmar, { comNotas = false } = {}) {
    // A autorização, o consumo de convites e a escrita são uma única operação.
    db.exec(metodo === 'GET' ? 'BEGIN' : 'BEGIN IMMEDIATE');
    try {
      const resposta = processar(token, metodo, rota, dados, comNotas);
      antesDeConfirmar?.();
      db.exec('COMMIT');
      return resposta;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  // Operações locais do anfitrião. Nenhuma tem uma rota HTTP. O banco temporário
  // emite tokens novos a cada abertura, sem recuperar convites ou publicações.
  function restaurarSalaDireta({ id, nome: titulo, membros }) {
    exigir(arquivo === ':memory:' && !um('SELECT 1 FROM salas'));
    exec('INSERT INTO salas VALUES(?,?)', validar(z.uuid(), id), validar(nome, titulo));
    exec("INSERT INTO membros VALUES(?,'anfitriao','responsavel')", id);
    const conhecidos = new Map();
    for (const membro of membros) {
      const token = provisionar(membro.id, membro.nome);
      const { papel, repositorio } = validar(novoConvite, { usuario:membro.id, papel:membro.papel, repositorio:membro.repositorio });
      exec('INSERT INTO membros VALUES(?,?,?)', id, membro.id, papel);
      if (repositorio) exec('INSERT INTO repositorios_membro VALUES(?,?,?)', id, membro.id, repositorio);
      conhecidos.set(membro.chave, { id: membro.id, token });
    }
    return conhecidos;
  }

  function membrosDaSala(id) {
    return todos(`SELECT id,nome,papel,repositorio FROM membros JOIN piloto_usuarios ON usuario=id
      LEFT JOIN repositorios_membro USING(sala,usuario) WHERE sala=?`, id).map(acessoIndividual);
  }

  function admitirConvidado(codigo, apelido, antesDeConfirmar) {
    validar(entrada, { codigo });
    const exibir = validar(nome, apelido);
    db.exec('BEGIN IMMEDIATE');
    try {
      const registro = um('SELECT usuario,sala FROM convites WHERE codigo_hash=? AND expiraEm>?', resumo(codigo), agora());
      exigir(registro);
      const normalizar = valor => valor.normalize('NFKC').replace(/ +/g, ' ').toLowerCase();
      exigir(!membrosDaSala(registro.sala).some(m => normalizar(m.nome) === normalizar(exibir)),
        409, 'Escolha outro apelido. Este nome já está em uso na sala.');
      const token = renovar(registro.usuario);
      exec('UPDATE piloto_usuarios SET nome=? WHERE id=?', exibir, registro.usuario);
      const sala = processar(token, 'POST', '/v1/entrar', { codigo });
      const perfil = processar(token, 'GET', '/v1/me');
      antesDeConfirmar?.(registro.usuario);
      db.exec('COMMIT');
      return { token, perfil, sala };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  return { provisionar, renovar, responder, admitirConvidado, restaurarSalaDireta, membrosDaSala, limpar, fechar: () => db.close() };
}
