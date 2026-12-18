import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The campaign's old address: links and bookmarks keep working, query and all. */
export default async function OldJourneyPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  const rest = query.toString();
  permanentRedirect(rest ? `/journey?${rest}` : "/journey");
}
