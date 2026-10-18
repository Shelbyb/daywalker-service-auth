"use client";

import React from "react";
import { Modal } from "../ui/Modal";
import { TokenLogsViewer } from "./TokenLogsViewer";
import { TokenItem } from "./TokenTable";

export interface TokenLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  tokens?: TokenItem[];
  services?: any[];
  initialTokenId?: string;
  initialOrigin?: string;
  initialStatus?: string;
  title?: string;
  description?: string;
  onEditToken?: (token: TokenItem) => void;
}

export function TokenLogsModal({
  isOpen,
  onClose,
  tokens = [],
  services = [],
  initialTokenId,
  initialOrigin,
  initialStatus,
  title = "API Token Logs & Error Diagnostics",
  description = "View real-time and historical request logs, error causes, and caller diagnostics.",
  onEditToken,
}: TokenLogsModalProps) {
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description={description}
      maxWidth="max-w-6xl"
    >
      <div className="pt-2">
        <TokenLogsViewer
          tokens={tokens}
          services={services}
          initialTokenId={initialTokenId}
          initialOrigin={initialOrigin}
          initialStatus={initialStatus}
          onEditToken={onEditToken}
          showHeader={false}
        />
      </div>
    </Modal>
  );
}
