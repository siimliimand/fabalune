## ADDED Requirements

### Requirement: Public pricing page

The site SHALL serve a public pricing page in every enabled language, at a stable localized address. Anyone can open it without an account. It SHALL state:

- every plan offered, with its price, its billing period and whether tax is included, the default plan shown first;
- what stays free and what a subscription unlocks, consistent with the access model;
- that the merchant-of-record provider handles payment;
- a link to the refund policy and a link to the terms;
- the mandatory AI-narration disclosure.

The prices shown SHALL equal the prices the checkout charges for the same plans. The page SHALL offer a purchase action only while checkout is available. Until then it SHALL say that subscriptions are not yet open, and its main action SHALL lead to the free content. The page SHALL be reachable from the footer of every page and listed in the per-language sitemap as an indexable page with a canonical address, subject to the site-wide crawler policy.

#### Scenario: Visitor reads the pricing page

- **WHEN** a visitor without an account opens the pricing page
- **THEN** the page lists every plan with its price, billing period and tax treatment, the default plan first, and states what is free, what the subscription unlocks, and who processes payment

#### Scenario: Checkout not yet available

- **WHEN** the pricing page renders while no checkout is available
- **THEN** it states that subscriptions are not yet open, shows no purchase action, and its main action leads to the free stories

#### Scenario: Prices match the checkout

- **WHEN** a plan's price changes in the provider's catalog
- **THEN** the pricing page is updated to the same price before or together with the change, so a visitor is never charged a different amount from the one the page shows

#### Scenario: Footer and sitemap

- **WHEN** any public page renders, or the per-language sitemap is generated
- **THEN** the footer links to the pricing page in the current language, and the sitemap lists it alongside the other static pages

#### Scenario: Refund and terms links

- **WHEN** a visitor reads the pricing page
- **THEN** links to the refund policy and the terms in the same language are present
