# Privacy policy: how Daywalker counts unique users

> **Draft for legal review.** This describes what the platform does in the code on this branch. It is not legal advice. Have a lawyer review it, and check the rules for each region where you turn consent on, before you publish it.

Last updated: [DATE]

## Who this covers

This policy covers two groups:

- **Account holders:** people who sign up for an account on Daywalker, and who sign in to manage applications, subscriptions and settings.
- **Site visitors:** people who use a website or app that runs a Daywalker consent form or SDK.

## What we collect about account holders

For account holders we store what's needed to run the account: email, name, password hash, and any multi-factor settings they choose. This is covered by our account terms, not this unique-user policy.

When a signed-in account holder uses a Daywalker application, we count them once per month. We record their account ID, not their name, email or anything else about them.

## What we collect about site visitors

Site visitors are asked to accept or decline a consent form before we identify them. The form's text is set by the site owner, and the platform can turn it on or off for a region.

**If a visitor accepts:**
- We set a first-party cookie named `sa_vid`. Its value is a random identifier with no link to the visitor's name, email or account.
- The cookie expires at the end of the calendar month (UTC), so the identifier changes every month. A visitor is counted once per month.
- We record the identifier in an approximate count of unique visitors per application per month. Counts use a HyperLogLog, so they're accurate to about 1%.
- We don't store a list of visitor identifiers. The count holds only the number of unique visitors, not who they are.

**If a visitor declines, or the form is off for their region:**
- We don't issue any identifier, and we don't store anything about them.
- We don't count them as a unique visitor. We count them only if they sign in to an account, as described above.

**Region:** To decide whether to show the form, we read the visitor's country or state from the request headers set by our network provider. We don't store the region with the visitor's record.

**Fingerprinting (off by default):** A platform administrator can allow site owners to offer a fingerprint-based identifier as an alternative to the cookie. This only happens after the visitor accepts the form. Before we turn this on for any region, we will update this policy to describe exactly what signals are used.

## How long we keep it

- Visitor cookies expire at the end of the month.
- Monthly visitor counts are kept for 45 days so the previous month can be reported, then removed.
- Account data is kept while the account exists, as described in the account terms.

## What we don't do

- We don't sell visitor data.
- We don't share identifiers with advertisers.
- We don't try to link a visitor to a name, email, or account unless they sign in.
- We don't count people who declined.

## Site owners

Site owners set the consent text and choose which regions show the form. They must show the form where the law requires consent, and their own privacy policy must describe their use of Daywalker. A site owner's SDK or embed displays the form and sends the visitor's answer to Daywalker.

## Your choices

- **Visitors:** decline the consent form, or clear the `sa_vid` cookie at any time. Declining means you're not counted.
- **Account holders:** you can request a copy of your account data, correct it, or delete your account. Contact us at [CONTACT EMAIL].

## Changes

We'll update this policy and the date above when we change what we collect.

## Contact

[CONTACT NAME AND ADDRESS]
