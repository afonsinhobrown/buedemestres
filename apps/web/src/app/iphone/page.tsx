import type { Metadata } from 'next'
import Link from 'next/link'
import '../resultados/discovery.css'

export const metadata: Metadata = {
  title: 'Instalar no iPhone — Bué de Mestres',
  description: 'Instala o Bué de Mestres no iPhone pelo Safari, sem App Store.',
  manifest: null,
}

export default function IphonePage() {
  return (
    <main className="shell py-8">
      <Link href="/">← Início</Link>
      <h1 className="h2 mt-6">Instala a app no iPhone</h1>
      <p className="mut mt-2">Sem App Store. Abre esta página no Safari e escolhe a tua app.</p>

      <div className="dx-apps-grid">
        <a className="btn b1 inline-flex items-center justify-center" href="/apps/cliente-v2">
          Preciso de um mestre
        </a>
        <a className="btn b2 inline-flex items-center justify-center" href="/apps/pro-v2">
          Sou mestre
        </a>
      </div>

      <h2 className="h2 mt-10">Depois de abrir a app</h2>
      <ol className="mt-4 list-decimal space-y-3 pl-6 text-lg">
        <li>
          Toca em <b>Partilhar</b> (o quadrado com a seta para cima).
        </li>
        <li>
          Escolhe <b>Adicionar ao ecrã principal</b> e confirma.
        </li>
        <li>
          Abre a app pelo novo ícone, entra na tua conta e toca em <b>Ativar</b> para receberes
          notificações.
        </li>
      </ol>
      <p className="mut mt-6">As notificações precisam do iOS 16.4 ou mais recente.</p>
    </main>
  )
}
