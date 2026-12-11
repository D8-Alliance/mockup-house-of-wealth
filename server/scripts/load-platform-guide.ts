/**
 * Loads the role guides in knowledge/platform-guide/*.md into the knowledge base as GLOBAL documents of
 * category PLATFORM_GUIDE, in DRAFT. They reach the AI chat only after review and approval by two other
 * people in AI Wealth Engine > Knowledge Base (approval also creates the embeddings).
 *
 *   npx tsx scripts/load-platform-guide.ts --by USR-SYS-002
 *
 * Options:
 *   --by    the Member ID recorded as uploader (a Super Admin; their organisation and country own the documents)
 *   --only  one guide file name, e.g. --only finance-officer.md
 * A guide whose text is already in the knowledge base is skipped; a changed guide is added as a new DRAFT.
 */
import { createHash } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { chunkText, cleanPages } from '../src/ai/rag-text';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((pairs, value, index, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1] ?? '']] : pairs), []));
const GUIDE_DIR = join(__dirname, '..', 'knowledge', 'platform-guide');

async function main() {
  const uploadedBy = args.by?.trim();
  if (!uploadedBy) throw new Error('Required: --by (the Member ID of a Super Admin). See the comment at the top of this script.');
  const prisma = new PrismaClient();
  try {
    const assignment = await prisma.userRoleAssignment.findFirst({ where: { userId: uploadedBy, role: 'Super_Admin', isActive: true }, select: { organisationId: true, countryNodeId: true } });
    if (!assignment) throw new Error(`${uploadedBy} is not an active Super Admin.`);
    const files = readdirSync(GUIDE_DIR).filter((name) => name.endsWith('.md') && name !== 'README.md' && (!args.only || name === args.only)).sort();
    if (!files.length) throw new Error(`No guide found in ${GUIDE_DIR}${args.only ? ` named ${args.only}` : ''}.`);
    let added = 0;
    for (const file of files) {
      const content = readFileSync(join(GUIDE_DIR, file), 'utf8').replace(/\r\n/g, '\n').trim();
      const title = content.split('\n')[0].trim();
      if (!title.startsWith('Platform guide:')) throw new Error(`${file}: the first line must be "Platform guide: <Role>".`);
      const contentHash = createHash('sha256').update(content).digest('hex');
      const existing = await prisma.ragDocument.findFirst({ where: { scope: 'GLOBAL', scopeKey: 'GLOBAL', contentHash }, select: { id: true, approvalStatus: true } });
      if (existing) {
        console.log(`skip  ${file} (already loaded: ${existing.id}, ${existing.approvalStatus})`);
        continue;
      }
      const chunks = chunkText(cleanPages([content])[0]);
      const document = await prisma.ragDocument.create({
        data: {
          scope: 'GLOBAL', scopeKey: 'GLOBAL', organisationId: assignment.organisationId, countryNodeId: assignment.countryNodeId, projectId: null,
          uploadedBy, title, sourceType: 'PLATFORM_GUIDE', documentCategory: 'PLATFORM_GUIDE', approvalStatus: 'DRAFT', contentHash,
          metadata: { source: { type: 'TEXT', file: `knowledge/platform-guide/${file}` }, chunking: { strategy: 'line-aware', size: 1200, overlap: 200, chunkCount: chunks.length } },
          chunks: { create: chunks.map((chunk) => ({ chunkIndex: chunk.chunkIndex, content: chunk.content, metadata: chunk.metadata })) },
        },
        select: { id: true },
      });
      await prisma.auditEvent.create({ data: { userId: uploadedBy, result: 'Success', action: 'ai.rag.document_create', resourceType: 'RagDocument', resourceId: document.id, organisationId: assignment.organisationId, countryNodeId: assignment.countryNodeId, metadata: { title, scope: 'GLOBAL', chunkCount: chunks.length, source: 'scripts/load-platform-guide.ts' } } });
      console.log(`added ${file} -> ${document.id} (${chunks.length} chunks, DRAFT)`);
      added += 1;
    }
    console.log(`${added} guide(s) added. Review and approve them in AI Wealth Engine > Knowledge Base.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
