-- The Final decision stage is removed: the Investment Committee review now approves, rejects or returns the project.
-- Analyses that passed the Investment Committee and were still waiting for a Final decision go back to the
-- Investment Committee, whose earlier approval only sent them on and is set aside, so the committee decides them
-- under the new rule. Analyses that already have a Final decision keep it: it stays their deciding record.

UPDATE "ProjectApproval" AS approval
SET "status" = 'SUPERSEDED', "supersededAt" = NOW()
FROM "ProjectFeasibilityRevision" AS revision
JOIN "AiRun" AS run ON run."id" = revision."aiRunId"
WHERE approval."revisionId" = revision."id"
  AND approval."stage" = 'INVESTMENT_COMMITTEE_REVIEW'
  AND approval."status" <> 'SUPERSEDED'
  AND run."reviewStage" = 'FINAL_DECISION'
  AND NOT EXISTS (
    SELECT 1 FROM "ProjectApproval" AS final
    WHERE final."revisionId" = revision."id" AND final."stage" = 'FINAL_DECISION' AND final."status" <> 'SUPERSEDED'
  );

UPDATE "AiRun" AS run
SET "reviewStage" = 'INVESTMENT_COMMITTEE_REVIEW'
FROM "ProjectFeasibilityRevision" AS revision
WHERE revision."aiRunId" = run."id"
  AND run."reviewStage" = 'FINAL_DECISION'
  AND NOT EXISTS (
    SELECT 1 FROM "ProjectApproval" AS final
    WHERE final."revisionId" = revision."id" AND final."stage" = 'FINAL_DECISION' AND final."status" <> 'SUPERSEDED'
  );
