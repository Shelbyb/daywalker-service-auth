/**
 * Create (or promote) an administrator account.
 *
 * Usage:
 *   npm run admin:create -- --email you@example.com [--name "Your Name"]
 *
 * The password is read from the ADMIN_PASSWORD environment variable if set,
 * otherwise you are prompted for it (input is hidden). Passwords are never
 * accepted as command-line arguments so they do not end up in shell history.
 *
 * If the account already exists it is promoted to ADMIN and its password reset.
 * Targets whatever DATABASE_URL points at.
 */
import { PrismaClient, Role } from "@prisma/client";
import readline from "node:readline";
import { hashPassword, validatePasswordStrength } from "../src/lib/password";

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const output = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let muted = false;
    output._writeToOutput = (s: string) => {
      if (!muted) output.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const email = getArg("email")?.toLowerCase().trim();
  const name = getArg("name") ?? null;

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: npm run admin:create -- --email you@example.com [--name "Your Name"]');
    process.exit(1);
  }

  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = await promptHidden(`Password for ${email}: `);
    const confirm = await promptHidden("Confirm password: ");
    if (password !== confirm) {
      console.error("Passwords do not match.");
      process.exit(1);
    }
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    console.error(strengthError);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await hashPassword(password);
    const existing = await prisma.user.findUnique({ where: { email } });

    if (existing) {
      await prisma.user.update({
        where: { email },
        data: {
          passwordHash,
          role: Role.ADMIN,
          deletedAt: null,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
          ...(name ? { name } : {}),
        },
      });
      console.log(`Updated existing user ${email}: role=ADMIN, password reset.`);
    } else {
      const defaultTier = await prisma.tier.findFirst({ where: { isDefault: true, deletedAt: null } });
      await prisma.user.create({
        data: { email, name, passwordHash, role: Role.ADMIN, tierId: defaultTier?.id ?? null, emailVerifiedAt: new Date() },
      });
      console.log(`Created admin user ${email}.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Failed to create admin:", err);
  process.exit(1);
});
