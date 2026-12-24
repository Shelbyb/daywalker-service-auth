-- Application-level style preset for the storefront and its pages. NULL means the default preset.
ALTER TABLE "app_branding" ADD COLUMN "stylePreset" TEXT;
ALTER TABLE "storefront_drafts" ADD COLUMN "stylePreset" TEXT;
