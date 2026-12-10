# Archived Admin Views

`OrgOverview.tsx` and `PlatformOverview.tsx` were moved here from `src/components/admin/` so they are preserved cleanly for future multi-club releases without being imported or bundled into active production client JS (`0 KB` runtime impact).

To re-enable later:
1. Import `OrgOverview` / `PlatformOverview` back into `src/app/page.tsx`.
2. Restore the `org_admin` and `platform_admin` navigation tabs in `src/app/page.tsx`, `src/components/navigation/MobileNav.tsx`, and `src/components/auth/LoginPage.tsx`.
