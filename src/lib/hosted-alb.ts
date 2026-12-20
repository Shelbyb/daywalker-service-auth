import {
  AddListenerCertificatesCommand,
  DescribeListenerCertificatesCommand,
  ElasticLoadBalancingV2Client,
  RemoveListenerCertificatesCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";

/**
 * Customer domains are served by the application load balancer. Each domain's ACM certificate is added
 * to the HTTPS listener (SNI), so no new load balancer is needed until the listener's certificate limit.
 * See docs/hosted-domains.md for the per-domain CloudFront option.
 */

/** Default certificate limit per listener. Adjustable with AWS Service Quotas; the docs cover going past it. */
export const LISTENER_CERTIFICATE_LIMIT = 25;

interface ElbLike {
  send(command: unknown): Promise<unknown>;
}

let client: ElbLike | null = null;

/** Test hook: replaces the Elastic Load Balancing client. */
export function setElbForTests(fake: ElbLike | null): void {
  client = fake;
}

function elb(): ElbLike {
  client ??= new ElasticLoadBalancingV2Client({ region: process.env.AWS_REGION });
  return client;
}

export function hostedListenerArn(): string {
  const arn = process.env.HOSTED_ALB_LISTENER_ARN;
  if (!arn) throw new Error("HOSTED_ALB_LISTENER_ARN is not set");
  return arn;
}

/** DNS name owners point their CNAME at (the load balancer's address). */
export function hostedLoadBalancerName(): string {
  const name = process.env.HOSTED_ALB_DNS_NAME;
  if (!name) throw new Error("HOSTED_ALB_DNS_NAME is not set");
  return name;
}

/** Certificate ARNs currently on the listener, following pagination. */
async function listenerCertificateArns(listenerArn: string): Promise<string[]> {
  const arns: string[] = [];
  let marker: string | undefined;
  do {
    const res = (await elb().send(
      new DescribeListenerCertificatesCommand({ ListenerArn: listenerArn, Marker: marker })
    )) as { Certificates?: Array<{ CertificateArn?: string }>; NextMarker?: string };
    for (const c of res.Certificates ?? []) if (c.CertificateArn) arns.push(c.CertificateArn);
    marker = res.NextMarker;
  } while (marker);
  return arns;
}

export class ListenerFullError extends Error {}

/** Adds a certificate to the listener. Returns false if it was already there. */
export async function attachCertificate(certificateArn: string): Promise<boolean> {
  const listener = hostedListenerArn();
  const current = await listenerCertificateArns(listener);
  if (current.includes(certificateArn)) return false;
  if (current.length >= LISTENER_CERTIFICATE_LIMIT) {
    throw new ListenerFullError(`The hosted listener already has ${LISTENER_CERTIFICATE_LIMIT} certificates`);
  }
  await elb().send(new AddListenerCertificatesCommand({ ListenerArn: listener, Certificates: [{ CertificateArn: certificateArn }] }));
  return true;
}

/** Removes a certificate from the listener. Safe to call when it isn't there. */
export async function detachCertificate(certificateArn: string): Promise<void> {
  const listener = hostedListenerArn();
  const current = await listenerCertificateArns(listener);
  if (!current.includes(certificateArn)) return;
  await elb().send(new RemoveListenerCertificatesCommand({ ListenerArn: listener, Certificates: [{ CertificateArn: certificateArn }] }));
}
