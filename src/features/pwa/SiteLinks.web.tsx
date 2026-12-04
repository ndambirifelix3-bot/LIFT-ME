import { colors, fonts } from '@/theme';

/**
 * Links to the plain information pages (public/kenya.html, usa.html, drive.html). Real <a> links with a
 * full page load (not app navigation): those pages are not part of the app, and search engines follow them.
 */
const LINKS = [
  ['/kenya', 'Lift Me in Kenya'],
  ['/usa', 'Lift Me in the USA'],
  ['/drive', 'Drive with Lift Me'],
] as const;

export function SiteLinks() {
  return (
    <nav aria-label="About Lift Me" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, rowGap: 4 }}>
      {LINKS.map(([href, label]) => (
        <a key={href} href={href} style={{ color: colors.ivory, fontFamily: fonts.medium, fontSize: 13, opacity: 0.85 }}>{label}</a>
      ))}
    </nav>
  );
}
