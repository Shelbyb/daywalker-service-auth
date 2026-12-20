import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { SecretsProvider } from "./index";

/**
 * AWS Secrets Manager provider. Credentials come from the default AWS chain (IAM role on
 * DigitalOcean/AWS, or the standard environment variables for local development).
 * The region is required.
 */
export class AwsSecretsProvider implements SecretsProvider {
  private client: SecretsManagerClient;

  constructor(region: string, client?: SecretsManagerClient) {
    this.client = client ?? new SecretsManagerClient({ region });
  }

  async getSecret(name: string): Promise<string> {
    const res = await this.client.send(new GetSecretValueCommand({ SecretId: name }));
    if (!res.SecretString) {
      throw new Error(`Secret ${name} has no string value`);
    }
    return res.SecretString;
  }
}
