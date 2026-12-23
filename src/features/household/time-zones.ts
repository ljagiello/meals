/** A handful is enough: the zone in use, this phone's, and the ones of the US. */
const US = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Anchorage",
  "Pacific/Honolulu",
];

/** "Pacific Time" */
export function zoneName(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longGeneric",
  }).formatToParts();
  const name = parts.find((part) => part.type === "timeZoneName")?.value;
  return name?.replace("Hawaii-Aleutian Standard", "Hawaii") ?? timeZone;
}

/** Zones with one name are one choice; the zone in use wins, so it is always checked. */
export function zoneChoices(
  current: string,
  phone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): { zone: string; name: string }[] {
  const seen = new Set<string>();
  return [current, ...US, phone].flatMap((zone) => {
    const name = zoneName(zone);
    if (seen.has(name)) return [];
    seen.add(name);
    return [{ zone, name }];
  });
}
