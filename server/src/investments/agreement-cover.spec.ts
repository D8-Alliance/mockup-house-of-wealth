import { agreementCover, CoverOrder } from './agreement-cover';

const at = (day: number) => new Date(`2026-12-${String(day).padStart(2, '0')}T00:00:00Z`);
const order = (id: string, day: number, extra: Partial<CoverOrder> = {}): CoverOrder => ({ id, orderNumber: `HOW-INV-${id}`, investorUserId: 'U1', poolId: 'P1', akadTermsId: 'T1', createdAt: at(day), status: 'PENDING', agreementRequired: true, ...extra });

describe('agreementCover: one signed agreement per investor, pool and akad terms', () => {
  it('asks for the agreement on the first order', () => {
    expect(agreementCover(order('1', 1), [], [])).toEqual({ status: 'TO_UPLOAD', coveredBy: null });
  });

  it('covers a top-up once the first order\'s agreement is accepted', () => {
    const first = { ...order('1', 1, { status: 'SETTLED' }), copies: [{ status: 'ACCEPTED' }] };
    expect(agreementCover(order('2', 5), [], [first])).toEqual({ status: 'COVERED', coveredBy: 'HOW-INV-1' });
  });

  it('points a top-up at the first order while that agreement is still being signed or checked', () => {
    const first = { ...order('1', 1), copies: [{ status: 'PENDING' }] };
    expect(agreementCover(order('2', 5), [], [first])).toEqual({ status: 'COVERED_PENDING', coveredBy: 'HOW-INV-1' });
  });

  it('needs a new agreement when the akad terms changed, in another pool, or when the earlier order was cancelled', () => {
    const accepted = [{ status: 'ACCEPTED' }];
    expect(agreementCover(order('2', 5), [], [{ ...order('1', 1, { akadTermsId: 'T0' }), copies: accepted }]).status).toBe('TO_UPLOAD');
    expect(agreementCover(order('2', 5), [], [{ ...order('1', 1, { poolId: 'P9' }), copies: accepted }]).status).toBe('TO_UPLOAD');
    expect(agreementCover(order('2', 5), [], [{ ...order('1', 1, { status: 'CANCELLED' }), copies: [] }]).status).toBe('TO_UPLOAD');
  });

  it('keeps an order\'s own accepted agreement, and leaves orders from before agreements alone', () => {
    expect(agreementCover(order('2', 5), [{ status: 'ACCEPTED' }], []).status).toBe('ACCEPTED');
    expect(agreementCover(order('2', 5, { agreementRequired: false }), [], []).status).toBe('NOT_REQUIRED');
  });
});
