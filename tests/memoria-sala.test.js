import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarMemoriaSala } from '../electron/memoria-sala.js';
import { registrarColaboracao } from '../electron/colaboracao.js';

function ambiente(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-cofre-'));
  t.after(() => fs.rmSync(raiz, {recursive:true, force:true}));
  // Cofre simulado. Só o identificador opaco é entregue ao sistema de arquivos.
  const valores = new Map();
  const cofre = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString(texto) {
      const chave = randomUUID();
      valores.set(chave, texto);
      return Buffer.from(chave);
    },
    decryptString: bytes => valores.get(bytes.toString())
  };
  return { raiz, cofre, memoria:criarMemoriaSala(raiz,cofre,'linux') };
}

test('Memória da sala recusa armazenamento indisponível e backends Linux sem cofre', t => {
  const { raiz, cofre, memoria } = ambiente(t);
  for (const tipo of ['basic_text', 'unknown', '']) {
    cofre.getSelectedStorageBackend = () => tipo;
    assert.equal(memoria.disponivel(), false);
    assert.throws(() => memoria.salvar({semente:'privada'}), /Cofre indisponível/);
  }
  cofre.isEncryptionAvailable = () => false;
  assert.throws(() => criarMemoriaSala(raiz,cofre,'darwin').salvar({}), /Cofre indisponível/);
  assert.deepEqual(fs.readdirSync(raiz), []);
});

test('Memória da sala preserva o acesso anterior se o cofre falhar', t => {
  const { raiz, cofre, memoria } = ambiente(t);
  assert.equal(memoria.ler(), null);
  memoria.salvar({nome:'Loja'});
  const arquivo = path.join(raiz,'sala-direta.bin');
  assert.doesNotMatch(fs.readFileSync(arquivo,'utf8'), /Loja/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
  cofre.encryptString = () => { throw new Error('Cofre bloqueado'); };
  assert.throws(() => memoria.salvar({nome:'Outra'}), /bloqueado/);
  assert.deepEqual(memoria.ler(), {nome:'Loja'});
  assert.deepEqual(fs.readdirSync(raiz), ['sala-direta.bin']);
});

test('IPC da sala restringe a leitura ao frame principal e expõe apenas o resumo. Acesso ilegível pode ser esquecido', async t => {
  const { raiz, memoria } = ambiente(t);
  let enviar;
  const ipc = {removeHandler(){}, handle(_,fn){ enviar=fn; }};
  const frame = {}, evento = {senderFrame:frame, sender:{mainFrame:frame}};
  t.after(registrarColaboracao(ipc,()=>{},fetch,8000,memoria));
  const resumo = {id:randomUUID(), versao:1, modo:'hospedar', rede:'local', nome:'Loja', apelido:'Eva'};
  memoria.salvar({...resumo, semente:'privada', host:'127.0.0.1', porta:1234, membros:[{nome:'Ana'}]});
  assert.equal((await enviar({...evento,senderFrame:{}}, {acao:'memoria'})).ok, false);
  assert.equal((await enviar({...evento,senderFrame:{}}, {acao:'esquecer'})).ok, false);
  assert.deepEqual((await enviar(evento,{acao:'memoria'})).dados, {disponivel:true,existe:true,salva:resumo});
  fs.writeFileSync(path.join(raiz,'sala-direta.bin'),'corrompido');
  assert.deepEqual((await enviar(evento,{acao:'memoria'})).dados, {disponivel:true,existe:true,salva:null});
  assert.equal((await enviar(evento,{acao:'retomar'})).ok,false);
  assert.equal((await enviar(evento,{acao:'esquecer'})).ok,true);
  assert.equal(memoria.existe(),false);
});

test('macOS não consulta as Chaves ao abrir Equipes sem sala salva e exige o cofre para lembrar', async t => {
  const { raiz, cofre } = ambiente(t);
  let consultas = 0, enviar;
  cofre.isEncryptionAvailable = () => { consultas++; return false; };
  const memoria = criarMemoriaSala(raiz, cofre, 'darwin');
  const frame = {}, evento = {senderFrame:frame, sender:{mainFrame:frame}};
  const ipc = {removeHandler(){}, handle(_,fn){ enviar=fn; }};
  t.after(registrarColaboracao(ipc,()=>{},fetch,8000,memoria));
  assert.deepEqual((await enviar(evento,{acao:'memoria'})).dados, {disponivel:true,existe:false,salva:null});
  assert.equal(consultas,0);
  const resposta = await enviar(evento,{acao:'hospedar',rede:'local',nome:'Teste',apelido:'Eva',papel:'colaborador',lembrar:true});
  assert.equal(resposta.ok,false);
  assert.match(resposta.erro,/cofre/);
  assert.equal(consultas,1);
  assert.equal(memoria.existe(),false);
});
