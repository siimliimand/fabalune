# legal Specification

## Purpose

TBD - created by archiving change add-legal-pages. Update Purpose after archive.

## Requirements

### Requirement: Terms of service page

The site SHALL serve a terms-of-service page at a stable localized address (`/{lang}/terms`) that states the rules for using the service: what the service is and that all audio is narrated by AI voices under human editorial review, that accounts are for adults and child profiles are not permitted, what the subscriber pays for and that prices are decided by the server, the operator's right to change or discontinue the free catalog, acceptable use, a limitation of liability, and the governing law (Estonia). The operator identity SHALL be stated once in a single operator block shared by the legal pages.

#### Scenario: Visitor reads the terms

- **WHEN** a visitor opens `/{lang}/terms`
- **THEN** the page states the service rules including the AI-narration disclosure, the adults-only account rule and the governing law

#### Scenario: Unknown language

- **WHEN** a visitor requests `/xx/terms` for a language the site does not serve
- **THEN** the page is not found, as with every other literal page

### Requirement: Privacy policy page

The site SHALL serve a privacy policy at `/{lang}/privacy` that states in plain language what personal data the service collects (account email, authentication records, favorites, listening progress, optional digest opt-in), that it uses no third-party trackers or advertising, never knowingly collects children's personal data, keeps personal data in the European Union, and how a user exercises their rights: self-service account deletion plus the published contact address for everything else. The stated practices SHALL be consistent with the platform's privacy and security requirements.

#### Scenario: Visitor reads the privacy policy

- **WHEN** a visitor opens `/{lang}/privacy`
- **THEN** the page names every category of collected data, the no-trackers/no-ads/no-child-data commitments, the EU data location, and both routes to exercise rights (self-service deletion and the contact address)

### Requirement: Refund policy page

The site SHALL serve a refund policy at `/{lang}/refund` that states the payment provider of record (Paddle), a voluntary 14-day money-back guarantee on a first subscription purchase, the consumer's statutory EU withdrawal right for digital services, and how a refund is requested. The policy SHALL direct billing disputes to the merchant of record while keeping the operator's contact address available.

#### Scenario: Subscriber reads the refund policy

- **WHEN** a subscriber opens `/{lang}/refund`
- **THEN** the page states the 14-day money-back guarantee, the statutory withdrawal right, the merchant-of-record billing arrangement and the request route

### Requirement: Imprint page

The site SHALL serve an imprint at `/{lang}/imprint` presenting the operator block: legal name, address, country of establishment (Estonia), and the contact email address. Every operator field the owner has not yet supplied SHALL be visibly marked as a placeholder so the page never silently publishes an empty or invented legal identity.

#### Scenario: Visitor opens the imprint

- **WHEN** a visitor opens `/{lang}/imprint`
- **THEN** the page shows the operator block with the country of establishment and contact email, and any not-yet-supplied field is visibly marked as a placeholder

### Requirement: Legal pages reachable and discoverable

Every legal page SHALL be reachable from every page of the site through the footer, and SHALL be listed in the per-language sitemap as an indexable public page with a canonical address, subject to the site-wide crawler policy.

#### Scenario: Footer on every page

- **WHEN** any public page renders
- **THEN** the footer links to the terms, privacy, refund and imprint pages in the current language

#### Scenario: Sitemap inclusion

- **WHEN** the per-language sitemap is generated
- **THEN** it lists the four legal pages alongside the other static pages

### Requirement: Placeholder discipline

Legal copy SHALL be maintained in the site's message namespaces so that unfilled operator facts exist in exactly one place, and the imprint SHALL render placeholder markers for those facts until the owner replaces them. Publishing the payment-provider application or opening the site to indexing with placeholder fields still present SHALL be an owner checklist step, not a silent state.

#### Scenario: Unfilled operator field

- **WHEN** the imprint renders while the operator's legal name or address is still a placeholder value
- **THEN** the field is rendered as a clearly marked placeholder and the runbook's launch checklist carries the corresponding owner step
