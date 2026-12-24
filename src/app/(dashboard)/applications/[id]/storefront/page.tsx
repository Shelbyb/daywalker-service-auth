"use client";

import { use } from "react";
import { StorefrontEditor } from "@/components/storefront/StorefrontEditor";

export default function StorefrontEditorRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StorefrontEditor id={id} />;
}
