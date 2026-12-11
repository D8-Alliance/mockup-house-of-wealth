import { FeatureModuleModule } from '../modules/feature-module.module';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notifications/notification.module';
import { PolicyModule } from '../policy/policy.module';
import { ContractIntelligenceController } from './contract-intelligence.controller';
import { ContractIntelligenceService } from './contract-intelligence.service';
import { AgreementGenerationService } from './agreement-generation.service';
import { AgreementSigningService } from './signing/agreement-signing.service';
import { AgreementIntegritySweeper } from './signing/agreement-integrity.sweeper';
import { AGREEMENT_QUEUE } from '../ai/ai-work-queue';

@Module({
  imports: [AuditModule, PolicyModule, AiModule, FeatureModuleModule, NotificationModule],
  controllers: [ContractIntelligenceController],
  // The AI chat reads the agreement queue through a token: the AI module cannot import this module (it imports AI).
  providers: [ContractIntelligenceService, AgreementGenerationService, AgreementSigningService, AgreementIntegritySweeper, { provide: AGREEMENT_QUEUE, useExisting: AgreementGenerationService }],
  exports: [AgreementGenerationService],
})
export class ContractIntelligenceModule {}
