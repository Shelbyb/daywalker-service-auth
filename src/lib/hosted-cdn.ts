import crypto from "node:crypto";
import {
  CloudFrontClient,
  CreateDistributionCommand,
  GetDistributionCommand,
  GetDistributionConfigCommand,
  UpdateDistributionCommand,
} from "@aws-sdk/client-cloudfront";

/**
 * One CloudFront distribution per customer domain. Each has the customer's domain as its only alias, the
 * domain's ACM certificate (us-east-1), and the hosted load balancer as its origin. CloudFront is global,
 * so the client region doesn't matter for these calls, but the certificate must be in us-east-1.
 */

// AWS managed policies: caching off (hosted pages are dynamic), and every viewer header and cookie forwarded
const CACHING_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad";
const ALL_VIEWER = "216adef6-5c7f-47e4-b989-5492eafa07d3";

interface CloudFrontLike {
  send(command: unknown): Promise<unknown>;
}

let client: CloudFrontLike | null = null;

/** Test hook: replaces the CloudFront client. */
export function setCloudFrontForTests(fake: CloudFrontLike | null): void {
  client = fake;
}

function cf(): CloudFrontLike {
  client ??= new CloudFrontClient({ region: "us-east-1" });
  return client;
}

/** The hosted load balancer's DNS name, used as the CloudFront origin. */
export function hostedOriginDomain(): string {
  const name = process.env.HOSTED_ORIGIN_DOMAIN;
  if (!name) throw new Error("HOSTED_ORIGIN_DOMAIN is not set");
  return name;
}

export interface DistributionState {
  id: string;
  /** dXXXX.cloudfront.net */
  domainName: string;
  /** "InProgress" until CloudFront has rolled the change out everywhere, then "Deployed" */
  status: string;
}

/** Creates a distribution for one customer domain. The caller's reference makes retries return the same one. */
export async function createDomainDistribution(domain: string, certificateArn: string): Promise<DistributionState> {
  const reference = crypto.createHash("sha256").update(`hosted:${domain}`).digest("hex");
  const res = (await cf().send(
    new CreateDistributionCommand({
      DistributionConfig: {
        CallerReference: reference,
        Comment: `Hosted page for ${domain}`,
        Enabled: true,
        Aliases: { Quantity: 1, Items: [domain] },
        ViewerCertificate: {
          ACMCertificateArn: certificateArn,
          SSLSupportMethod: "sni-only",
          MinimumProtocolVersion: "TLSv1.2_2021",
        },
        Origins: {
          Quantity: 1,
          Items: [
            {
              Id: "hosted-origin",
              DomainName: hostedOriginDomain(),
              CustomOriginConfig: {
                HTTPPort: 80,
                HTTPSPort: 443,
                OriginProtocolPolicy: "https-only",
                OriginSslProtocols: { Quantity: 1, Items: ["TLSv1.2"] },
                OriginReadTimeout: 30,
                OriginKeepaliveTimeout: 5,
              },
            },
          ],
        },
        DefaultCacheBehavior: {
          TargetOriginId: "hosted-origin",
          ViewerProtocolPolicy: "redirect-to-https",
          CachePolicyId: CACHING_DISABLED,
          OriginRequestPolicyId: ALL_VIEWER,
          AllowedMethods: {
            Quantity: 7,
            Items: ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
            CachedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
          },
          Compress: true,
        },
        PriceClass: "PriceClass_100",
      },
    })
  )) as { Distribution?: { Id?: string; DomainName?: string; Status?: string } };
  const d = res.Distribution;
  if (!d?.Id || !d.DomainName) throw new Error("CloudFront returned no distribution");
  return { id: d.Id, domainName: d.DomainName, status: d.Status ?? "InProgress" };
}

export async function getDistribution(id: string): Promise<DistributionState> {
  const res = (await cf().send(new GetDistributionCommand({ Id: id }))) as {
    Distribution?: { Id?: string; DomainName?: string; Status?: string };
  };
  const d = res.Distribution;
  if (!d?.Id || !d.DomainName) throw new Error("CloudFront returned no distribution");
  return { id: d.Id, domainName: d.DomainName, status: d.Status ?? "InProgress" };
}

/**
 * Turns a distribution off and removes its alias, so the customer's domain is free to use again. CloudFront
 * can only delete a distribution once it's disabled and deployed, so deleting is left to later cleanup.
 */
export async function disableDistribution(id: string): Promise<void> {
  const current = (await cf().send(new GetDistributionConfigCommand({ Id: id }))) as {
    DistributionConfig?: Record<string, unknown>;
    ETag?: string;
  };
  if (!current.DistributionConfig || !current.ETag) return;
  const config = { ...current.DistributionConfig, Enabled: false, Aliases: { Quantity: 0 } };
  await cf().send(new UpdateDistributionCommand({ Id: id, IfMatch: current.ETag, DistributionConfig: config as never }));
}
