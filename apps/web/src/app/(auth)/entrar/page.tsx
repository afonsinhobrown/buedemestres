import { EntrarForm } from './EntrarForm'

type EntrarPageProps = {
  searchParams: Promise<{ redirect?: string | string[] }>
}

export default async function EntrarPage({ searchParams }: EntrarPageProps) {
  const params = await searchParams
  const raw = params.redirect
  const redirectTo =
    typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') ? raw : ''

  return <EntrarForm redirectTo={redirectTo} />
}
