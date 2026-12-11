import { Equals, IsBoolean, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateInvestmentOrderDto {
  @IsString()
  poolId!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsString()
  @MaxLength(3)
  currency!: string;

  @IsString()
  @MaxLength(100)
  idempotencyKey!: string;

  /** The akad terms version the investor read (GET /pools/:id/akad-terms). */
  @IsString()
  akadTermsId!: string;

  /** Qabul: explicit acceptance of those terms. */
  @IsBoolean()
  @Equals(true, { message: 'The akad terms must be accepted to invest.' })
  acceptAkad!: boolean;
}

export class SettleInvestmentOrderDto {
  /** The bank reference of the investor's transfer that Finance matched. */
  @IsString()
  @MaxLength(80)
  paymentReference!: string;
}

export class CancelInvestmentOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

export class InvestmentOrderStatusDto {
  @IsIn(['PENDING', 'SETTLED', 'CANCELLED'])
  status!: string;
}

export class InvestmentAgreementDecisionDto {
  @IsIn(['ACCEPT', 'REJECT']) decision!: 'ACCEPT' | 'REJECT';
  /** Required when rejecting: what is wrong with the signed agreement. */
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  /** Accepting: the officer confirms every page is there, matches the order's agreement and is signed and witnessed. */
  @IsOptional() @IsBoolean() confirmed?: boolean;
}
