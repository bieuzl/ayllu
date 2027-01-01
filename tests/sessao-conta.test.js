import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {criarConta,metodosEntrada} from '../electron/conta.js';

// Exercita a ponte e o SDK sem enviar credenciais ou e-mail a um serviço externo.
const config={url:'https://teste.invalid',chave:'sb_publishable_somente_teste_local'};
test('A entrada oferece exclusivamente os métodos GitHub e Google ativos e comunica a indisponibilidade', async()=>{
  assert.deepEqual(await metodosEntrada(null),['github']);
  assert.deepEqual(await metodosEntrada(config,async(url,opcoes)=>{
    assert.equal(url,config.url+'/auth/v1/settings');
    assert.equal(opcoes.headers.apikey,config.chave);
    assert.equal(opcoes.redirect,'error');
    return Response.json({external:{github:false,google:true,email:true,phone:true}});
  }),['google']);
  assert.deepEqual(await metodosEntrada(config,async()=>Response.json({
    external:{github:true,google:true,email:true,phone:true}
  })),['github','google']);
  await assert.rejects(metodosEntrada(config,async()=>Response.json({external:{email:true}})),/método/);
  await assert.rejects(metodosEntrada(config,async()=>Response.json({external:{}})),/método/);
  await assert.rejects(metodosEntrada(config,async()=>new Response(null,{status:503})),/indisponível/);
});

test('SDK com transporte de teste · renovação, isolamento de tokens e revogação da sessão',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-sessao-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const arquivo=join(dir,'conta-usuario.json');
  const segredos=new Map();
  const cofre={
    getSelectedStorageBackend:()=> 'gnome_libsecret',isEncryptionAvailable:()=>true,
    encryptString:txt=>{const id=randomUUID();segredos.set(id,txt);return Buffer.from(id);},
    decryptString:b=>segredos.get(b.toString())
  };
  const user={id:randomUUID(),email:'perfil@example.org',user_metadata:{user_name:'Perfil'}};
  let renovacoes=0,revogado=false;
  const resposta=()=>Response.json({user,access_token:'acesso-local',token_type:'bearer',expires_in:3600,refresh_token:'renovacao-'+renovacoes});
  t.mock.method(globalThis,'fetch',async(url,opcoes)=>{
    const destino=new URL(url);
    assert.equal(destino.origin,config.url);
    switch(destino.pathname){
      case '/auth/v1/verify':return resposta();
      case '/auth/v1/user':return Response.json(user);
      case '/auth/v1/token':
        assert.equal(JSON.parse(opcoes.body).refresh_token,'renovacao-'+renovacoes);
        renovacoes++;
        return resposta();
      case '/rest/v1/rpc/ayllu_espacos':
        if(revogado)return Response.json({code:'PGRST301',message:'JWT expirado'},{status:401});
        return Response.json({espacos:[]});
      default:throw Error('Rota inesperada');
    }
  });
  const criar=()=>criarConta({dir,config,cofre});
  const primeira=criar();
  const login=await primeira.executar({acao:'verificar',email:user.email,token:'123456'});
  assert.equal(login.ok,true);
  assert.doesNotMatch(JSON.stringify(login)+readFileSync(arquivo,'utf8'),/renovacao-|acesso-local/);
  for(let i=1;i<=2;i++){
    const app=criar();
    assert.equal((await app.executar({acao:'estado'})).dados.perfil?.id,user.id);
    assert.equal(renovacoes,i);
    assert.equal((await app.executar({acao:'listar'})).ok,true);
    if(i===2){
      revogado=true;
      assert.equal((await app.executar({acao:'listar'})).sessaoEncerrada,true);
      assert.equal(existsSync(arquivo),false);
      assert.equal((await app.executar({acao:'estado'})).dados.perfil,null);
    }
  }
});

test('O link de e-mail usa PKCE, retorna ao aplicativo e fecha a porta local', {timeout:10000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-retorno-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const cofre={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'gnome_libsecret',encryptString:()=>Buffer.from('cofre')};
  const user={id:randomUUID(),email:'conta@example.org',user_metadata:{}};
  const conectar=globalThis.fetch;
  let retorno,desafio,verificador;
  t.mock.method(globalThis,'fetch',async(url,opcoes)=>{
    const destino=new URL(url);
    assert.equal(destino.origin,config.url);
    const corpo=opcoes.body&&JSON.parse(opcoes.body);
    if(destino.pathname==='/auth/v1/otp'){
      retorno=new URL(destino.searchParams.get('redirect_to'));
      desafio=corpo.code_challenge;
      assert.equal(corpo.code_challenge_method,'s256');
      return Response.json({});
    }
    if(destino.pathname==='/auth/v1/token'){
      verificador=corpo.code_verifier;
      assert.equal(corpo.auth_code,'codigo-de-teste');
      return Response.json({user,access_token:'teste',token_type:'bearer',expires_in:3600,refresh_token:'teste'});
    }
    if(destino.pathname==='/auth/v1/user')return Response.json(user);
    throw Error('Destino inesperado');
  });
  const conta=criarConta({dir,cofre,config});
  t.after(()=>conta.cancelar());
  const aviso=Promise.withResolvers();
  const login=conta.executar({acao:'email',email:user.email},aviso.resolve);
  assert.equal(await Promise.race([login,aviso.promise]),'email-enviado');
  assert.ok(desafio);
  assert.equal(retorno.hostname,'127.0.0.1');
  assert.match(retorno.pathname,/^\/ayllu\/[0-9a-f-]+$/);
  assert.equal((await conectar(new URL('/incorreto',retorno))).status,404);
  const res=await conectar(new URL('?code=codigo-de-teste',retorno));
  assert.equal(res.status,200);
  assert.ok(!(await res.text()).includes('codigo-de-teste'));
  assert.equal((await login).dados.perfil.id,user.id);
  assert.ok(verificador);
  await assert.rejects(conectar(retorno));
});

test('GitHub OAuth usa PKCE, foca o aplicativo, cifra a sessão e acessa equipes', {timeout:10000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-github-oauth-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const arquivo=join(dir,'conta-usuario.json');
  const configGithub={url:'https://teste.supabase.co',chave:'sb_publishable_somente_teste_local'};
  const segredos=new Map();
  const cofre={
    getSelectedStorageBackend:()=> 'gnome_libsecret',isEncryptionAvailable:()=>true,
    encryptString:txt=>{const id=randomUUID();segredos.set(id,txt);return Buffer.from(id);},
    decryptString:b=>segredos.get(b.toString())
  };
  const user={id:randomUUID(),email:'colaboradora@example.org',user_metadata:{user_name:'colaboradora-gh'}};
  const conectar=globalThis.fetch;
  let verificador,rpcChamada=0;
  t.mock.method(globalThis,'fetch',async(url,opcoes)=>{
    const destino=new URL(url);
    assert.equal(destino.origin,configGithub.url);
    const corpo=opcoes.body&&JSON.parse(opcoes.body);
    if(destino.pathname==='/auth/v1/token'){
      verificador=corpo.code_verifier;
      assert.equal(corpo.auth_code,'gh-code-123');
      return Response.json({user,access_token:'gh-acesso-local',token_type:'bearer',expires_in:3600,refresh_token:'gh-renovacao-local'});
    }
    if(destino.pathname==='/auth/v1/user')return Response.json(user);
    if(destino.pathname==='/rest/v1/rpc/ayllu_espacos'){
      if(corpo?.pedido?.acao==='perfilConsultar'){
        return Response.json({perfil:{handle:'col-gh',nome:'colaboradora-gh',provedor:'github',avatarUrl:null},sugerido:'colaboradora-gh'});
      }
      rpcChamada++;
      assert.deepEqual(corpo,{pedido:{acao:'listar'}});
      return Response.json({espacos:[]});
    }
    throw Error('Destino inesperado: '+destino.pathname);
  });
  let focos=0;
  const abertura=Promise.withResolvers();
  const conta=criarConta({
    dir,
    cofre,
    config:configGithub,
    abrir:async url=>{abertura.resolve(url);},
    focar:()=>{focos++;}
  });
  t.after(()=>conta.cancelar());
  const login=conta.executar({acao:'github'});
  const urlAutorizacao=new URL(await Promise.race([login,abertura.promise]));
  assert.equal(urlAutorizacao.origin,configGithub.url);
  assert.equal(urlAutorizacao.pathname,'/auth/v1/authorize');
  assert.equal(urlAutorizacao.searchParams.get('provider'),'github');
  assert.equal(urlAutorizacao.searchParams.get('scopes'),'read:user user:email');
  assert.equal(urlAutorizacao.searchParams.get('code_challenge_method'),'s256');
  assert.ok(urlAutorizacao.searchParams.get('code_challenge'));
  const retorno=new URL(urlAutorizacao.searchParams.get('redirect_to'));
  assert.equal(retorno.protocol,'http:');
  assert.equal(retorno.hostname,'127.0.0.1');
  assert.match(retorno.port,/^\d+$/);
  assert.match(retorno.pathname,/^\/ayllu\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const res=await conectar(new URL('?code=gh-code-123',retorno));
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-type')??'',/^text\/html\b/i);
  assert.equal(res.headers.get('content-security-policy'),"default-src 'none'; style-src 'unsafe-inline'; img-src data:");
  const html=await res.text();
  assert.ok(html.includes('Login concluído'));
  assert.ok(html.includes('Sua conta do Ayllu foi conectada. Volte ao aplicativo — você já pode fechar esta aba.'));
  assert.ok(html.includes('Conexão local segura · 127.0.0.1'));
  assert.ok(html.includes('GitHub · Conectado'));
  assert.ok(html.includes('data:image/webp;base64,'));
  assert.ok(html.includes('<svg'));
  assert.ok(!html.includes('gh-code-123'));
  assert.equal(focos,1);
  const resultado=await login;
  assert.equal(resultado.ok,true);
  assert.equal(resultado.dados.githubLocal,false);
  assert.equal(resultado.dados.offline,false);
  assert.equal(resultado.dados.perfil.id,user.id);
  assert.equal(resultado.dados.perfil.origem,'nuvem');
  assert.equal(resultado.dados.perfil.nome,'colaboradora-gh');
  assert.equal(resultado.dados.perfil.handle,'col-gh');
  assert.ok(verificador);
  assert.equal(existsSync(arquivo),true);
  const bruto=readFileSync(arquivo,'utf8');
  assert.doesNotMatch(JSON.stringify(resultado)+bruto,/gh-renovacao-local|gh-acesso-local/);
  const salvo=JSON.parse(bruto);
  assert.equal(cofre.decryptString(Buffer.from(salvo.dados,'base64')),'gh-renovacao-local');
  assert.ok(salvo.cache);
  assert.equal(JSON.parse(cofre.decryptString(Buffer.from(salvo.cache,'base64'))).perfil.handle,'col-gh');
  const lista=await conta.executar({acao:'listar'});
  assert.equal(lista.ok,true);
  assert.deepEqual(lista.dados,{espacos:[]});
  assert.equal(rpcChamada,1);
  await assert.rejects(conectar(retorno));
});

test('Cache offline pós-primeiro-login, listar em cache, reconectar e sair offline', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-offline-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const arquivo=join(dir,'conta-usuario.json');
  const segredos=new Map();
  const cofre={
    getSelectedStorageBackend:()=>'gnome_libsecret',isEncryptionAvailable:()=>true,
    encryptString:txt=>{const id=randomUUID();segredos.set(id,txt);return Buffer.from(id);},
    decryptString:b=>segredos.get(b.toString())
  };
  const user={id:randomUUID(),email:'offline@example.org',created_at:'2026-01-10T12:00:00Z',app_metadata:{provider:'google'},user_metadata:{full_name:'Maria Dev',avatar_url:'https://lh3.googleusercontent.com/oauth-avatar'}};
  const espacoId=randomUUID();
  const espacosServidor=[{id:espacoId,nome:'Equipe Alpha',papel:'proprietario'}];
  const fotoData='data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  let semInternet=false, rejeicaoPermanente=false, renovacoes=0;
  const sessaoResp=()=>Response.json({user,access_token:'tok-'+renovacoes,token_type:'bearer',expires_in:3600,refresh_token:'ref-'+renovacoes});
  t.mock.method(globalThis,'fetch',async(url,opcoes)=>{
    if(semInternet) throw new TypeError('fetch failed');
    const destino=new URL(url);
    const corpo=opcoes.body&&JSON.parse(opcoes.body);
    if(destino.pathname==='/auth/v1/verify') return sessaoResp();
    if(destino.pathname==='/auth/v1/user') return Response.json(user);
    if(destino.pathname==='/auth/v1/token'){
      if(rejeicaoPermanente) return Response.json({error:'invalid_grant',error_description:'Invalid Refresh Token'},{status:400});
      assert.equal(corpo.refresh_token,'ref-'+renovacoes);
      renovacoes++;
      return sessaoResp();
    }
    if(destino.pathname==='/rest/v1/rpc/ayllu_espacos'){
      if(corpo.pedido.acao==='perfilConsultar') return Response.json({perfil:null,sugerido:'maria-dev'});
      if(corpo.pedido.acao==='perfilSalvar') return Response.json({perfil:{
        handle:corpo.pedido.handle,
        nome:corpo.pedido.nome||'Maria Dev',
        provedor:'google',
        avatarUrl:Object.hasOwn(corpo.pedido,'avatarUrl') ? corpo.pedido.avatarUrl : null,
        cargo:Object.hasOwn(corpo.pedido,'cargo') ? (corpo.pedido.cargo || null) : null,
        bio:Object.hasOwn(corpo.pedido,'bio') ? (corpo.pedido.bio || null) : null,
        atualizado:'2027-01-01T12:00:00Z',
        criadoEm:user.created_at
      }});
      if(corpo.pedido.acao==='buscarPerfis') return Response.json({perfis:[{id:user.id,handle:'maria.dev',nome:'Maria Dev',avatarUrl:fotoData,cargo:'Tech Lead',provedor:'google'}]});
      if(corpo.pedido.acao==='listar') return Response.json({espacos:espacosServidor});
      return Response.json({});
    }
    throw Error('Rota inesperada: '+destino.pathname);
  });

  // 1. Login inicial online + salvar perfil completo (avatar data-URI, cargo, bio) + listar espaços para popular cache cifrado
  const online=criarConta({dir,config,cofre});
  const login=await online.executar({acao:'verificar',email:user.email,token:'123456'});
  assert.equal(login.ok,true);
  assert.equal(login.dados.perfil.sugerido,'maria-dev');
  assert.equal(login.dados.perfil.avatarUrl,'https://lh3.googleusercontent.com/oauth-avatar');
  assert.equal(login.dados.perfil.criadoEm,user.created_at);
  const salvoPerfil=await online.executar({
    acao:'perfilSalvar',
    handle:'maria.dev',
    nome:'Maria Dev',
    avatarUrl:fotoData,
    cargo:'Tech Lead',
    bio:'Engenharia desktop'
  });
  assert.equal(salvoPerfil.ok,true);
  const estadoComFoto=await online.executar({acao:'estado'});
  assert.equal(estadoComFoto.dados.perfil.avatarUrl,fotoData);
  assert.equal(estadoComFoto.dados.perfil.cargo,'Tech Lead');
  assert.equal(estadoComFoto.dados.perfil.bio,'Engenharia desktop');
  const buscaOnline=await online.executar({acao:'buscarPerfis',termo:'@maria'});
  assert.equal(buscaOnline.ok,true);
  assert.equal(buscaOnline.dados.perfis[0].handle,'maria.dev');
  const listaOnline=await online.executar({acao:'listar'});
  assert.equal(listaOnline.ok,true);
  assert.deepEqual(listaOnline.dados.espacos,espacosServidor);

  // 2. Reinício sem internet -> restaura perfil e espaços do cache cifrado sem apagar conta-usuario.json
  semInternet=true;
  const appOffline=criarConta({dir,config,cofre});
  const estOffline=await appOffline.executar({acao:'estado'});
  assert.equal(estOffline.ok,true);
  assert.equal(estOffline.dados.offline,true);
  assert.equal(estOffline.dados.perfil.offline,true);
  assert.equal(estOffline.dados.perfil.handle,'maria.dev');
  assert.equal(estOffline.dados.perfil.avatarUrl,fotoData);
  assert.equal(estOffline.dados.perfil.cargo,'Tech Lead');
  assert.match(estOffline.dados.aviso,/Sem internet/);
  assert.equal(existsSync(arquivo),true);

  const listaOffline=await appOffline.executar({acao:'listar'});
  assert.equal(listaOffline.ok,true);
  assert.equal(listaOffline.dados.offline,true);
  assert.deepEqual(listaOffline.dados.espacos,espacosServidor);

  const buscaOffline=await appOffline.executar({acao:'buscarPerfis',termo:'maria'});
  assert.equal(buscaOffline.ok,true);
  assert.deepEqual(buscaOffline.dados,{perfis:[],offline:true});

  const criarOffline=await appOffline.executar({acao:'criar',nome:'Novo'});
  assert.equal(criarOffline.ok,false);
  assert.match(criarOffline.erro,/conectar/i);

  // 3. Internet volta -> reconectar restaura sessão online (offline: false)
  semInternet=false;
  const recon=await appOffline.executar({acao:'reconectar'});
  assert.equal(recon.ok,true);
  assert.equal(recon.dados.offline,false);
  assert.equal(recon.dados.perfil.offline,false);
  assert.equal(renovacoes,1);

  // 4. Sair offline limpa conta-usuario.json e reseta perfil sem travar na rede
  semInternet=true;
  const appOffline2=criarConta({dir,config,cofre});
  assert.equal((await appOffline2.executar({acao:'estado'})).dados.offline,true);
  const saiu=await appOffline2.executar({acao:'sair'});
  assert.equal(saiu.ok,true);
  assert.equal(saiu.dados.perfil,null);
  assert.equal(existsSync(arquivo),false);

  // 5. Rejeição permanente de refresh_token (400 invalid_grant) limpa conta-usuario.json
  semInternet=false;
  const online2=criarConta({dir,config,cofre});
  assert.equal((await online2.executar({acao:'verificar',email:user.email,token:'123456'})).ok,true);
  assert.equal(existsSync(arquivo),true);
  rejeicaoPermanente=true;
  const appRevogado=criarConta({dir,config,cofre});
  const estRev=await appRevogado.executar({acao:'estado'});
  assert.equal(estRev.ok,true);
  assert.equal(estRev.dados.perfil,null);
  assert.equal(estRev.dados.offline,false);
  assert.equal(existsSync(arquivo),false);
});

test('HTTP 401 tenta um refresh antes de invalidar e mapeia erros de @handle e rede', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ayllu-401-retry-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const arquivo=join(dir,'conta-usuario.json');
  const segredos=new Map();
  const cofre={
    getSelectedStorageBackend:()=>'gnome_libsecret',isEncryptionAvailable:()=>true,
    encryptString:txt=>{const id=randomUUID();segredos.set(id,txt);return Buffer.from(id);},
    decryptString:b=>segredos.get(b.toString())
  };
  const user={id:randomUUID(),email:'retry@example.org',user_metadata:{user_name:'retrydev'}};
  let renovacoes=0, tentativasListar=0, falharRedeRpc=false;
  const sessaoResp=()=>Response.json({user,access_token:'jwt-'+renovacoes,token_type:'bearer',expires_in:3600,refresh_token:'rt-'+renovacoes});
  t.mock.method(globalThis,'fetch',async(url,opcoes)=>{
    const destino=new URL(url);
    const corpo=opcoes.body&&JSON.parse(opcoes.body);
    if(destino.pathname==='/auth/v1/verify') return sessaoResp();
    if(destino.pathname==='/auth/v1/user') return Response.json(user);
    if(destino.pathname==='/auth/v1/token'){
      renovacoes++;
      return sessaoResp();
    }
    if(destino.pathname==='/rest/v1/rpc/ayllu_espacos'){
      if(falharRedeRpc) throw new TypeError('fetch failed');
      const acao=corpo.pedido.acao;
      if(acao==='perfilConsultar') return Response.json({perfil:null,sugerido:'retrydev'});
      if(acao==='listar'){
        tentativasListar++;
        if(tentativasListar===1) return Response.json({code:'PGRST301',message:'JWT expirado'},{status:401});
        return Response.json({espacos:[{id:randomUUID(),nome:'Recuperado',papel:'proprietario'}]});
      }
      if(acao==='perfilSalvar') return Response.json({code:'23505',message:'duplicate key'},{status:409});
      if(acao==='convidarHandle'){
        if(corpo.pedido.handle==='naoexiste') return Response.json({code:'P0001',message:'Usuario nao encontrado'},{status:400});
        return Response.json({code:'P0001',message:'Integrante ja participa'},{status:400});
      }
    }
    throw Error('Rota inesperada: '+destino.pathname);
  });

  const conta=criarConta({dir,config,cofre});
  assert.equal((await conta.executar({acao:'verificar',email:user.email,token:'123456'})).ok,true);

  // 401 na 1ª tentativa -> refresh automático -> 2ª tentativa sucede e persiste token rotacionado
  const lista=await conta.executar({acao:'listar'});
  assert.equal(lista.ok,true);
  assert.equal(tentativasListar,2);
  assert.equal(renovacoes,1);
  assert.equal(lista.dados.espacos[0].nome,'Recuperado');
  const salvo=JSON.parse(readFileSync(arquivo,'utf8'));
  assert.equal(cofre.decryptString(Buffer.from(salvo.dados,'base64')),'rt-1');

  // Mapeamento de erros PG para ações de @handle
  const dup=await conta.executar({acao:'perfilSalvar',handle:'ocupado'});
  assert.equal(dup.ok,false);
  assert.match(dup.erro,/já está em uso/);

  const naoEnc=await conta.executar({acao:'convidarHandle',espaco:randomUUID(),papel:'colaborador',handle:'naoexiste'});
  assert.equal(naoEnc.ok,false);
  assert.match(naoEnc.erro,/Nenhuma conta encontrada/);

  const jaPart=await conta.executar({acao:'convidarHandle',espaco:randomUUID(),papel:'colaborador',handle:'membro'});
  assert.equal(jaPart.ok,false);
  assert.match(jaPart.erro,/já faz parte/);

  // Erro de transporte/rede na RPC não invalida a sessão
  falharRedeRpc=true;
  const rede=await conta.executar({acao:'listar'});
  assert.equal(rede.ok,false);
  assert.match(rede.erro,/conectar/i);
  assert.equal(existsSync(arquivo),true);
  assert.equal((await conta.executar({acao:'estado'})).dados.perfil?.id,user.id);
});
