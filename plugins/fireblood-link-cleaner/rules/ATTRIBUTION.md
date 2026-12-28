# Rule List Attribution

`Fireblood Link Cleaner` bundles pre-fetched, offline snapshots of the following open-source tracking-parameter rule lists:

- **ClearURLs / Rules** (`rules/clearurls.min.json`)
  - Upstream: <https://github.com/ClearURLs/Rules>
  - License: LGPL-3.0
  - Provides 206 provider rules covering tracking parameters, referral marketing parameters, raw regex rules, exceptions, and redirect unwrapping rules.

- **AdGuard TrackParamFilter** (compiled into `rules/adguard-extra.json`)
  - Upstream: <https://github.com/AdguardTeam/AdguardFilters> (`TrackParamFilter/sections/`)
  - License: GPL-3.0
  - Source sections compiled: `general.txt`, `specific.txt`, `allowlist.txt`.

No remote requests are performed automatically at runtime. Rule updates only happen when the user explicitly clicks **Update Rules** in the popup.
