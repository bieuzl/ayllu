import type { DatabaseSync } from 'node:sqlite';

export type LimitesDia = { chamadasDia?: number; tokensDia?: number };
export const avisoLimiteDia = 'Limite diário do Ayllu atingido. Aguarde a meia-noite ou ajuste os limites em Configurações.';

function limite(valor: number | undefined) {
  if (valor === undefined) return 0;
  return Number.isSafeInteger(valor) && valor >= 0 ? valor : -1;
}

// Um único servidor possui o perfil. Reservar antes da chamada evita ultrapassar
// o número de chamadas mesmo com agentes concorrentes ou após uma queda.
export function criarUsoDiario(db: DatabaseSync, obter: () => LimitesDia, agora = () => new Date()) {
  db.exec('CREATE TABLE IF NOT EXISTS uso_diario (dia TEXT PRIMARY KEY, chamadas INTEGER NOT NULL, tokens INTEGER NOT NULL) STRICT');
  const ler = db.prepare('SELECT chamadas, tokens FROM uso_diario WHERE dia=?');
  const gravar = db.prepare('INSERT INTO uso_diario(dia,chamadas,tokens) VALUES (?,?,?) ON CONFLICT(dia) DO UPDATE SET chamadas=chamadas+excluded.chamadas, tokens=tokens+excluded.tokens');
  let dia = '', chamadas = 0, tokens = 0, falha = false;
  function atualizar() {
    const d = agora();
    const hoje = [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
    if (hoje === dia) return;
    const linha = ler.get(hoje);
    dia = hoje;
    chamadas = Number(linha?.chamadas || 0);
    tokens = Number(linha?.tokens || 0);
  }
  function resumo() {
    atualizar();
    const cfg=obter();
    const maxChamadas=limite(cfg.chamadasDia), maxTokens=limite(cfg.tokensDia);
    const bloqueado = falha || (maxChamadas!==0 && chamadas>=maxChamadas) || (maxTokens!==0 && tokens>=maxTokens);
    return {dia,chamadas,tokens,bloqueado,falha};
  }
  function registrar(data:string, n:number, uso:number) {
    try {
      gravar.run(data,n,uso);
      if (data===dia) { chamadas+=n; tokens+=uso; }
    } catch {
      falha=true;
      throw new Error('Não foi possível gravar o consumo diário. Confira o disco antes de reiniciar o Ayllu.');
    }
  }
  function reservar() {
    if (resumo().bloqueado) throw new Error(avisoLimiteDia);
    registrar(dia,1,0);
    const data=dia;
    return (total:number) => {
      if (total>0 && Number.isSafeInteger(total)) registrar(data,0,total);
    };
  }
  function limpar() {
    db.exec('DELETE FROM uso_diario');
    dia='';
    falha=false;
  }
  return { reservar, resumo, limpar };
}
