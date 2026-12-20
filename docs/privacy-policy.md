# Privacy policy: how Daywalker counts unique users

> **Draft for legal review.** This describes what the platform does in the code on this branch. It is not legal advice. Have a lawyer review it, and check the rules for each region where you turn consent on, before you publish it.

Last updated: [DATE]

## Who this covers

This policy covers two groups:

- **Account holders:** people who sign up for an account on Daywalker, and who sign in to manage applications, subscriptions and settings.
- **Site visitors:** people who use a website or app that runs a Daywalker consent form or SDK.

## What we collect about account holders

For account holders we store what's needed to run the account: email, name, password hash, and any multi-factor settings they choose. This is covered by our account terms, not this unique-user policy.

When a signed-in account holder uses a site that runs the Daywalker form, we count them once per month. The count uses a hash of their account ID, keyed to that application. We don't store the account ID itself, and we don't store their name, email or anything else about them. We don't set a cookie or fingerprint for signed-in visitors.

## What we collect about site visitors

Site visitors are asked to accept or decline a consent form before we identify them. The form's text is set by the site owner, and the platform can turn it on or off for a region.

**If a visitor accepts:**
- We set a first-party cookie named `sa_vid`. Its value is a random identifier with no link to the visitor's name, email or account.
- The cookie expires at the end of the calendar month (UTC), so the identifier changes every month. A visitor is counted once per month.
- We record the identifier in an approximate count of unique visitors per application per month. Counts use a HyperLogLog, so they're accurate to about 1%.
- We don't store a list of visitor identifiers. The count holds only the number of unique visitors, not who they are.

**If a visitor is signed in to the site:** we count them once per month by the hashed account identifier, whether they accept or decline. They get no cookie.

**If a visitor is not signed in and declines, or the form is off for their region:**
- We don't issue any identifier, and we don't store anything about them.
- We don't count them.

**Region:** To decide whether to show the form, we read the visitor's country or state from the request headers set by our network provider. We don't store the region with the visitor's record.

**Fingerprinting (off by default, not in use today):** Fingerprinting is off by default. A platform administrator can turn it on, and only for an application whose site owner has also enabled it. It is used only after the visitor accepts the form, and never for a declined or not-given answer. The browser combines these signals into one hash: browser user agent, language list, screen size and colour depth, time zone, and hardware concurrency. Our server turns that hash into an identifier keyed to the application and the month, and it never stores the signals or the raw hash. We don't use canvas, WebGL, audio, font lists, or IP address in the fingerprint. This policy must be updated before any region turns fingerprinting on.

## Security logs for API requests

To check that a request came from where it says, we record one entry per check. Each entry holds the host the request named, the IP address the caller says it connected from, the IP address our network edge verified, the route path (never the query string), whether the check passed, and, for an application's own endpoints, the application ID. These records are used for security and to show platform administrators whether requests are verified. They are not used to identify unique visitors, and they are not linked to the cookie or fingerprint identifiers above. Entries are kept for 90 days. Because they include IP addresses, this section needs legal review before publication.

## How long we keep it

- Visitor cookies expire at the end of the month.
- Monthly visitor counts are kept for 45 days so the previous month can be reported, then removed.
- Account data is kept while the account exists, as described in the account terms.

## What we don't do

- We don't sell visitor data.
- We don't share identifiers with advertisers.
- We don't try to link a visitor to a name, email, or account unless they sign in.
- We don't count people who are not signed in and declined.
- We don't keep a list of who was counted for unique-user totals. Only an approximate total per application per month is kept. Security logs, described above, are separate.

## Site owners

Site owners set the consent text and choose which regions show the form. They must show the form where the law requires consent, and their own privacy policy must describe their use of Daywalker. A site owner's SDK or embed displays the form and sends the visitor's answer to Daywalker.

## Your choices

- **Visitors:** decline the consent form, or clear the `sa_vid` cookie at any time. If you're not signed in and decline, you're not counted.
- **Account holders:** you can request a copy of your account data, correct it, or delete your account. Contact us at [CONTACT EMAIL].

## If our counting service is down

If the count store is unavailable, we fail open: the visitor's answer is still honoured and the form still works, but that visit isn't added to the count. Nothing is retried or stored elsewhere.

## Changes

We'll update this policy and the date above when we change what we collect.

## Contact

[CONTACT NAME AND ADDRESS]
