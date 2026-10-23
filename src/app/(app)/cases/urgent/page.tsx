import { redirect } from 'next/navigation';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function UrgentCasesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (value) {
      query.set(key, Array.isArray(value) ? value[0] : value);
    }
  }
  const qs = query.toString();
  redirect(`/emergency${qs ? `?${qs}` : ''}`);
}
