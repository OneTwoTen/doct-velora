import { formatGreeting } from '../../shared/contracts';

export const config = {
  path: '/',
  hydration: false,
  seo: {
    title: 'Home — Gate C Fixture',
    description: 'Gate C AI-DX fixture home route',
    canonical: 'http://localhost:3000/',
  },
} as const;

export const metadata = {
  policy: 'public',
} as const;

export async function loader() {
  return formatGreeting('Home');
}

export function Page(data: Awaited<ReturnType<typeof loader>>) {
  return { title: data.title, message: data.message };
}
