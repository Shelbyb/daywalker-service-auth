import crypto from "node:crypto";
import { ACMClient, DescribeCertificateCommand, RequestCertificateCommand } from "@aws-sdk/client-acm";

/**
 * ACM certificates for customer domains. CloudFront only uses certificates from us-east-1, so every
 * request goes there regardless of the platform's own region. Validation is by DNS: the owner publishes
 * the CNAME that ACM returns, and ACM issues the certificate once it sees it.
 */

export const CERTIFICATE_REGION = "us-east-1";

export interface CertificateState {
  arn: string;
  /** ACM status: PENDING_VALIDATION, ISSUED, FAILED, … */
  status: string;
  validation: { name: string; value: string } | null;
}

interface AcmLike {
  send(command: unknown): Promise<unknown>;
}

let client: AcmLike | null = null;

/** Test hook: replaces the ACM client. */
export function setAcmForTests(fake: AcmLike | null): void {
  client = fake;
}

function acm(): AcmLike {
  client ??= new ACMClient({ region: CERTIFICATE_REGION });
  return client;
}

/**
 * Requests a certificate for one domain. The idempotency token is derived from the domain, so retrying
 * the request within ACM's token window returns the same certificate rather than a second one.
 */
export async function requestCustomDomainCertificate(domain: string): Promise<string> {
  const token = crypto.createHash("sha256").update(domain).digest("hex").slice(0, 32);
  const res = (await acm().send(
    new RequestCertificateCommand({ DomainName: domain, ValidationMethod: "DNS", IdempotencyToken: token })
  )) as { CertificateArn?: string };
  if (!res.CertificateArn) throw new Error("ACM returned no certificate ARN");
  return res.CertificateArn;
}

/** Current status of a certificate and the DNS record that validates it. */
export async function getCertificateState(arn: string): Promise<CertificateState> {
  const res = (await acm().send(new DescribeCertificateCommand({ CertificateArn: arn }))) as {
    Certificate?: {
      Status?: string;
      DomainValidationOptions?: Array<{ ResourceRecord?: { Name?: string; Value?: string } }>;
    };
  };
  const record = res.Certificate?.DomainValidationOptions?.[0]?.ResourceRecord;
  return {
    arn,
    status: res.Certificate?.Status ?? "UNKNOWN",
    validation: record?.Name && record.Value ? { name: record.Name, value: record.Value } : null,
  };
}
