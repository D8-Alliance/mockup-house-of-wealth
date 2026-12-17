import PDFDocument from 'pdfkit';
import { AgreementLayout, drawAgreement, drawFooters } from '../contract-intelligence/agreement-pdf-layout';
import { Section } from '../contract-intelligence/agreement-document';
import { AKAD_RULES, PoolAkadType } from '../pools/akad-terms';

/**
 * The investment agreement between one investor and the manager of a wealth pool, for one order. The platform
 * generates it from a fixed template: the order, the pool, its akad terms (the version the investor accepted) and
 * the investor's verified identity. The investor prints it, signs it on paper before a witness and uploads the scan;
 * a Legal Officer checks the scan against this text. The manager accepts every investor's agreement in advance by
 * publishing the pool's akad terms, so it does not sign each one.
 *
 * This is a template for review: the platform's lawyers and Shariah adviser must review it.
 */

export interface InvestmentAgreementInput {
  orderNumber: string;
  orderPlacedAt: Date;
  amount: number;
  currency: string;
  investor: { name: string; idDocumentType: string; idLast4: string | null; address: string };
  manager: { name: string; registrationNumber: string | null; address: string | null };
  pool: { name: string; minimumRaise: number | null; closesAt: Date | null; indicativeExpectedReturn: number };
  projectName: string;
  countryName: string;
  akad: { type: string; version: number; investorProfitSharePct: number; termsText: string; termsHash: string };
  /** The platform's trust account in the pool's country, when Super Admin has set it. */
  trustAccount: { bankName: string; accountName: string; accountNumber: string } | null;
}

const money = (amount: number, currency: string) => `${currency} ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (value: Date) => value.toISOString().slice(0, 10);

/** Where an order's agreement stands, for the investor, Finance and Legal. */
/** COVERED: another order's accepted agreement for the same pool and akad terms covers it; COVERED_PENDING: that
 * agreement is still being signed or checked (see agreement-cover.ts). */
export type InvestmentAgreementStatus = 'NOT_REQUIRED' | 'TO_UPLOAD' | 'WITH_LEGAL' | 'REJECTED' | 'ACCEPTED' | 'COVERED' | 'COVERED_PENDING';

export function agreementStatus(order: { agreementRequired: boolean }, copies: Array<{ status: string }>): InvestmentAgreementStatus {
  if (copies.some((copy) => copy.status === 'ACCEPTED')) return 'ACCEPTED';
  if (!order.agreementRequired) return 'NOT_REQUIRED';
  if (copies.some((copy) => copy.status === 'PENDING')) return 'WITH_LEGAL';
  // Copies come newest first: the latest decision tells whether the investor was asked to fix it.
  return copies[0]?.status === 'REJECTED' ? 'REJECTED' : 'TO_UPLOAD';
}

/** The agreement's document number, from the order it was signed for; it also covers later orders in the same pool (clause 2.5). */
export const investmentAgreementNumber = (orderNumber: string) => `IA-${orderNumber.replace(/^HOW-INV-/, '')}`;

export function buildInvestmentAgreement(input: InvestmentAgreementInput): AgreementLayout {
  const rule = AKAD_RULES[input.akad.type as PoolAkadType];
  const akadLabel = rule?.label ?? input.akad.type;
  const investorRole = rule?.investorRole ?? 'investor';
  const managerRole = rule?.managerRole ?? 'manager';
  const amount = money(input.amount, input.currency);
  const idLabel = input.investor.idDocumentType === 'PASSPORT' ? 'Passport No.' : 'NRIC No.';
  // Only the last four characters are kept readable on the platform; the investor writes the number in full when signing.
  const idLine = `${idLabel}: ______________________${input.investor.idLast4 ? ` (ending ${input.investor.idLast4})` : ''}`;
  const managerRegistration = input.manager.registrationNumber?.trim() || '[registration number]';
  const window = [
    input.pool.minimumRaise !== null ? `The Pool must raise at least ${money(input.pool.minimumRaise, input.currency)}` : null,
    input.pool.closesAt ? `by ${day(input.pool.closesAt)}` : null,
  ].filter(Boolean).join(' ');

  const sections: Section[] = [
    { number: '1', title: 'Definitions and interpretation', paragraphs: [
      '1.1 In this Agreement:',
      '"Akad Terms" means the terms of the Pool published on the Platform, version ' + input.akad.version + ', set out in Schedule 1;',
      '"Order" means the Investor\'s investment order ' + input.orderNumber + ' described in Schedule 2;',
      `"Platform" means the D-8 Wealth Pooling platform through which the Pool is offered and administered;`,
      `"Pool" means the wealth pool "${input.pool.name}" for the project "${input.projectName}";`,
      '"Trust Account" means the bank account the Platform keeps in trust for investors in the Pool\'s country, shown in Schedule 2.',
      '1.2 Headings are for convenience only. The singular includes the plural. If this Agreement and the Akad Terms differ on a Shariah matter, the Akad Terms prevail.',
    ] },
    { number: '2', title: 'Investment', paragraphs: [
      `2.1 The Investor invests ${amount} in the Pool as ${investorRole} under a ${akadLabel} contract, and the Manager accepts the investment as ${managerRole}, on the Akad Terms and this Agreement.`,
      `2.2 The Investor transfers the amount to the Trust Account quoting ${input.orderNumber} as the reference. Cash deposits are not accepted.`,
      '2.3 The investment takes effect only when (a) a Legal Officer of the Platform has accepted the Investor\'s signed copy of this Agreement, and (b) the Platform\'s finance officer has confirmed that the transfer reached the Trust Account. Until then the Investor may cancel the Order on the Platform, and must not transfer money for a cancelled Order.',
      '2.4 If the Order is cancelled, or the Pool closes before the transfer is confirmed, this Agreement ends without liability for either Party; any money received is returned in full to the account it came from.',
      `2.5 This Agreement also governs every further investment the Investor makes in the Pool under the same Akad Terms (version ${input.akad.version}). Each further investment is made by an order on the Platform, in which the Investor accepts the Akad Terms again, and takes effect when the Platform's finance officer has confirmed that its transfer reached the Trust Account; no further signed agreement is needed for it. An investment made after the Akad Terms change requires a new agreement.`,
    ] },
    { number: '3', title: 'Profit sharing', paragraphs: [
      `3.1 ${rule ? rule.profitClause(input.akad.investorProfitSharePct) : `Investors receive ${input.akad.investorProfitSharePct}% of net profit.`}`,
      '3.2 The Investor\'s share of the investors\' portion is in proportion to the Investor\'s confirmed capital in the Pool. Profit is calculated per period from the project\'s reported gross revenue less eligible costs; a loss in one period is recovered from later profit before profit is shared.',
      `3.3 The indicative expected return of ${input.pool.indicativeExpectedReturn}% a year is a projection only. Neither the Manager, the project sponsor nor the Platform guarantees any return.`,
      '3.4 Profit is paid only to a bank account in the Investor\'s name that the Platform has verified.',
    ] },
    { number: '4', title: 'Losses and capital', paragraphs: [
      `4.1 ${rule?.lossClause ?? 'Losses are shared as set out in the Akad Terms.'}`,
      '4.2 The Investor\'s capital is not guaranteed by the Manager, the project sponsor or the Platform. The Investor may lose part or all of the capital invested.',
    ] },
    { number: '5', title: 'Fundraising period', paragraphs: [
      window ? `5.1 ${window}. If it does not, the project does not go ahead and every investor\'s confirmed capital is returned in full.` : '5.1 The Pool takes investment until it is full or the Manager closes it.',
      '5.2 Orders not paid and confirmed when the Pool closes are cancelled.',
    ] },
    { number: '6', title: 'Use of funds', paragraphs: [
      '6.1 The Pool\'s money is released to the project in tranches against its milestones. A tranche is approved by the Platform\'s finance officer and released by the country administrator, and only while the project sponsor\'s own capital is deposited and the required takaful cover is in force.',
      '6.2 The Manager uses the money only for the project as approved on the Platform and in a Shariah-compliant way.',
    ] },
    { number: '7', title: 'Reports and statements', paragraphs: [
      '7.1 The Manager reports on the project every quarter through the Platform. The Investor receives statements of capital, profit and distributions on the Platform.',
    ] },
    { number: '8', title: 'Transfer and exit', paragraphs: [
      '8.1 The Investor may not transfer or assign the investment except as allowed on the Platform, including to the Investor\'s heirs or beneficiaries under the Platform\'s estate process.',
      '8.2 The investment has no fixed exit before the project ends; the Investor should invest only money they do not need back before then.',
    ] },
    { number: '9', title: 'Shariah compliance', paragraphs: [
      '9.1 The Pool is structured to comply with Shariah. Rulings of the Platform\'s Shariah adviser on the Pool bind both Parties.',
      '9.2 Any income found not to comply with Shariah is not distributed and is given to charity as the Shariah adviser directs.',
    ] },
    { number: '10', title: 'Personal data', paragraphs: [
      '10.1 The Platform keeps the Investor\'s identity and personal data under the Personal Data Protection Act 2010. The Manager receives only the Pool\'s totals, not the Investor\'s identity, unless the law requires otherwise.',
    ] },
    { number: '11', title: 'Zakat and tax', paragraphs: [
      '11.1 Zakat and tax on the investment and its profit are the Investor\'s own responsibility. Statements from the Platform help but are not zakat or tax advice.',
    ] },
    { number: '12', title: 'Governing law and disputes', paragraphs: [
      `12.1 This Agreement is governed by the laws of ${input.countryName}.`,
      '12.2 The Parties first try to settle a dispute amicably through the Platform. A Shariah question is referred to the Platform\'s Shariah adviser. Otherwise the courts of ' + input.countryName + ' decide.',
    ] },
    { number: '13', title: 'Entire agreement and acceptance', paragraphs: [
      '13.1 This Agreement, with the Akad Terms, is the whole agreement between the Parties about the investment.',
      `13.2 The Manager accepted the investment of every investor in the Pool in advance by publishing the Akad Terms, version ${input.akad.version}, on the Platform, and does not sign each investor's agreement.`,
      '13.3 The Investor confirms they have read this Agreement and the Akad Terms, understand the risks, and invest of their own free will.',
    ] },
    { number: 'Schedule 1', title: 'Akad Terms', paragraphs: [
      ...input.akad.termsText.split('\n').filter((line) => line.trim()),
      `Fingerprint (SHA-256) of these terms on the Platform: ${input.akad.termsHash}`,
    ] },
    { number: 'Schedule 2', title: 'Particulars of the Order', paragraphs: [
      `Order number (transfer reference): ${input.orderNumber}`,
      `Placed on: ${day(input.orderPlacedAt)}`,
      `Pool: ${input.pool.name}`,
      `Project: ${input.projectName}`,
      `Contract: ${akadLabel}, investors' share of net profit ${input.akad.investorProfitSharePct}%`,
      `Amount: ${amount}`,
      input.trustAccount ? `Trust Account: ${input.trustAccount.bankName}, ${input.trustAccount.accountName}, account number ${input.trustAccount.accountNumber}` : 'Trust Account: shown on the Platform with the Order (not yet set up for this country; do not transfer until it is).',
    ] },
  ];

  return {
    contractNumber: investmentAgreementNumber(input.orderNumber),
    title: `${akadLabel} Investment Agreement`,
    version: input.akad.version,
    status: 'For signature',
    front: {
      title: `${akadLabel} Investment Agreement`,
      projectName: input.projectName,
      coverLine: `"${input.pool.name.toUpperCase()}"`,
      parties: [
        { name: input.investor.name, registration: idLine, address: input.investor.address || '[address]', defined: 'the Investor', description: 'as investor' },
        { name: input.manager.name, registration: managerRegistration, address: input.manager.address?.trim() || '[registered address]', defined: 'the Manager', description: `as ${managerRole} of the Pool` },
      ],
      recitals: [
        `The Manager runs the project "${input.projectName}" and has set up the Pool to raise its funding from investors under a ${akadLabel} contract, offered through the Platform.`,
        `The Investor's identity has been verified by the Platform, and the Investor placed the Order on ${day(input.orderPlacedAt)} to invest ${amount} in the Pool, accepting the Akad Terms.`,
        'The Parties wish to record the terms of the investment in this Agreement.',
      ],
    },
    sections,
    execution: [
      { defined: 'the Investor', name: input.investor.name, registration: idLine, signatory: { name: input.investor.name, designation: '' }, individual: true },
      { defined: 'the Manager', name: input.manager.name, registration: managerRegistration, signed: `Accepted by the Manager in advance by publishing the Akad Terms of the Pool, version ${input.akad.version}, on the Platform (clause 13.2). No separate signature.` },
    ],
  };
}

/** The agreement as a PDF to print and sign; every page carries the document and order numbers. */
export function renderInvestmentAgreementPdf(layout: AgreementLayout, orderNumber: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const document = new PDFDocument({ size: 'A4', margin: 64, bufferPages: true, info: { Title: `${layout.title} ${layout.contractNumber}`, Author: 'Wealth Pooling' } });
    const chunks: Buffer[] = [];
    document.on('data', (chunk) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
    drawAgreement(document, layout);
    drawFooters(document, `${layout.contractNumber}  |  Order ${orderNumber}`);
    document.end();
  });
}
