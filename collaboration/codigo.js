import { z } from 'zod';

// O servidor de salas pode rodar sem o backend de projetos. Valide nos dois
// extremos, inclusive para clientes que não passaram pela prévia do Electron.
const sensivel = /^(?:\.git|\.ayllu|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.config|\.npmrc|\.pypirc|\.netrc|\.authinfo|\.gitconfig|\.git-credentials|\.htpasswd|\.pgpass|\.env(?:rc)?|id_(?:rsa|dsa|ecdsa|ed25519)|kubeconfig|google-services|googleservice-info|service[-_]?account|credentials?|secrets?|passwords?|tokens?)(?:$|[._-])/i;
const extensao = /\.(?:env|pem|key|p8|p12|pfx|ppk|jks|keystore|keychain|mobileprovision|kdbx?|gpg|asc|der|crt|cer|db|sqlite3?|tfstate|tfvars|bak)(?:[.-]|$)/i;
const credencial = /(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|sk_live_|rk_live_|AKIA|ASIA)[\w-]{12,}|(?:api[_-]?key|token|password|senha|secret|access[_-]?key|private[_-]?key)\s*=|-----BEGIN [^-]*PRIVATE KEY-----/i;
const tamanho = valor => Buffer.byteLength(JSON.stringify(valor));

function relativo(texto) {
  const limpo = texto.normalize('NFKC');
  if (/[\\:\p{C}\p{Zl}\p{Zp}]/u.test(limpo) || limpo.startsWith('~/') || credencial.test(limpo)) return false;
  return limpo.split('/').every(parte => {
    const nome = parte.trim().replace(/[. ]+$/, '');
    return nome && !sensivel.test(nome) && !extensao.test(nome) &&
      !/[._-](?:secrets?|credentials?|private[-_]?key|service[-_]?account)(?:$|[._-])/i.test(nome);
  });
}

const branch = z.string().min(1).max(160).refine(valor =>
  relativo(valor) && valor !== '@' && !valor.startsWith('-') && !valor.endsWith('.') &&
  !/[ ~^?*\[]|\.\.|@\{/.test(valor) && valor.split('/').every(p => !p.startsWith('.') && !p.endsWith('.lock')));
const repositorio = z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/)
  .refine(valor => !/\/(?:\.+|\.git)$/.test(valor) && !credencial.test(valor));
// A sugestão só acompanha o acesso individual. Nunca aceita uma URL de clone
// ou argumentos Git do anfitrião, mesmo quando ele usa um servidor próprio.
export const comRepositorio = schema => schema.extend({ repositorio: repositorio.optional() })
  .refine(dados => dados.repositorio === undefined || dados.papel === 'colaborador');
const id = z.uuid().toLowerCase();
const autor = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const em = z.int().nonnegative();
const decisao = z.enum(['aprovado', 'ajustes']);
const arquivos = z.array(z.string().min(1).max(220).refine(relativo)).max(32)
  .refine(nomes => new Set(nomes).size === nomes.length && tamanho(nomes) <= 1200);
const campos = {
  id, repositorio, branch, arquivos,
  commit:z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  parcial:z.boolean(), pr:z.int().positive().max(2147483647).optional(),
  funcao:z.enum(['diretor','frontend','backend','qa','design','prompt','integracao','release','agente']).optional()
};
export const publicacaoCodigo = z.strictObject(campos).refine(dados => tamanho(dados) <= 2048);
export const novoParecer = z.strictObject({ id, decisao });
export const limiteParticipantes = 32;
const parecer = z.strictObject({ autor, em, decisao });
const item = z.strictObject({ ...campos, autor, em, pareceres:z.array(parecer).max(limiteParticipantes) })
  .refine(i => !i.pareceres.some(p => p.autor === i.autor) && new Set(i.pareceres.map(p => p.autor)).size === i.pareceres.length);
export const codigoDaSala = z.strictObject({ itens:z.array(item).max(limiteParticipantes) })
  .refine(({itens}) => new Set(itens.map(i => i.id)).size === itens.length && new Set(itens.map(i => i.autor)).size === itens.length);
