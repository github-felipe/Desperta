// Sonda R5: rollback otimista do Switch.
//
// Reproduz a sonda D2 da QA: A e B alternam quase juntos; A falha e B conclui.
// O esperado é [true, false] — o rollback de A não pode desfazer B.
// Exercita as funções REAIS de src/utils/listaAlarmes.ts (compiladas).
//
// Uso: node scripts/harness-lista.cjs <dir-do-build>
const path = require('path');
const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node harness-lista.cjs <dir-do-build>');
  process.exit(2);
}
const { comAtivo, reverterAtivo } = require(path.join(alvo, 'utils/listaAlarmes.js'));

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

const alarme = (id, ativo) => ({ id, ativo });

// ---------- D2: duas mutações em voo, A falha, B conclui ----------
// Estado inicial: ambos ligados.
let lista = [alarme('A', true), alarme('B', true)];

// A: usuário desliga A -> otimista imediato (funcional, sobre o estado atual)
lista = comAtivo(lista, 'A', false);
// B: usuário desliga B antes de a resposta de A voltar
lista = comAtivo(lista, 'B', false);

// B confirma no servidor; A falha. O catch de A roda DEPOIS do sucesso de B,
// com o `alarmes` do fechamento antigo (que ainda tinha B ligado).
const fechamentoAntigo = [alarme('A', true), alarme('B', true)];
// O que o código ANTIGO fazia no catch: setAlarmes(fechamentoAntigo) -> [true,true]
const comoAntes = fechamentoAntigo;
checar('R5: reprodução do defeito antigo (rollback da lista inteira)',
  comoAntes.map((a) => a.ativo).join(',') === 'true,true',
  `estado antigo=[${comoAntes.map((a) => a.ativo).join(',')}]`);

lista = reverterAtivo(lista, 'A', false, true);
checar('R5: rollback de A não desfaz B',
  lista.find((a) => a.id === 'A').ativo === true && lista.find((a) => a.id === 'B').ativo === false,
  `[${lista.map((a) => `${a.id}=${a.ativo}`).join(', ')}]`);

// ---------- escrita otimista não parte de fechamento defasado ----------
let atual = [alarme('A', true), alarme('B', true)];
const fechamento = [alarme('A', true), alarme('B', true)];
// mutação alheia já aplicada ao estado (A desligado), render ainda não refletiu
atual = comAtivo(atual, 'A', false);
// agora B alterna, usando o estado ATUAL (funcional) e não o fechamento
const depois = comAtivo(atual, 'B', false);
checar('R5: escrita otimista preserva mutação alheia já aplicada',
  depois.find((a) => a.id === 'A').ativo === false,
  `A=${depois.find((a) => a.id === 'A').ativo}`);
// o mesmo com o fechamento antigo teria reintroduzido A ligado
const comFechamento = comAtivo(fechamento, 'B', false);
checar('R5: ... e o fechamento defasado teria desfeito (prova do mecanismo)',
  comFechamento.find((a) => a.id === 'A').ativo === true);

// ---------- rollback não sobrescreve intenção mais nova no mesmo switch ----------
let s = [alarme('A', false), alarme('B', true)];
// A foi desligado otimista, falhou; o usuário religou A antes do catch rodar
s = comAtivo(s, 'A', true);
const aposRollbackTardio = reverterAtivo(s, 'A', false, true);
checar('R5: rollback tardio não sobrescreve toque mais novo',
  aposRollbackTardio.find((a) => a.id === 'A').ativo === true,
  `A=${aposRollbackTardio.find((a) => a.id === 'A').ativo}`);

// ---------- rollback normal ainda funciona ----------
let r = [alarme('A', true), alarme('B', true)];
r = comAtivo(r, 'A', false);
r = reverterAtivo(r, 'A', false, true);
checar('R5: rollback normal devolve o valor anterior',
  r.find((a) => a.id === 'A').ativo === true && r.find((a) => a.id === 'B').ativo === true);

// ---------- identidade da lista não é mutada in-place ----------
const original = [alarme('A', true)];
const copia = comAtivo(original, 'A', false);
checar('R5: não muta o array de entrada', original[0].ativo === true && copia[0].ativo === false);
checar('R5: cria objetos novos só para o alvo', copia[0] !== original[0]);

console.log(`\n>>> ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
