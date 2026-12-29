export const config = {
  path: '/about',
  hydration: false,
  seo: {
    title: 'About — Gate C Fixture',
    description: 'Gate C AI-DX fixture about route',
    canonical: 'http://localhost:3000/about',
  },
} as const;

export const metadata = {
  policy: 'public',
} as const;

export async function loader() {
  return { heading: 'About Gate C' };
}

export function Page(data: Awaited<ReturnType<typeof loader>>) {
  return { heading: data.heading };
}
