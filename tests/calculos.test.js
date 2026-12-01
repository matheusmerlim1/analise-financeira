const { aliquotaIR, dimensionar, distribuirAporte, evolucaoCarteira, indiceAcumulado, rentabilidade } = require('../calculos');

describe('períodos do gráfico', () => {
  const { periodoDisponivel } = require('../calculos');
  test('2 anos vale para ação com ~498 pregões (feriados encurtam o ano)', () => expect(periodoDisponivel(504, 498)).toBe(true));
  test('2 anos não vale para FII com só 1 ano de histórico', () => expect(periodoDisponivel(504, 249)).toBe(false));
  test('1 ano vale com 249 pregões', () => expect(periodoDisponivel(252, 249)).toBe(true));
});

describe('documentos importados', () => {
  const { extratosMovimentacao } = require('../calculos');
  test('taxas e proventos mensais só vêm de extratos de movimentação (não de informe nem de IRPF)', () => {
    const docs = { 'a.pdf': { tipo: 'extrato', taxas: 100 }, 'b.pdf': { taxas: 50 }, 'inf.pdf': { tipo: 'informe' }, 'ir.pdf': { tipo: 'irpf' } };
    expect(extratosMovimentacao(docs).map(e => e.taxas)).toEqual([100, 50]);
  });
});

describe('instituições em liquidação', () => {
  const { instituicaoLiquidada } = require('../calculos');
  test('reconhece CDB do conglomerado Master pelo emissor', () => {
    expect(instituicaoLiquidada({ tipo: 'CDB', inst: 'BANCO MASTER S/A', ativo: 'CDB BANCO MASTER S/A CDB000' })).toMatchObject({ nome: 'conglomerado do Banco Master' });
    expect(instituicaoLiquidada({ tipo: 'CDB', inst: 'MASTER - JUROS MENSAL', ativo: 'CDB' })).not.toBeNull();
    expect(instituicaoLiquidada({ tipo: 'LCA', inst: 'BANCO MASTER DE INVESTIMENTO S.A', ativo: '' })).not.toBeNull();
  });
  test('não confunde com outros bancos nem com ações e COEs', () => {
    expect(instituicaoLiquidada({ tipo: 'CDB', inst: 'BANCO ARBI S/A', ativo: 'CDB' })).toBeNull();
    expect(instituicaoLiquidada({ tipo: 'COE', inst: 'BANCO XP S.A.', ativo: 'COE' })).toBeNull();
    expect(instituicaoLiquidada({ tipo: 'Ação', inst: 'XP', ativo: 'MASTERCARD' })).toBeNull();
  });
});

describe('evolução do patrimônio', () => {
  const eixo = [1, 2, 3];
  test('ação: quantidade de hoje × preço de cada dia; termina no valor atual', () => {
    const r = evolucaoCarteira(eixo, [{ chave: 'AAA3', grupo: 'acoes', v: 200, precos: [8, 9, 10] }]);
    expect(r.ativos.AAA3).toEqual([160, 180, 200]);
    expect(r.total).toEqual([160, 180, 200]);
  });
  test('renda fixa: valor de hoje descontado para trás pelo índice', () => {
    const r = evolucaoCarteira(eixo, [{ chave: 'CDB', grupo: 'pos', v: 121, cresc: [1, 1.1, 1.21] }]);
    expect(r.ativos.CDB.map(x => Math.round(x))).toEqual([100, 110, 121]);
  });
  test('soma por grupo e ignora itens sem valor', () => {
    const r = evolucaoCarteira(eixo, [
      { chave: 'A', grupo: 'acoes', v: 100, precos: [10, 10, 10] }, { chave: 'B', grupo: 'acoes', v: 50, precos: [5, 5, 5] },
      { chave: 'C', grupo: 'pos', v: 0, cresc: [1, 1, 1] }]);
    expect(r.grupos.acoes).toEqual([150, 150, 150]);
    expect(r.ativos.C).toBeUndefined();
  });
  test('com proventos, o passado fica menor (o DY recebido entra como ganho) e o fim continua igual ao valor de hoje', () => {
    const sem = evolucaoCarteira(eixo, [{ chave: 'F', grupo: 'fii', v: 100, precos: [10, 10, 10], dy: .252 }]).total;
    const com = evolucaoCarteira(eixo, [{ chave: 'F', grupo: 'fii', v: 100, precos: [10, 10, 10], dy: .252 }], { proventos: true }).total;
    expect(com[2]).toBeCloseTo(100);
    expect(com[0]).toBeLessThan(sem[0]);
  });
  test('preço faltando no começo usa o primeiro preço conhecido na soma', () => {
    const r = evolucaoCarteira(eixo, [{ chave: 'N', grupo: 'acoes', v: 30, precos: [null, 10, 10] }]);
    expect(r.ativos.N).toEqual([null, 30, 30]);
    expect(r.total).toEqual([30, 30, 30]);
  });
  test('índice acumulado e rentabilidade em %', () => {
    expect(indiceAcumulado(eixo, () => .1)).toEqual([1.1, 1.2100000000000002, 1.3310000000000004]);
    expect(rentabilidade([100, 110, 99]).map(x => Math.round(x))).toEqual([0, 10, -1]);
  });
});

describe('IR regressivo', () => {
  test.each([[1, .225], [180, .225], [181, .20], [360, .20], [361, .175], [720, .175], [721, .15]])('%i dias → %f', (d, a) => {
    expect(aliquotaIR(d)).toBe(a);
  });
});

describe('dimensionar (método trader-budget)', () => {
  test('respeita o teto por ativo e redistribui o excesso', () => {
    const r = dimensionar([{ sym: 'A', w: 8 }, { sym: 'B', w: 1 }, { sym: 'C', w: 1 }], 1000, 400);
    const v = Object.fromEntries(r.linhas.map(x => [x.sym, x.v]));
    expect(v.A).toBe(400);
    expect(v.B + v.C).toBe(600);
    expect(r.sobra).toBe(0);
  });
  test('descarta fatias abaixo do mínimo e repassa o valor', () => {
    const r = dimensionar([{ sym: 'A', w: 99 }, { sym: 'B', w: 1 }], 1000, 1000, 100);
    expect(r.linhas.map(x => x.sym)).toEqual(['A']);
    expect(r.linhas[0].v).toBe(1000);
  });
  test('quando todos batem no teto, devolve a sobra', () => {
    const r = dimensionar([{ sym: 'A', w: 1 }, { sym: 'B', w: 1 }], 1000, 300);
    expect(r.linhas.reduce((s, x) => s + x.v, 0)).toBe(600);
    expect(r.sobra).toBe(400);
  });
  test('teto individual (lim) prevalece sobre o geral', () => {
    const r = dimensionar([{ sym: 'A', w: 1, lim: 100 }, { sym: 'B', w: 1 }], 1000, 1000);
    expect(r.linhas.find(x => x.sym === 'A').v).toBe(100);
  });
});

describe('distribuirAporte', () => {
  test('completa primeiro as classes abaixo do alvo', () => {
    const out = distribuirAporte({ rf: 900, acoes: 100 }, { rf: .5, acoes: .5 }, 400);
    expect(out.acoes).toBe(400);
    expect(out.rf).toBe(0);
  });
  test('depois de cobrir os déficits, segue os pesos do alvo', () => {
    expect(distribuirAporte({ rf: 500, acoes: 500 }, { rf: .5, acoes: .5 }, 200)).toEqual({ rf: 100, acoes: 100 });
  });
});

describe('comparador de aplicações', () => {
  const { compararAplicacoes, avaliarAplicacao } = require('../calculos');
  const cen = { valor: 10000, meses: 24, cdi: .10, selic: .101, ipca: .045, trMes: 0 };
  test('CDB 100% do CDI em 2 anos: IR de 15% sobre o rendimento', () => {
    const r = avaliarAplicacao({ tipo: 'CDB', idx: 'CDI', taxa: 100 }, cen);
    const bruto = 10000 * (Math.pow(1.10, 730 / 365) - 1);
    expect(r.ir).toBeCloseTo(bruto * .15, 0);
    expect(r.final).toBeCloseTo(10000 + bruto * .85, 0);
    expect(r.eqCdb).toBeCloseTo(100, 0);
  });
  test('LCI de 90% do CDI (isenta) ganha de CDB de 100% (tributado) e vence o ranking', () => {
    const { linhas, melhor } = compararAplicacoes([
      { id: 1, tipo: 'CDB', idx: 'CDI', taxa: 100 },
      { id: 2, tipo: 'LCI', idx: 'CDI', taxa: 90 },
      { id: 3, tipo: 'Poupança', idx: '—', taxa: 0 },
    ], cen);
    expect(melhor.id).toBe(2);
    expect(linhas.map(l => l.id)).toEqual([2, 1, 3]);
    expect(linhas[0].difMelhor).toBe(0);
    expect(linhas[2].difMelhor).toBeLessThan(0);
    expect(linhas[0].eqCdb).toBeGreaterThan(100);   // equivale a um CDB acima de 100% do CDI
  });
  test('poupança com Selic acima de 8,5%: 0,5% ao mês + TR, isenta', () => {
    const r = avaliarAplicacao({ tipo: 'Poupança', idx: '—' }, { ...cen, trMes: .001 });
    expect(r.final).toBeCloseTo(10000 * Math.pow(1.006, 24), 2);
    expect(r.ir).toBe(0);
  });
  test('fundo DI com taxa de administração rende menos que CDB de mesma taxa (adm + come-cotas)', () => {
    const cdb = avaliarAplicacao({ tipo: 'CDB', idx: 'CDI', taxa: 100 }, cen);
    const fundo = avaliarAplicacao({ tipo: 'Fundo DI / Renda fixa', idx: 'CDI', taxa: 100, adm: 0.5 }, cen);
    expect(fundo.final).toBeLessThan(cdb.final);
    expect(fundo.custos).toBeGreaterThan(0);
    const semAdm = avaliarAplicacao({ tipo: 'Fundo DI / Renda fixa', idx: 'CDI', taxa: 100, adm: 0 }, cen);
    expect(semAdm.final).toBeLessThan(cdb.final);   // só o come-cotas já tira um pouco dos juros compostos
    expect(semAdm.ir).toBeCloseTo(cdb.ir, -1);      // mas o IR total no fim é o mesmo 15%
  });
  test('Tesouro Selic: sem custódia até R$ 10 mil, 0,20% a.a. acima', () => {
    const pouco = avaliarAplicacao({ tipo: 'Tesouro Selic', idx: 'Selic', taxa: 0.1 }, cen);
    const muito = avaliarAplicacao({ tipo: 'Tesouro Selic', idx: 'Selic', taxa: 0.1 }, { ...cen, valor: 50000 });
    expect(pouco.custos).toBeCloseTo(0, 5);
    expect(muito.custos).toBeGreaterThan(0);
  });
  test('IPCA+ usa a inflação esperada; taxa líquida não paga IR', () => {
    const ipca = avaliarAplicacao({ tipo: 'Tesouro IPCA+', idx: 'IPCA', taxa: 6 }, cen);
    expect(ipca.real).toBeGreaterThan(0.04);
    const outro = avaliarAplicacao({ tipo: 'Outro (taxa líquida)', idx: 'Líquida', taxa: 10 }, cen);
    expect(outro.final).toBeCloseTo(10000 * Math.pow(1.10, 730 / 365), 2);
    expect(outro.ir).toBe(0);
  });
  test('LCI com prazo menor que a carência vai para o fim e não pode ser a melhor', () => {
    const { linhas, melhor } = compararAplicacoes([
      { id: 'lci', tipo: 'LCI', idx: 'CDI', taxa: 120 },
      { id: 'cdb', tipo: 'CDB', idx: 'CDI', taxa: 100 },
    ], { ...cen, meses: 6 });
    expect(melhor.id).toBe('cdb');
    expect(linhas.at(-1).id).toBe('lci');
    expect(linhas.at(-1).avisos.join(' ')).toMatch(/12 meses/);
  });
  test('avisos: FGC acima de 250 mil e marcação a mercado', () => {
    const r = avaliarAplicacao({ tipo: 'CDB', idx: 'CDI', taxa: 100 }, { ...cen, valor: 300000 });
    expect(r.avisos.join(' ')).toMatch(/FGC/);
    const pre = avaliarAplicacao({ tipo: 'Tesouro Prefixado', idx: 'Pré', taxa: 13 }, cen);
    expect(pre.avisos.join(' ')).toMatch(/vencimento/);
  });
});

describe('aplicações descritas em texto (lidas pela IA)', () => {
  const { normalizarAplicacaoIA, rankearEficiencia } = require('../calculos');
  const padrao = { valor: 10000, meses: 24 };
  const taxas = () => ({ cdi: .10, selic: .101, ipca: .045, trMes: 0 });
  test('tipo ou indexador desconhecido vira algo válido; valor e prazo faltando usam o padrão', () => {
    const a = normalizarAplicacaoIA({ descricao: 'cripto', tipo: 'Bitcoin', idx: 'X', taxa: 20, valor: 0, meses: 0 }, padrao);
    expect(a).toMatchObject({ tipo: 'Outro (taxa líquida)', idx: 'Líquida', taxa: 20, valor: 10000, meses: 24, valorInformado: false });
    const b = normalizarAplicacaoIA({ descricao: 'Tesouro', tipo: 'Tesouro Selic', idx: 'CDI', taxa: 0, valor: 5000, meses: 12 }, padrao);
    expect(b).toMatchObject({ idx: 'Selic', taxa: 0.1, valor: 5000, meses: 12, valorInformado: true });
    expect(normalizarAplicacaoIA({ tipo: 'Fundo DI / Renda fixa', idx: 'CDI', taxa: 100 }, padrao).adm).toBe(0.5);
  });
  test('ranking por rendimento líquido ao ano, mesmo com valores e prazos diferentes', () => {
    const { linhas, melhor } = rankearEficiencia([
      { descricao: 'poupança', tipo: 'Poupança', idx: '—', valor: 8000, meses: 0 },
      { descricao: 'CDB Inter', tipo: 'CDB', idx: 'CDI', taxa: 110, valor: 20000, meses: 36 },
      { descricao: 'LCI', tipo: 'LCI', idx: 'CDI', taxa: 100, valor: 15000, meses: 24 },
    ], padrao, taxas);
    expect(melhor.descricao).toBe('LCI');                       // 100% isento > 110% tributado (≈ 94% líquido) > poupança
    expect(linhas.map(l => l.descricao)).toEqual(['LCI', 'CDB Inter', 'poupança']);
    expect(linhas[1].valor).toBe(20000);
    expect(linhas[1].meses).toBe(36);
    expect(linhas[0].liqAA).toBeGreaterThan(linhas[1].liqAA);
  });
});
