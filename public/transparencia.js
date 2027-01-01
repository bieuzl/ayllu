// As duas preferências seguem o ciclo normal de rascunho e gravação do Ayllu.
const paineis = [
  { campo: document.getElementById('apr-agentes'), propriedade: 'transparenciaAgentes', variavel: '--transparencia-agentes' },
  { campo: document.getElementById('apr-terminal'), propriedade: 'transparenciaTerminal', variavel: '--transparencia-terminal' }
];
const restaurar = document.getElementById('apr-restaurar-paineis');
const reduzir = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');

function valor(campo, numero) {
  return Number.isFinite(numero) ? Math.max(0, Math.min(Number(campo.max), Math.round(numero))) : Number(campo.defaultValue);
}

export function aplicarTransparencia(aparencia) {
  for (const { campo, propriedade, variavel } of paineis) {
    document.documentElement.style.setProperty(variavel, valor(campo, aparencia[propriedade]) / 100);
  }
}

export function coletarTransparencia(aparencia) {
  for (const { campo, propriedade } of paineis) aparencia[propriedade] = campo.valueAsNumber;
}

function atualizarPrevia() {
  const grupo = document.getElementById('apr-paineis');
  for (const { campo, variavel } of paineis) {
    campo.disabled = reduzir.matches;
    const percentual = (reduzir.matches ? 0 : campo.valueAsNumber) + '%';
    campo.setAttribute('aria-valuetext', percentual);
    document.getElementById(campo.id + '-valor').value = percentual;
    grupo.style.setProperty(variavel, campo.valueAsNumber / 100);
  }
  document.getElementById('apr-paineis-aviso').hidden = !reduzir.matches;
  restaurar.disabled = reduzir.matches || paineis.every(({ campo }) => campo.value === campo.defaultValue);
}

export function preencherTransparencia(aparencia) {
  for (const { campo, propriedade } of paineis) campo.valueAsNumber = valor(campo, aparencia[propriedade]);
  atualizarPrevia();
}

export function iniciarTransparencia(aoAlterar) {
  for (const { campo } of paineis) {
    campo.addEventListener('input', atualizarPrevia);
    campo.addEventListener('change', aoAlterar);
  }
  restaurar.addEventListener('click', () => {
    preencherTransparencia({});
    aoAlterar();
  });
  reduzir.addEventListener('change', atualizarPrevia);
}
