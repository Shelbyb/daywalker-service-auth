import Link from "next/link";

export const metadata = {
  title: "Daywalker | Keep control of who can use your software",
  description:
    "Issue access tokens, set seat and usage limits, manage licenses and billing, and revoke access instantly. Daywalker is the access layer for software and web services.",
};

const audiences = [
  {
    title: "For individuals and indie developers",
    points: [
      "Sell a desktop app or web service and control who can run it.",
      "Give each customer a license with a seat count, a plan and the features they paid for.",
      "Accept payment through Stripe Checkout. Access is granted only after the payment webhook is verified.",
      "Revoke or suspend a customer in one step if a payment fails or a key leaks.",
    ],
  },
  {
    title: "For companies and platform teams",
    points: [
      "Run many services from one account, with one token that covers several of them.",
      "Set per-service rate limits per minute and per hour, and cap tokens per user.",
      "Restrict tokens to IP addresses, CIDR ranges or domains, verified from headers clients cannot forge.",
      "Audit every admin action, and review usage in the analytics dashboard.",
    ],
  },
];

const features = [
  {
    title: "Seats and license limits",
    body: "Each license sets how many devices may activate it. Activation is refused with a clear seat-limit error when all seats are in use. Devices can be deactivated to free a seat, and their refresh tokens are revoked at the same time.",
  },
  {
    title: "Plans and feature flags",
    body: "Attach a plan name and a list of features to each license. Your application reads them from the signed entitlement and enables or disables functionality to match.",
  },
  {
    title: "Entitlement lifetimes",
    body: "Set how long an entitlement stays valid for web and desktop separately. Defaults are 15 minutes for web and 24 hours for desktop, and refresh tokens last 30 days.",
  },
  {
    title: "Grace periods and status",
    body: "Licenses move between active, past due, canceled and revoked. A past-due license keeps working for a grace period you configure (3 days by default), so a failed card does not lock a paying customer out at once.",
  },
  {
    title: "Per-service rate limits and caps",
    body: "Limit each service to a number of requests per minute and per hour, and cap how many tokens a user may hold. Validation returns the remaining quota, so your app can show it.",
  },
  {
    title: "Instant revocation and suspension",
    body: "Suspend a service temporarily or revoke it permanently. Revoke a key, token or domain across the whole cluster in one call. Clients can retire their own sessions with RFC 7009 revocation.",
  },
  {
    title: "Signed, tamper-resistant keys",
    body: "Each service derives an hourly license key from its secret with HKDF-SHA256. Configuration bundles are sealed with AES-256-GCM under that key, so a copied configuration does not run without a valid license.",
  },
  {
    title: "Caller allowlists",
    body: "Limit a token to IP addresses, CIDR ranges, domains or wildcard domains. Domains are proven with Ed25519-signed requests or DNS, not with a header a client can set.",
  },
  {
    title: "Self-service signup and billing",
    body: "Turn public signup on or off. Customers verify their email, then upgrade through Stripe Checkout. Other checkout platforms can grant and revoke access through a shared-secret provisioning webhook.",
  },
  {
    title: "Account security",
    body: "Two-factor sign-in with an authenticator app or SMS, recovery codes, password reset by email, sign out everywhere, and login rate limiting.",
  },
  {
    title: "Hosted storefront pages",
    body: "Publish a storefront for each application on a Daywalker subdomain or your own domain. Visitors sign in there, and the app receives only the access they are entitled to.",
  },
  {
    title: "Audit, analytics and status",
    body: "A full audit log, an analytics dashboard of validation traffic over 24 hours to all time, and a public status page showing the health of each component.",
  },
];

const steps = [
  { title: "Register a service", body: "Name the service and set its limits, plan, features and seats." },
  { title: "Issue access", body: "Create a license for a customer and show its key once, or let customers sign up and upgrade themselves." },
  { title: "Validate in your app", body: "Your backend or desktop app checks the token. Revocation and limit changes take effect on the next check." },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-semibold tracking-tight text-white">
            Daywalker
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/docs" className="text-slate-300 hover:text-white">
              Docs
            </Link>
            <Link href="/status" className="text-slate-300 hover:text-white">
              Status
            </Link>
            <Link href="/login" className="text-slate-300 hover:text-white">
              Log in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500"
            >
              Create account
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-6 py-24 text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-indigo-400">Access for software and web services</p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl">
            Decide who can use your software, and for how long
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-300">
            Daywalker issues access tokens and licenses, enforces seats, plans and rate limits, takes payment, and
            revokes access the moment you need it to. Your application checks the result with one request.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-5 py-3 font-semibold text-white hover:bg-indigo-500"
            >
              Create account
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-slate-700 px-5 py-3 font-semibold text-slate-100 hover:border-slate-500"
            >
              Log in
            </Link>
          </div>
        </section>

        <section className="border-t border-slate-800 bg-slate-900/40">
          <div className="mx-auto grid max-w-6xl gap-6 px-6 py-16 md:grid-cols-2">
            {audiences.map((a) => (
              <div key={a.title} className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
                <h2 className="text-xl font-semibold text-white">{a.title}</h2>
                <ul className="mt-4 space-y-3 text-sm text-slate-300">
                  {a.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span className="text-indigo-400">•</span>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold text-white">How it works</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-2xl border border-slate-800 p-6">
                <span className="text-sm font-semibold text-indigo-400">Step {i + 1}</span>
                <h3 className="mt-2 text-lg font-semibold text-white">{s.title}</h3>
                <p className="mt-2 text-sm text-slate-300">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold text-white">Everything you can control</h2>
          <p className="mt-2 max-w-2xl text-slate-400">
            Limits and rules are set per service and per license in the admin dashboard, so you change them without
            changing your application.
          </p>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                <h3 className="font-semibold text-white">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t border-slate-800">
          <div className="mx-auto max-w-4xl px-6 py-16 text-center">
            <h2 className="text-2xl font-bold text-white">Start controlling access today</h2>
            <p className="mt-3 text-slate-400">Create an account, or log in if you already have one.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/signup"
                className="rounded-lg bg-indigo-600 px-5 py-3 font-semibold text-white hover:bg-indigo-500"
              >
                Create account
              </Link>
              <Link
                href="/login"
                className="rounded-lg border border-slate-700 px-5 py-3 font-semibold text-slate-100 hover:border-slate-500"
              >
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-slate-500">
          <span>© Daywalker</span>
          <nav className="flex gap-5">
            <Link href="/docs" className="hover:text-slate-300">Docs</Link>
            <Link href="/docs/api" className="hover:text-slate-300">API reference</Link>
            <Link href="/status" className="hover:text-slate-300">Status</Link>
            <Link href="/login" className="hover:text-slate-300">Log in</Link>
            <Link href="/signup" className="hover:text-slate-300">Create account</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
