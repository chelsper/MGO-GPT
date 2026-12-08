# Pipeline missing-status handling

NXT's complete opportunity list includes records with no status. Previously one
such record stopped the entire scan with a generic consistency warning.

- Missing, null, or blank status is retained as `status_missing` in the saved
  source, with `Needs review` rather than an assumed active/funded outcome.
- New records remain visible in Needs FY / review, outside fiscal-year totals.
- Linked app records keep their saved status, dates, and amounts while held for
  review. Identity conflicts, pending edits, and the recent-write grace remain
  protected. A later valid source status restores normal report classification.
- Malformed non-string statuses, identity errors, invalid amounts/dates, duplicate
  IDs, inconsistent paging, size limits, leases, and cooldowns remain enforced.
- The shared single-opportunity edit normalizer is unchanged. No schema changes,
  NXT writes, new permissions, or schedule changes are introduced.

Coverage includes full-scan publication, omitted/null/blank statuses, retained
linked outcomes, unchanged safety guards, review-only totals, and desktop/mobile
browser checks. A read-only predeployment audit of all 3,150 NXT opportunities
found 115 missing statuses and no remaining normalization or pagination failures.
This audit did not publish a source snapshot and is not proof of live refresh
completion; a postdeployment refresh must still complete names and publication.
