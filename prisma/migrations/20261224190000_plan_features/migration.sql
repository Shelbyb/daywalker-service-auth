-- Which catalog features (by key) each plan includes. Rows cascade with their plan.
CREATE TABLE "plan_features" (
    "planId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    CONSTRAINT "plan_features_pkey" PRIMARY KEY ("planId","featureKey")
);

ALTER TABLE "plan_features" ADD CONSTRAINT "plan_features_planId_fkey" FOREIGN KEY ("planId") REFERENCES "app_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
