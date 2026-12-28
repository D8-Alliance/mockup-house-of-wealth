import { platformFeePct, quarterOverlap, settlementSplit, SplitInput } from './settlement-split';

const base = (over: Partial<SplitInput> = {}): SplitInput => ({
  grossRevenue: 10000, eligibleCosts: 4000, feePct: 1.5, investorSharePct: 70, prior: [], owners: [],
  capital: new Map([['inv-a', 60000], ['inv-b', 40000]]), beneficiaries: new Map(), ...over,
});

describe('settlement split', () => {
  it('pays the costs back to the PDP, takes the fee from the net profit and shares the rest', () => {
    const split = settlementSplit(base());
    expect(split.pdpCostRepayment).toBe(4000);
    expect(split.net).toBe(6000);
    // 1.5% of the 6,000 net profit; the akad split is on the 5,910 left.
    expect(split.platformFee).toBe(90);
    expect(split.investorProfit).toBe(4137);
    expect(split.investors.map((item) => [item.userId, item.amount])).toEqual([['inv-a', 2482.2], ['inv-b', 1654.8]]);
    expect(split.managerProfit).toBe(1773);
    expect(split.pdpProfit).toBe(1773);
    expect(split.payoutTotal).toBe(10000);
    expect(split.kind).toBe('PROFIT');
  });

  it("gives a Musharakah asset owner their share of the manager's part, and the PDP the rest", () => {
    const split = settlementSplit(base({ owners: [{ engagementId: 'ENG-1', ownerUserId: 'owner', akad: 'MUSHARAKAH', profitSharePct: 40 }] }));
    expect(split.ownerProfit).toEqual([{ engagementId: 'ENG-1', ownerUserId: 'owner', sharePct: 40, amount: 709.2 }]);
    expect(split.pdpProfit).toBe(1063.8);
    expect(split.payoutTotal).toBe(10000);
  });

  it('pays Ijarah rent to the owner out of the costs, before the PDP gets the rest of its costs back', () => {
    const split = settlementSplit(base({ owners: [{ engagementId: 'ENG-2', ownerUserId: 'owner', akad: 'IJARAH', rent: 1500 }] }));
    expect(split.ownerRent).toEqual([{ engagementId: 'ENG-2', ownerUserId: 'owner', amount: 1500 }]);
    expect(split.pdpCostRepayment).toBe(2500);
    expect(split.investorProfit).toBe(4137);
    expect(split.payoutTotal).toBe(10000);
    expect(split.problems).toEqual([]);
  });

  it('flags rent larger than the verified costs', () => {
    const split = settlementSplit(base({ eligibleCosts: 1000, owners: [{ engagementId: 'ENG-2', ownerUserId: 'owner', akad: 'IJARAH', rent: 1500 }] }));
    expect(split.problems[0]).toContain('more than the period\'s verified costs');
  });

  it("pays part of an investor's profit to the beneficiaries they named", () => {
    const split = settlementSplit(base({ beneficiaries: new Map([['inv-a', [{ beneficiaryId: 'ben-1', sharePct: 20 }, { beneficiaryId: 'ben-2', sharePct: 10 }]]]) }));
    const a = split.investors.find((item) => item.userId === 'inv-a')!;
    expect(a.amount).toBe(2482.2);
    expect(a.beneficiaries.map((item) => item.amount)).toEqual([496.44, 248.22]);
    expect(a.keeps).toBe(1737.54);
  });

  it('refuses beneficiary shares above 100%', () => {
    const split = settlementSplit(base({ beneficiaries: new Map([['inv-a', [{ beneficiaryId: 'ben-1', sharePct: 80 }, { beneficiaryId: 'ben-2', sharePct: 30 }]]]) }));
    expect(split.problems[0]).toContain('more than 100%');
  });

  it('in a loss period takes no fee and gives all the income to the PDP towards its costs', () => {
    const split = settlementSplit(base({ grossRevenue: 3000, eligibleCosts: 4000 }));
    expect(split.kind).toBe('LOSS');
    expect(split.platformFee).toBe(0);
    expect(split.pdpCostRepayment).toBe(3000);
    expect(split.investorProfit).toBe(0);
    expect(split.payoutTotal).toBe(3000);
  });

  it('keeps the part that recovers earlier losses in the pool', () => {
    const recovering = settlementSplit(base({ prior: [{ kind: 'PROFIT', netProfit: 2000, distributableNet: 2000 }, { kind: 'LOSS', netProfit: -1000, distributableNet: 0 }] }));
    expect(recovering.outcome.lossOffset).toBe(1000);
    // The fee is on the 5,000 shared, not on the 1,000 that recovers the loss.
    expect(recovering.platformFee).toBe(75);
    expect(recovering.payoutTotal).toBe(9000);
  });

  it('reads the fee setting, falling back to 1.5%', () => {
    expect(platformFeePct('2')).toBe(2);
    expect(platformFeePct(null)).toBe(1.5);
    expect(platformFeePct('abc')).toBe(1.5);
    expect(platformFeePct('50')).toBe(1.5);
  });

  it('works out how much of a quarter a smart contract covers', () => {
    expect(quarterOverlap(2026, 1, new Date('2025-01-01'), new Date('2027-01-01'))).toBe(1);
    expect(quarterOverlap(2026, 1, new Date('2026-04-01'), new Date('2027-01-01'))).toBe(0);
    expect(quarterOverlap(2026, 2, new Date('2026-05-16'), new Date('2027-01-01'))).toBeCloseTo(46 / 91, 3);
  });
});
