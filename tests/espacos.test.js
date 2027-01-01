import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {bancoEspacos} from './banco-espacos.mjs';
import {criarConta,configuracao} from '../electron/conta.js';

test('a ponte recusa tokens de serviço, pedidos arbitrários e atividade com caminhos',async()=>{
  assert.equal(configuracao({AYLLU_SUPABASE_URL:'https://abc.supabase.co',AYLLU_SUPABASE_PUBLISHABLE_KEY:'sb_secret_xxx'}),null);
  const conta=criarConta({dir:'.',config:null});
  for (const dado of [{acao:'sql'},{acao:'presenca',espaco:randomUUID(),projeto:randomUUID(),agentes:[{estado:'erro',funcao:'qa',pasta:'/'}]},
    {acao:'criar',nome:'ok',papel:'admin'},{acao:'entrar',codigo:'aaa'},
    {acao:'perfilSalvar',handle:'ab'},{acao:'perfilSalvar',handle:'-invalido'},
    {acao:'perfilSalvar',handle:'valido',avatarUrl:'http://inseguro.example/a.png'},
    {acao:'perfilSalvar',handle:'valido',avatarUrl:'data:image/svg+xml;base64,PHN2Zz4='},
    {acao:'perfilSalvar',handle:'valido',cargo:'x'.repeat(49)},
    {acao:'perfilSalvar',handle:'valido',bio:'x'.repeat(161)},
    {acao:'perfilSalvar',handle:'valido',bio:'linha1\nlinha2'},
    {acao:'buscarPerfis',termo:'   '},
    {acao:'convidarHandle',espaco:randomUUID(),papel:'colaborador',handle:'in valido'},
    {acao:'marcarNotificacao'}]) {
    assert.match((await conta.executar(dado)).erro,/campos/);
  }
  assert.equal((await conta.executar({acao:'listar'})).ok,false);
});

test('PostgreSQL local · espaços, convites e fronteiras de acesso entre quatro contas',async t=>{
  const {ids:[dono,admin,leitor,outro],rpc,expirar}=await bancoEspacos(t);
  const espaco=(await rpc(dono,'criar',{nome:'Estúdio'})).id;
  const equipe=(uid,acao,extra={})=>rpc(uid,acao,{espaco,...extra});
  const projeto=(await equipe(dono,'projeto',{nome:'Loja'})).id;
  const {codigo}=await equipe(dono,'convidar',{papel:'admin',email:'p1@example.org'});
  await assert.rejects(equipe(outro,'entrar',{codigo}));
  await equipe(admin,'entrar',{codigo});
  await assert.rejects(equipe(outro,'entrar',{codigo}));
  await assert.rejects(equipe(admin,'convidar',{papel:'admin'}));
  await assert.rejects(equipe(admin,'remover',{membro:dono}));
  const convite=await equipe(admin,'convidar',{papel:'observador'});
  await equipe(leitor,'entrar',convite);
  const gestor=await equipe(dono,'consultar');
  assert.equal(gestor.eventos[0].acao,'entrar');
  assert.equal(gestor.eventos[0].autor,leitor);
  assert.ok(!JSON.stringify(gestor.eventos).includes(codigo));
  assert.ok(!JSON.stringify(gestor.eventos).includes('@'));
  assert.equal((await equipe(leitor,'consultar')).eventos,null);
  await assert.rejects(equipe(outro,'consultar'));
  await assert.rejects(equipe(leitor,'papel',{membro:leitor,papel:'admin'}));
  const publicar=()=>equipe(leitor,'presenca',{projeto,agentes:[{funcao:'qa',estado:'executando'}]});
  await assert.rejects(publicar());
  await equipe(admin,'acesso',{projeto,membro:leitor,acesso:'colaborador'});
  await publicar();
  await assert.rejects(equipe(leitor,'presenca',{projeto,agentes:[{funcao:'qa',estado:'erro',texto:'sigilo'}]}));
  assert.equal((await equipe(dono,'consultar')).projetos[0].presencas[0].usuario,leitor);
  const expirado=await equipe(dono,'convidar',{papel:'observador'});
  await expirar();
  await assert.rejects(equipe(outro,'entrar',expirado));
  assert.equal((await equipe(dono,'consultar')).projetos[0].presencas.length,0);
  await publicar();
  await equipe(dono,'acesso',{projeto,membro:leitor,acesso:'nenhum'});
  assert.equal((await equipe(leitor,'consultar')).projetos.length,0);
  assert.equal((await equipe(dono,'consultar')).projetos[0].presencas.length,0);
  await assert.rejects(publicar());
  await equipe(dono,'papel',{membro:leitor,papel:'colaborador'});
  await assert.rejects(publicar());
  await equipe(dono,'acesso',{projeto,membro:leitor,acesso:'herdar'});
  await publicar();
  await equipe(leitor,'pausar',{projeto});
  assert.equal((await equipe(dono,'consultar')).projetos[0].presencas.length,0);
  await equipe(admin,'remover',{membro:leitor});
  await assert.rejects(equipe(leitor,'consultar'));
  const revogavel=await equipe(dono,'convidar',{papel:'observador'});
  await equipe(dono,'revogar',{convite:(await equipe(dono,'consultar')).convites[0].id});
  await assert.rejects(equipe(leitor,'entrar',revogavel));
  await assert.rejects(equipe(admin,'excluir'));
  await equipe(dono,'excluir');
  assert.equal((await rpc(admin,'listar')).espacos.length,0);
});

test('SDK Supabase · OAuth gera PKCE, limita o retorno ao caminho local e encerra ao cancelar',{timeout:12000},async()=>{
  const config={url:'https://dominio-de-teste.supabase.co',chave:'sb_publishable_somente_teste_local'};
  const desligado=criarConta({dir:'.',cofre:{isEncryptionAvailable:()=>false},config});
  assert.match((await desligado.executar({acao:'google'})).erro,/cofre/);
  const cofre={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'gnome_libsecret'};
  const {promise,resolve}=Promise.withResolvers();
  const conta=criarConta({dir:'.',cofre,config,abrir:async url=>resolve(new URL(url))});
  const login=conta.executar({acao:'google'});
  const destino=await Promise.race([promise,login]);
  try{
    assert.ok(destino instanceof URL);
    assert.equal(destino.origin,config.url);
    assert.equal(destino.searchParams.get('provider'),'google');
    assert.equal(destino.searchParams.get('code_challenge_method')?.toLowerCase(),'s256');
    assert.ok(destino.searchParams.get('code_challenge'));
    const retorno=new URL(destino.searchParams.get('redirect_to'));
    assert.equal(retorno.hostname,'127.0.0.1');
    assert.match(retorno.pathname,/^\/ayllu\/[0-9a-f-]+$/);
    assert.equal((await fetch(new URL('/outra-rota',retorno))).status,404);
  }finally{await conta.executar({acao:'cancelar'});}
  assert.equal((await login).ok,false);
  assert.equal((await conta.executar({acao:'estado'})).dados.perfil,null);
});

test('A equipe recusa contas inativas e valida os campos dentro do banco',async t=>{
  const {ids,rpc,bloquear}=await bancoEspacos(t);
  const [dono,membro]=ids;
  const {id:espaco}=await rpc(dono,'criar',{nome:'Equipe'});
  await assert.rejects(rpc(dono,'projeto',{espaco,nome:'  '}),/Nome inválido/);
  await assert.rejects(rpc(dono,'convidar',{espaco,papel:'observador',email:'@exemplo'}),/E-mail inválido/);
  const convite=await rpc(dono,'convidar',{espaco,papel:'observador'});
  await rpc(membro,'entrar',convite);
  await assert.rejects(rpc(dono,'acesso',{espaco,membro,projeto:randomUUID(),acesso:'herdar'}),/Acesso inválido/);
  for(const [i,modo] of ['banida','removida','pendente','anonima'].entries()){
    await bloquear(ids[i],modo);
    await assert.rejects(rpc(ids[i],'listar'),/Conta indisponível/);
    await assert.rejects(rpc(ids[i],'consultar',{espaco}),/Conta indisponível/);
  }
});

test('PostgreSQL local · perfis @handle, convidar por @handle e notificações persistentes',async t=>{
  const {ids:[dono,convidado,recusou,expiradoUser],rpc,expirar}=await bancoEspacos(t);
  const inicial=await rpc(dono,'perfilConsultar');
  assert.equal(inicial.perfil,null);
  assert.match(inicial.sugerido,/^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/);

  await assert.rejects(rpc(dono,'perfilSalvar',{handle:'ab'}),/Handle inválido/);
  await assert.rejects(rpc(dono,'perfilSalvar',{handle:'-abc'}),/Handle inválido/);

  const espaco=(await rpc(dono,'criar',{nome:'Núcleo'})).id;
  const salvoDono=await rpc(dono,'perfilSalvar',{handle:'Ana.Dev',nome:'Ana Silva'});
  assert.equal(salvoDono.perfil.handle,'ana.dev');
  assert.equal(salvoDono.perfil.nome,'Ana Silva');

  const detalhesDono=await rpc(dono,'consultar',{espaco});
  assert.equal(detalhesDono.membros[0].nome,'Ana Silva');
  assert.equal(detalhesDono.membros[0].handle,'ana.dev');

  // Unicidade case-insensitive (23505 não é engolido)
  await assert.rejects(
    rpc(convidado,'perfilSalvar',{handle:'ANA.DEV',nome:'Outro'}),
    err=>err.code==='23505'
  );

  // Mesmo usuário pode atualizar o próprio nome/handle
  const atualizadoDono=await rpc(dono,'perfilSalvar',{handle:'ana.dev',nome:'Ana S.'});
  assert.equal(atualizadoDono.perfil.nome,'Ana S.');
  assert.equal((await rpc(dono,'consultar',{espaco})).membros[0].nome,'Ana S.');

  await rpc(convidado,'perfilSalvar',{handle:'bruno_qa',nome:'Bruno QA'});
  await rpc(recusou,'perfilSalvar',{handle:'carla-ui',nome:'Carla UI'});
  await rpc(expiradoUser,'perfilSalvar',{handle:'diego.ops',nome:'Diego Ops'});

  await assert.rejects(rpc(dono,'convidarHandle',{espaco,papel:'colaborador',handle:'inexistente'}),/Usuario nao encontrado/);
  await assert.rejects(rpc(dono,'convidarHandle',{espaco,papel:'colaborador',handle:'ana.dev'}),/Integrante ja participa/);

  // Convidar por @handle e aceitar via notificações
  const inv1=await rpc(dono,'convidarHandle',{espaco,papel:'admin',handle:'BRUNO_QA'});
  assert.equal(inv1.handle,'bruno_qa');
  assert.ok(inv1.convite);

  const caixa1=await rpc(convidado,'notificacoes');
  assert.equal(caixa1.naoLidas,1);
  assert.equal(caixa1.notificacoes.length,1);
  assert.equal(caixa1.notificacoes[0].tipo,'convite_espaco');
  assert.equal(caixa1.notificacoes[0].estado,'pendente');
  assert.equal(caixa1.notificacoes[0].dados.espacoNome,'Núcleo');
  assert.equal(caixa1.notificacoes[0].dados.papel,'admin');
  assert.equal(caixa1.notificacoes[0].dados.remetenteHandle,'ana.dev');
  assert.equal(caixa1.notificacoes[0].lidaEm,null);

  await rpc(convidado,'marcarNotificacao',{id:caixa1.notificacoes[0].id});
  const caixa1Lida=await rpc(convidado,'notificacoes');
  assert.equal(caixa1Lida.naoLidas,0);
  assert.ok(caixa1Lida.notificacoes[0].lidaEm);

  const aceito=await rpc(convidado,'responderConvite',{notificacao:caixa1.notificacoes[0].id,decisao:'aceitar'});
  assert.equal(aceito.id,espaco);
  await assert.rejects(rpc(convidado,'responderConvite',{notificacao:caixa1.notificacoes[0].id,decisao:'aceitar'}),/Convite indisponivel/);

  const caixa1Pos=await rpc(convidado,'notificacoes');
  assert.equal(caixa1Pos.notificacoes[0].estado,'aceita');
  assert.equal((await rpc(convidado,'listar')).espacos.length,1);

  // Não permite convidar integrante que já entrou, nem admin convidar admin
  await assert.rejects(rpc(dono,'convidarHandle',{espaco,papel:'colaborador',handle:'bruno_qa'}),/Integrante ja participa/);
  await assert.rejects(rpc(convidado,'convidarHandle',{espaco,papel:'admin',handle:'carla-ui'}),/Sem acesso/);

  // Convidar por @handle e recusar
  await rpc(convidado,'convidarHandle',{espaco,papel:'colaborador',handle:'carla-ui'});
  const caixa2=await rpc(recusou,'notificacoes');
  assert.equal(caixa2.naoLidas,1);
  const rec=await rpc(recusou,'responderConvite',{notificacao:caixa2.notificacoes[0].id,decisao:'recusar'});
  assert.equal(rec.ok,true);
  assert.equal((await rpc(recusou,'listar')).espacos.length,0);
  const caixa2Pos=await rpc(recusou,'notificacoes');
  assert.equal(caixa2Pos.notificacoes[0].estado,'recusada');
  assert.equal(caixa2Pos.naoLidas,0);

  // Convite expirado arquiva automaticamente ao consultar notificações
  await rpc(dono,'convidarHandle',{espaco,papel:'observador',handle:'diego.ops'});
  await expirar();
  const caixa3=await rpc(expiradoUser,'notificacoes');
  assert.equal(caixa3.notificacoes.length,1);
  assert.equal(caixa3.notificacoes[0].estado,'arquivada');
  assert.equal(caixa3.naoLidas,0);
  await assert.rejects(rpc(expiradoUser,'responderConvite',{notificacao:caixa3.notificacoes[0].id,decisao:'aceitar'}),/Convite indisponivel/);

  // marcarNotificacao com todas: true
  await rpc(dono,'convidarHandle',{espaco,papel:'observador',handle:'carla-ui'});
  assert.equal((await rpc(recusou,'notificacoes')).naoLidas,1);
  await rpc(recusou,'marcarNotificacao',{todas:true});
  assert.equal((await rpc(recusou,'notificacoes')).naoLidas,0);

  // Perfil completo: avatar data-URI, cargo, bio, criadoEm, espacosTotal, enriquecimento e busca sem vazar e-mail
  const fotoData='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const salvoCompleto=await rpc(dono,'perfilSalvar',{
    handle:'ana.dev',
    nome:'Ana S.',
    avatarUrl:fotoData,
    cargo:'Arquiteta de Sistemas',
    bio:'Construindo ferramentas locais e colaborativas.'
  });
  assert.equal(salvoCompleto.perfil.avatarUrl,fotoData);
  assert.equal(salvoCompleto.perfil.cargo,'Arquiteta de Sistemas');
  assert.equal(salvoCompleto.perfil.bio,'Construindo ferramentas locais e colaborativas.');
  assert.ok(salvoCompleto.perfil.atualizado);
  assert.ok(salvoCompleto.perfil.criadoEm);

  // Omitir avatarUrl, cargo e bio preserva os valores existentes
  const preservado=await rpc(dono,'perfilSalvar',{handle:'ana.dev',nome:'Ana Silva'});
  assert.equal(preservado.perfil.avatarUrl,fotoData);
  assert.equal(preservado.perfil.cargo,'Arquiteta de Sistemas');
  assert.equal(preservado.perfil.bio,'Construindo ferramentas locais e colaborativas.');

  const consultaCompleta=await rpc(dono,'perfilConsultar');
  assert.equal(consultaCompleta.perfil.avatarUrl,fotoData);
  assert.equal(consultaCompleta.perfil.cargo,'Arquiteta de Sistemas');
  assert.equal(consultaCompleta.perfil.bio,'Construindo ferramentas locais e colaborativas.');
  assert.equal(consultaCompleta.perfil.espacosTotal,1);
  assert.ok(consultaCompleta.perfil.criadoEm);

  // Enriquecimento de membros, convites e notificações com avatar e cargo
  const fotoCarla='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  await rpc(recusou,'perfilSalvar',{handle:'carla-ui',nome:'Carla UI',avatarUrl:fotoCarla,cargo:'Design Engineer'});
  await rpc(dono,'convidarHandle',{espaco,papel:'colaborador',handle:'carla-ui'});

  const detalhesEnriquecidos=await rpc(dono,'consultar',{espaco});
  const membroAna=detalhesEnriquecidos.membros.find(m=>m.handle==='ana.dev');
  assert.equal(membroAna.avatarUrl,fotoData);
  assert.equal(membroAna.cargo,'Arquiteta de Sistemas');
  const conviteCarla=detalhesEnriquecidos.convites.find(c=>c.handle==='carla-ui');
  assert.equal(conviteCarla.avatarUrl,fotoCarla);

  const caixaCarla=await rpc(recusou,'notificacoes');
  assert.equal(caixaCarla.notificacoes[0].dados.remetenteAvatar,fotoData);

  // Validações no banco para avatar, cargo e bio
  await assert.rejects(rpc(dono,'perfilSalvar',{handle:'ana.dev',avatarUrl:'http://invalido.test/a.png'}),/Avatar inválido/);
  await assert.rejects(rpc(dono,'perfilSalvar',{handle:'ana.dev',cargo:'a'.repeat(49)}),/Cargo inválido/);
  await assert.rejects(rpc(dono,'perfilSalvar',{handle:'ana.dev',bio:'b'.repeat(161)}),/Bio inválida/);

  // Limpar avatarUrl com null apaga e continua null ao editar outro campo
  const semAvatar=await rpc(dono,'perfilSalvar',{handle:'ana.dev',avatarUrl:null,cargo:'',bio:null});
  assert.equal(semAvatar.perfil.avatarUrl,null);
  assert.equal(semAvatar.perfil.cargo,null);
  assert.equal(semAvatar.perfil.bio,null);
  const aposEditarNome=await rpc(dono,'perfilSalvar',{handle:'ana.dev',nome:'Ana'});
  assert.equal(aposEditarNome.perfil.avatarUrl,null);

  // buscarPerfis por @handle e nome, sem nunca vazar e-mail
  const buscaHandle=await rpc(convidado,'buscarPerfis',{termo:'@carla'});
  assert.equal(buscaHandle.perfis.length,1);
  assert.equal(buscaHandle.perfis[0].handle,'carla-ui');
  assert.equal(buscaHandle.perfis[0].avatarUrl,fotoCarla);
  assert.equal(buscaHandle.perfis[0].cargo,'Design Engineer');
  assert.equal('email' in buscaHandle.perfis[0],false);
  assert.ok(!JSON.stringify(buscaHandle).includes('example.org'));

  const buscaNome=await rpc(convidado,'buscarPerfis',{termo:'Diego'});
  assert.equal(buscaNome.perfis.length,1);
  assert.equal(buscaNome.perfis[0].handle,'diego.ops');

  const buscaVazia=await rpc(convidado,'buscarPerfis',{termo:'@@@'});
  assert.deepEqual(buscaVazia.perfis,[]);
});
