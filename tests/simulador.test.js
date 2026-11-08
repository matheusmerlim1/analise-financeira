const { geradorSemente, percentilOrd, alinharAosDias, retornosDiarios, simularTrades, simularFuturos, leituraFuturos } = require('../calculos');

const base = { inicio: 1, valor: 1000, stop: .05, alvo: .10, prazo: 20, maxPos: 1 };
const nulos = n => new Array(n).fill(null);
/* sinal de compra só no pregão `i` (a compra sai no pregão seguinte) */
const sinalEm = (n, i) => { const o = nulos(n); o[i] = 1; return o; };

describe('sorteio e percentil', () => {
  test('mesma semente, mesmos números', () => {
    const a = geradorSemente(19), b = geradorSemente(19);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  test('sementes diferentes, números diferentes', () => expect(geradorSemente(1)()).not.toBe(geradorSemente(2)()));
  test('fica entre 0 e 1', () => {
    const r = geradorSemente(7);
    for (let i = 0; i < 2000; i++) { const x = r(); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
  test('percentil usa o índice int(q·n) da skill e não estoura', () => {
    expect(percentilOrd([1, 2, 3, 4], .5)).toBe(3);
    expect(percentilOrd([1, 2, 3, 4], 1)).toBe(4);
  });
});

describe('alinhamento das séries', () => {
  test('encaixa pelo dia e deixa null onde não houve pregão', () => {
    expect(alinharAosDias([10, 11, 12], [10 * 86400 + 46800, 12 * 86400 + 46800], [5, 7])).toEqual([5, null, 7]);
  });
  test('retorno não atravessa um buraco na série', () => {
    expect(retornosDiarios([10, 11, null, 12])).toEqual([null, expect.closeTo(.1), null, null]);
  });
});

describe('emenda de série', () => {
  const { limparSaltos } = require('../calculos');
  test('descarta o trecho anterior a um salto impossível', () => expect(limparSaltos([10, 11, 22.5, 23])).toEqual([null, null, 22.5, 23]));
  test('queda real de 42% continua na série', () => expect(limparSaltos([10, 5.8, 6])).toEqual([10, 5.8, 6]));
  test('atravessa pregão sem preço', () => expect(limparSaltos([10, null, 30])).toEqual([null, null, 30]));
  test('série normal não muda', () => expect(limparSaltos([10, 10.5, null, 11])).toEqual([10, 10.5, null, 11]));
});

describe('operações no passado', () => {
  test('não olha o futuro: o sinal de ontem compra no fechamento de hoje', () => {
    const precos = [10, 10, 20, 20, 20];
    const { trades } = simularTrades({ ...base, ativos: [{ sym: 'A', precos, notas: sinalEm(5, 1) }] });
    expect(trades[0].iEntrada).toBe(2);
    expect(trades[0].pEntrada).toBe(20);
  });
  test('alvo atingido encerra com ganho no fechamento daquele dia', () => {
    const r = simularTrades({ ...base, ativos: [{ sym: 'A', precos: [10, 10, 10, 11.5, 11.5], notas: sinalEm(5, 1) }] });
    expect(r.trades[0].motivo).toBe('alvo');
    expect(r.trades[0].pSaida).toBe(11.5);
    expect(r.retorno).toBeCloseTo(.15, 6);
  });
  test('num gap a perda é a real, maior que o stop', () => {
    const r = simularTrades({ ...base, ativos: [{ sym: 'A', precos: [10, 10, 10, 8, 8], notas: sinalEm(5, 1) }] });
    expect(r.trades[0].motivo).toBe('stop');
    expect(r.retorno).toBeCloseTo(-.2, 6);
  });
  test('sai no prazo se não tocou stop nem alvo', () => {
    const r = simularTrades({ ...base, prazo: 2, ativos: [{ sym: 'A', precos: [10, 10, 10, 10.1, 10.2, 10.2], notas: sinalEm(6, 1) }] });
    expect(r.trades[0].motivo).toBe('prazo');
    expect(r.trades[0].iSaida).toBe(4);
  });
  test('posição aberta é encerrada no último pregão', () => {
    const r = simularTrades({ ...base, ativos: [{ sym: 'A', precos: [10, 10, 10, 10.2], notas: sinalEm(4, 1) }] });
    expect(r.trades[0].motivo).toBe('fim');
    expect(r.valorFinal).toBeCloseTo(1020, 6);
  });
  test('o custo sai do resultado na ida e na volta', () => {
    const r = simularTrades({ ...base, custo: .01, ativos: [{ sym: 'A', precos: [10, 10, 10, 10, 10], notas: sinalEm(5, 1) }] });
    expect(r.trades[0].resultado).toBeLessThan(0);
    expect(r.valorFinal).toBeLessThan(1000);
  });
  test('compra só ações inteiras e o resto fica em caixa', () => {
    const r = simularTrades({ ...base, valor: 25, ativos: [{ sym: 'A', precos: [10, 10, 10, 10, 10], notas: sinalEm(5, 1) }] });
    expect(r.trades[0].qtd).toBe(2);
    expect(r.valorFinal).toBeCloseTo(25, 6);
  });
  test('sem dinheiro para 1 ação não opera', () => {
    const r = simularTrades({ ...base, valor: 5, ativos: [{ sym: 'A', precos: [10, 10, 10, 10, 10], notas: sinalEm(5, 1) }] });
    expect(r.trades).toHaveLength(0);
    expect(r.acerto).toBeNull();
    expect(r.retorno).toBe(0);
  });
  test('respeita o máximo de posições e prefere o sinal mais forte', () => {
    const mk = (sym, nota) => ({ sym, precos: [10, 10, 10, 10, 10], notas: [null, nota, null, null, null] });
    const r = simularTrades({ ...base, maxPos: 2, ativos: [mk('A', .3), mk('B', .9), mk('C', .6)] });
    expect(r.trades.map(t => t.sym).sort()).toEqual(['B', 'C']);
  });
  test('sinal abaixo de "Compra" não opera', () => {
    const o = nulos(5); o[1] = .05;
    expect(simularTrades({ ...base, ativos: [{ sym: 'A', precos: [10, 10, 10, 10, 10], notas: o }] }).trades).toHaveLength(0);
  });
  test('pregão sem preço não encerra nem quebra a posição', () => {
    const r = simularTrades({ ...base, ativos: [{ sym: 'A', precos: [10, 10, 10, null, 11.5], notas: sinalEm(5, 1) }] });
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].motivo).toBe('alvo');
    expect(r.valorFinal).toBeCloseTo(1150, 6);
  });
  test('registra a maior queda da curva', () => {
    const r = simularTrades({ ...base, stop: .5, ativos: [{ sym: 'A', precos: [10, 10, 10, 8, 10, 10], notas: sinalEm(6, 1) }] });
    expect(r.maxQueda).toBeCloseTo(-.2, 6);
  });
});

describe('futuros simulados', () => {
  const plano = { valor: 1000, stop: .05, alvo: .10, dias: 20, replays: 500 };
  const fixo = (r, n = 30) => ({ sym: 'A', ret: new Array(n).fill(r) });

  test('mesma semente repete o resultado', () => {
    const r = geradorSemente(3), ret = Array.from({ length: 60 }, () => (r() - .5) * .05);
    const a = simularFuturos({ ...plano, ativos: [{ sym: 'A', ret }] });
    const b = simularFuturos({ ...plano, ativos: [{ sym: 'A', ret }] });
    expect(a).toEqual(b);
  });
  test('só altas: todo futuro bate o alvo', () => {
    const s = simularFuturos({ ...plano, ativos: [fixo(.02)] });
    expect(s.linhas[0].pAlvo).toBe(1);
    expect(s.chanceLucro).toBe(1);
  });
  test('só quedas: todo futuro bate o stop', () => {
    const s = simularFuturos({ ...plano, ativos: [fixo(-.02)] });
    expect(s.linhas[0].pStop).toBe(1);
    expect(s.chanceLucro).toBe(0);
  });
  test('sem tocar nenhum lado, conta como "nenhum"', () => {
    const s = simularFuturos({ ...plano, dias: 2, ativos: [fixo(.001)] });
    expect(s.linhas[0].pNenhum).toBe(1);
  });
  test('as três chances somam 100%', () => {
    const r = geradorSemente(5), ret = Array.from({ length: 80 }, () => (r() - .5) * .08);
    const l = simularFuturos({ ...plano, ativos: [{ sym: 'A', ret }] }).linhas[0];
    expect(l.pAlvo + l.pStop + l.pNenhum).toBeCloseTo(1, 10);
  });
  test('sorteia a mesma data para todas as ações', () => {
    const ret = Array.from({ length: 40 }, (_, i) => i % 2 ? .03 : -.03);
    const s = simularFuturos({ ...plano, dias: 1, stop: .5, alvo: .5, ativos: [{ sym: 'A', ret }, { sym: 'B', ret: ret.map(x => -x) }] });
    expect(s.bandas[1].p5).toBeCloseTo(1000, 6);   // sempre uma sobe e a outra cai no mesmo dia
    expect(s.bandas[1].p95).toBeCloseTo(1000, 6);
  });
  test('recusa com poucos pregões, como a skill', () => {
    expect(simularFuturos({ ...plano, ativos: [fixo(.01, 10)] }).erro).toMatch(/pelo menos 20/);
  });
  test('o custo reduz o resultado', () => {
    const sem = simularFuturos({ ...plano, ativos: [fixo(.002)] }), com = simularFuturos({ ...plano, custo: .01, ativos: [fixo(.002)] });
    expect(com.mediana).toBeLessThan(sem.mediana);
  });
});

describe('veredito', () => {
  test('exemplo da skill: 2R com 24,1% × 50,5% está perto do empate', () => {
    expect(leituraFuturos({ pAlvo: .241, pStop: .505, pNenhum: .254, rMedio: 0 }, 2, 20).titulo).toMatch(/^Perto do empate/);
  });
  test('1R equilibrado é cara ou coroa', () => {
    expect(leituraFuturos({ pAlvo: .294, pStop: .255, pNenhum: .451, rMedio: .03 }, 1, 20).titulo).toMatch(/^Perto de cara ou coroa/);
  });
  test('inclina e inclina forte conforme a distância do empate', () => {
    expect(leituraFuturos({ pAlvo: .6, pStop: .4, pNenhum: 0, rMedio: .2 }, 1, 20).titulo).toMatch(/^Inclina para o alvo/);
    expect(leituraFuturos({ pAlvo: .3, pStop: .7, pNenhum: 0, rMedio: -.4 }, 1, 20).titulo).toMatch(/^Forte inclinação para o stop/);
  });
  test('avisa quando muitos futuros não tocam nenhum lado', () => {
    expect(leituraFuturos({ pAlvo: .29, pStop: .26, pNenhum: .45, rMedio: .03 }, 1, 20).notas[0]).toMatch(/não tocaram/);
  });
  test('avisa quando o resultado médio contradiz a inclinação', () => {
    expect(leituraFuturos({ pAlvo: .1, pStop: .3, pNenhum: .6, rMedio: .2 }, 1, 20).notas.join()).toMatch(/resultado médio/);
  });
  test('sem tocar nenhum lado não dá veredito', () => {
    expect(leituraFuturos({ pAlvo: 0, pStop: 0, pNenhum: 1, rMedio: 0 }, 1, 20).titulo).toMatch(/^Nenhum futuro/);
  });
});
