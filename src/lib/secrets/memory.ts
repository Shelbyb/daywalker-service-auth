import type { SecretsProvider } from "./index";

/** In-memory provider for tests. Never used in production code paths. */
export class MemorySecrets implements SecretsProvider {
  constructor(private values: Record<string, string> = {}) {}

  set(name: string, value: string): void {
    this.values[name] = value;
  }

  async getSecret(name: string): Promise<string> {
    const value = this.values[name];
    if (value === undefined) throw new Error(`Secret ${name} not found`);
    return value;
  }

  async putSecret(name: string, value: string): Promise<void> {
    this.values[name] = value;
  }
}
