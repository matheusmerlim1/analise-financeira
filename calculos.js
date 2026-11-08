/* Cálculos puros usados pelo app (sem DOM), testados em tests/. */

/* IR regressivo da renda fixa tributada, pelo número de dias */
const aliquotaIR = d => d <= 180 ? .225 : d <= 360 ? .20 : d <= 720 ? .175 : .15;

/* trader-budget: pesos → teto por ativo com redistribuição → descarta fatias abaixo do mínimo → arredonda.
 * x.lim é um teto individual (ex.: descontando o que a pessoa já tem da ação); senão vale `cap`. */
function dimensionar(cands, total, cap, minOrdem = 100) {
  let xs = cands.map(c => ({ ...c }));
  const lim = x => x.lim ?? cap;
  for (let pass = 0; pass < 10; pass++) {
    xs.forEach(x => x.cap = false);
    let resto = total, livres = [...xs];
    while (livres.length) {
      const sw = livres.reduce((s, x) => s + x.w, 0);
      livres.forEach(x => x.v = resto * x.w / sw);
      const over = livres.filter(x => x.v > lim(x));
      if (!over.length) break;
      over.forEach(x => { x.v = lim(x); x.cap = true; resto -= lim(x); });
      livres = livres.filter(x => !x.cap);
    }
    const peq = xs.filter(x => x.v < minOrdem);
    if (!peq.length || peq.length === xs.length) break;
    xs = xs.filter(x => x.v >= minOrdem);
  }
  const usado = xs.reduce((s, x) => s + x.v, 0);
  xs.forEach(x => x.v = Math.floor(x.v));
  const alvo = xs.filter(x => !x.cap).sort((a, b) => b.v - a.v)[0];
  if (alvo) alvo.v += Math.round(usado - xs.reduce((s, x) => s + x.v, 0));
  return { linhas: xs.filter(x => x.v > 0), sobra: Math.max(0, total - usado) };
}

/* aporte sem vender nada: completa primeiro as classes abaixo do alvo; o que sobrar segue os pesos-alvo */
function distribuirAporte(atual, alvo, aporte) {
  const total = Object.values(atual).reduce((a, b) => a + b, 0) + aporte, def = {}, out = {};
  Object.keys(alvo).forEach(k => def[k] = Math.max(0, alvo[k] * total - (atual[k] || 0)));
  const D = Object.values(def).reduce((a, b) => a + b, 0);
  Object.keys(alvo).forEach(k => out[k] = D >= aporte ? aporte * def[k] / (D || 1) : def[k] + (aporte - D) * alvo[k]);
  return out;
}

/* evolução do patrimônio no eixo de datas, com as quantidades de hoje:
 * - item cotado (precos alinhados ao eixo): valor = quantidade de hoje × preço do dia; com proventos, soma o DY diário acumulado
 * - item de renda fixa/fundo: valor de hoje descontado para trás pelo índice de crescimento (CDI do dia × % do CDI, ou taxa pré)
 * itens: [{ chave, grupo, v, precos?: number[], dy?, cresc?: number[] }] — cresc é o índice acumulado alinhado ao eixo (último = hoje) */
function evolucaoCarteira(eixo, itens, opt = {}) {
  const n = eixo.length, total = new Array(n).fill(0), grupos = {}, ativos = {};
  itens.forEach(it => {
    if (!(it.v > 0)) return;
    let s;
    if (it.precos) {
      const ult = it.precos[n - 1], q = ult ? it.v / ult : 0;
      let acum = 0;
      s = it.precos.map((p, i) => {
        if (opt.proventos && it.dy && i > 0) acum += q * (it.precos[i - 1] || 0) * it.dy / 252;
        return p == null ? null : q * p + acum;
      });
      if (opt.proventos && it.dy) { const fim = s[n - 1]; s = s.map(x => x == null ? null : x - (fim - it.v)); }  // termina no valor de hoje
    } else if (it.cresc) {
      const hoje = it.cresc[n - 1];
      s = it.cresc.map(c => it.v * c / hoje);
    } else s = new Array(n).fill(it.v);
    ativos[it.chave] = s;
    const g = grupos[it.grupo] || (grupos[it.grupo] = new Array(n).fill(0));
    s.forEach((x, i) => { const v = x ?? s.find(y => y != null) ?? 0; g[i] += v; total[i] += v; });
  });
  return { total, grupos, ativos };
}
/* índice acumulado a partir de taxas diárias (ex.: CDI do Banco Central em % ao dia), alinhado ao eixo */
function indiceAcumulado(eixo, taxasPorDia, mult = 1) {
  let acc = 1; const out = [];
  eixo.forEach(t => { acc *= 1 + (taxasPorDia(t) || 0) * mult; out.push(acc); });
  return out;
}
/* série em % a partir do primeiro valor válido */
const rentabilidade = s => { const b = s.find(x => x != null && x !== 0); return s.map(x => x == null || !b ? null : (x / b - 1) * 100); };

/* instituições com liquidação decretada pelo Banco Central: o dinheiro de CDB/LCI/LCA depende do FGC */
const LIQUIDADAS = [{ re: /\bMASTER\b|\bLETSBANK\b/i, nome: 'conglomerado do Banco Master', quando: 'novembro de 2025' }];
const TIPOS_BANCARIOS = new Set(['CDB', 'LCI', 'LCA', 'LC', 'RDB']);
const instituicaoLiquidada = h => TIPOS_BANCARIOS.has(h.tipo) ? LIQUIDADAS.find(l => l.re.test(`${h.inst || ''} ${h.ativo || ''}`)) || null : null;

/* um período (em pregões) cabe no histórico? tolera a falta de alguns dias (feriados, ano com menos pregões) */
const periodoDisponivel = (pregoes, historico) => pregoes <= historico * 1.05 + 5;

/* documentos importados que são extratos de movimentação (os antigos não tinham "tipo") */
const extratosMovimentacao = docs => Object.values(docs).filter(e => !e.tipo || e.tipo === 'extrato');

/* ================= simulador de trades =================
 * Método da skill trader-timemachine, adaptado a pregões diários (o site só tem fechamentos):
 * o que teria acontecido com a mesma regra no passado + 10.000 futuros sorteados dos pregões reais. */

/* gerador com semente: mesmos dados e mesma semente dão os mesmos números */
function geradorSemente(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const percentilOrd = (ord, q) => ord[Math.min(ord.length - 1, Math.floor(q * ord.length))];

/* põe uma série (t em segundos) no calendário `dias` (dias desde 1970); pregão sem dado fica null */
function alinharAosDias(dias, t, vals) {
  const pos = new Map(dias.map((d, i) => [d, i])), o = new Array(dias.length).fill(null);
  t.forEach((s, i) => { const j = pos.get(Math.floor(s / 86400)); if (j != null && Number.isFinite(vals[i])) o[j] = vals[i]; });
  return o;
}
const retornosDiarios = p => p.map((v, i) => (i && v > 0 && p[i - 1] > 0) ? v / p[i - 1] - 1 : null);
/* variação diária acima do limite é emenda de série (ex.: JBSS32 "+100%" na troca do ticker), não mercado:
 * descarta tudo antes dela. Em 2 anos, o maior movimento real das ações do site foi de 42%. */
function limparSaltos(p, limite = .6) {
  let corte = 0, ant = null;
  p.forEach((v, i) => { if (v > 0) { if (ant != null && Math.abs(v / p[ant] - 1) > limite) corte = i; ant = i; } });
  return p.map((v, i) => i < corte ? null : v);
}

/* Opera a regra sobre os pregões passados.
 * ativos: [{ sym, precos[], notas[] }], alinhados ao mesmo calendário; custo = ida e volta.
 * Sem olhar o futuro: o sinal da véspera decide a compra, feita no fechamento do dia.
 * Só há fechamentos: a saída é no fechamento do dia que cruzou o stop ou o alvo (perde mais que o stop num gap). */
function simularTrades({ ativos, inicio, valor, stop, alvo, prazo, maxPos, custo = 0, notaMin = .1 }) {
  const fim = ativos[0].precos.length - 1, meio = custo / 2, trades = [], curva = [];
  let caixa = valor, abertas = [];
  const patrimonio = () => caixa + abertas.reduce((s, p) => s + p.qtd * p.ult, 0);
  const fechar = (p, d, preco, motivo) => {
    const recebido = p.qtd * preco * (1 - meio), pago = p.qtd * p.pEntrada * (1 + meio);
    caixa += recebido;
    trades.push({ sym: p.a.sym, iEntrada: p.d, iSaida: d, pEntrada: p.pEntrada, pSaida: preco, qtd: p.qtd, motivo, resultado: recebido - pago, pct: recebido / pago - 1 });
  };
  for (let d = inicio; d <= fim; d++) {
    const saiuHoje = new Set();
    abertas = abertas.filter(p => {
      const preco = p.a.precos[d];
      if (!(preco > 0)) return true;
      p.ult = preco;
      const r = preco / p.pEntrada - 1;
      const motivo = r <= -stop ? 'stop' : r >= alvo ? 'alvo' : d - p.d >= prazo ? 'prazo' : null;   // stop primeiro
      if (!motivo) return true;
      fechar(p, d, preco, motivo); saiuHoje.add(p.a.sym);
      return false;
    });
    if (d === fim) { abertas.forEach(p => fechar(p, d, p.ult, 'fim')); abertas = []; }
    else if (abertas.length < maxPos) {
      const porPosicao = patrimonio() / maxPos;
      const cands = ativos
        .filter(a => a.notas[d - 1] != null && a.notas[d - 1] >= notaMin && a.precos[d] > 0 && !saiuHoje.has(a.sym) && !abertas.some(p => p.a === a))
        .sort((x, y) => y.notas[d - 1] - x.notas[d - 1] || (x.sym < y.sym ? -1 : 1));
      for (const a of cands) {
        if (abertas.length >= maxPos) break;
        const preco = a.precos[d], qtd = Math.floor(Math.min(porPosicao, caixa) / (preco * (1 + meio)));   // ações inteiras
        if (qtd < 1) continue;
        caixa -= qtd * preco * (1 + meio);
        abertas.push({ a, d, pEntrada: preco, qtd, ult: preco });
      }
    }
    curva.push(patrimonio());
  }
  let pico = valor, maxQueda = 0;
  curva.forEach(v => { pico = Math.max(pico, v); maxQueda = Math.min(maxQueda, v / pico - 1); });
  return { valorFinal: caixa, retorno: caixa / valor - 1, curva, trades, maxQueda, acerto: trades.length ? trades.filter(t => t.resultado > 0).length / trades.length : null };
}

/* Futuros possíveis, como a Time Machine: cada futuro sorteia pregões reais do passado.
 * Sorteia a mesma data para todas as ações, o que mantém o quanto elas sobem e caem juntas.
 * ativos: [{ sym, ret[] }]; dias = prazo de cada trade. */
function simularFuturos({ ativos, valor, stop, alvo, dias, custo = 0, replays = 10000, seed = 19 }) {
  const n = ativos.length, pool = [];
  for (let i = 0; i < ativos[0].ret.length; i++) if (ativos.every(a => Number.isFinite(a.ret[i]))) pool.push(i);
  if (pool.length < 20) return { erro: `Só ${pool.length} pregões em comum entre as ações escolhidas; são necessários pelo menos 20.` };
  const rnd = geradorSemente(seed), liquido = (1 - custo / 2) / (1 + custo / 2);
  const caminhos = Array.from({ length: dias + 1 }, () => new Float64Array(replays));
  const porAtivo = ativos.map(a => ({ sym: a.sym, alvo: 0, stop: 0, nenhum: 0, positivo: 0, somaR: 0, finais: new Float64Array(replays) }));
  const fator = new Float64Array(n), estado = new Uint8Array(n);
  for (let r = 0; r < replays; r++) {
    fator.fill(1); estado.fill(0); caminhos[0][r] = valor;
    for (let k = 1; k <= dias; k++) {
      const j = pool[Math.floor(rnd() * pool.length)];
      let soma = 0;
      for (let a = 0; a < n; a++) {
        if (!estado[a]) {
          fator[a] *= 1 + ativos[a].ret[j];
          if (fator[a] - 1 <= -stop) estado[a] = 2; else if (fator[a] - 1 >= alvo) estado[a] = 1;
        }
        soma += fator[a];
      }
      caminhos[k][r] = valor * soma / n * liquido;
    }
    for (let a = 0; a < n; a++) {
      const pa = porAtivo[a], res = fator[a] * liquido - 1;
      pa.finais[r] = res; pa.somaR += res / stop;
      if (estado[a] === 1) pa.alvo++; else if (estado[a] === 2) pa.stop++; else pa.nenhum++;
      if (res > 0) pa.positivo++;
    }
  }
  const bandas = caminhos.map(c => { const o = c.slice().sort(); return { p5: percentilOrd(o, .05), p50: percentilOrd(o, .5), p95: percentilOrd(o, .95) }; });
  const finais = caminhos[dias], fim = bandas[dias];
  let lucro = 0; for (let r = 0; r < replays; r++) if (finais[r] > valor) lucro++;
  const linhas = porAtivo.map(pa => ({ sym: pa.sym, pAlvo: pa.alvo / replays, pStop: pa.stop / replays, pNenhum: pa.nenhum / replays, pPositivo: pa.positivo / replays, mediana: percentilOrd(pa.finais.slice().sort(), .5), rMedio: pa.somaR / replays }));
  const media = k => linhas.reduce((s, l) => s + l[k], 0) / n;
  return { replays, seed, pregoes: pool.length, dias, bandas, linhas, chanceLucro: lucro / replays, mediana: fim.p50 / valor - 1, p5: fim.p5 / valor - 1, p95: fim.p95 / valor - 1, valorMediano: fim.p50, total: { pAlvo: media('pAlvo'), pStop: media('pStop'), pNenhum: media('pNenhum'), rMedio: media('rMedio') } };
}

/* O veredito da Time Machine: entre os futuros que tocaram um lado, o alvo veio antes mais do que precisa para empatar? */
function leituraFuturos({ pAlvo, pStop, pNenhum, rMedio }, r, dias) {
  const p = x => (x * 100).toFixed(1).replace('.', ',') + '%', p0 = x => (x * 100).toFixed(0) + '%', notas = [];
  if (pAlvo + pStop <= 0) return { titulo: `Nenhum futuro tocou o alvo ou o stop em ${dias} pregões: o preço final decide todos.`, notas };
  const parte = pAlvo / (pAlvo + pStop), empate = 1 / (1 + r), gap = parte - empate, umR = Math.abs(r - 1) < .005;
  const cab = Math.abs(gap) < .05 ? (umR ? 'Perto de cara ou coroa' : 'Perto do empate')
    : Math.abs(gap) < .15 ? (gap > 0 ? 'Inclina para o alvo' : 'Inclina para o stop')
      : (gap > 0 ? 'Forte inclinação para o alvo' : 'Forte inclinação para o stop');
  const odds = `alvo antes ${p(pAlvo)} × stop antes ${p(pStop)}`;
  const titulo = umR ? `${cab}: ${odds}.` : `${cab}: com alvo de ${String(+r.toFixed(2)).replace('.', ',')}× o risco, o alvo precisa vir antes em ${p0(empate)} dos futuros que tocaram um lado; veio em ${p0(parte)} (${odds}).`;
  if (pNenhum > .4) notas.push(`${p(pNenhum)} dos futuros não tocaram nenhum dos dois em ${dias} pregões; o preço final decide esses.`);
  if (Math.abs(gap) >= .05 && rMedio && (rMedio > 0) !== (gap > 0)) notas.push(`O resultado médio é ${rMedio > 0 ? '+' : ''}${rMedio.toFixed(2).replace('.', ',')}× o risco mesmo assim: os futuros que não tocaram nenhum lado puxam para o outro sentido.`);
  return { titulo, notas };
}

if (typeof module !== 'undefined') module.exports = { aliquotaIR, dimensionar, distribuirAporte, evolucaoCarteira, indiceAcumulado, rentabilidade, instituicaoLiquidada, extratosMovimentacao, periodoDisponivel, geradorSemente, percentilOrd, alinharAosDias, retornosDiarios, limparSaltos, simularTrades, simularFuturos, leituraFuturos };
