import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import '../resultados/discovery.css'

export const metadata: Metadata = {
  title: 'Instalar no iPhone — Bué de Mestres',
  description: 'Instala o Bué de Mestres no iPhone pelo Safari, sem App Store.',
  manifest: null,
}

const APPS = [
  {
    href: '/apps/cliente-v2',
    title: 'Pedir um mestre',
    text: 'Descreve o problema, acompanha a chegada e paga só depois do serviço.',
    action: 'Abrir a app Cliente',
  },
  {
    href: '/apps/pro-v2',
    title: 'Receber trabalhos',
    text: 'Recebe pedidos perto de ti, combina o preço e gere os trabalhos.',
    action: 'Abrir a app Mestre',
  },
]

const STEPS = [
  { title: 'Toca em Partilhar', text: 'É o quadrado com a seta para cima, na barra do Safari.' },
  { title: 'Adicionar ao ecrã principal', text: 'Escolhe esta opção na lista e confirma.' },
  {
    title: 'Abre pelo novo ícone',
    text: 'Entra na tua conta e toca em Ativar para receberes notificações (iOS 16.4 ou mais recente).',
  },
]

export default function IphonePage() {
  return (
    <div className="dx-page is-home">
      <header className="dx-topbar">
        <Link href="/" className="dx-brand" aria-label="Bué de Mestres — início">
          <span className="dx-brand-mark" aria-hidden="true">
            🛠️
          </span>
          <span className="dx-brand-name">
            Bué de Mestres
            <span>O serviço certo, na hora certa, perto de ti.</span>
          </span>
        </Link>
        <div className="dx-top-actions">
          <Link href="/ajuda" className="dx-nav-link">
            Ajuda
          </Link>
          <Link href="/" className="dx-btn dx-btn-yellow">
            Início
          </Link>
        </div>
      </header>

      <main className="dx-home-content flex-1">
        <section className="shell dx-apps">
          <div className="dx-apps-head">
            <h1 className="h2">Instala a app no teu iPhone</h1>
            <p className="mut">
              Não precisas da App Store. Abre esta página no Safari e escolhe a tua app.
            </p>
          </div>
          <div className="dx-apps-grid">
            {APPS.map((app) => (
              <article key={app.href} className="dx-app-card">
                <div className="flex items-center gap-4">
                  <Image
                    src={`${app.href}/icons/icon-192.png`}
                    alt=""
                    width={64}
                    height={64}
                    className="shrink-0 rounded-[10px]"
                  />
                  <div>
                    <h2 className="dx-app-title">{app.title}</h2>
                    <p className="mut">{app.text}</p>
                  </div>
                </div>
                <div className="dx-app-actions">
                  {/* Ligação normal: a app é um site próprio, fora do router do Next. */}
                  <a className="btn b1" href={app.href}>
                    {app.action}
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="shell">
          <h2 className="h2 h2s h2s--flush">Depois de abrir a app</h2>
          <div className="how">
            {STEPS.map((step, index) => (
              <div key={step.title}>
                <b>{index + 1}</b>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="shell foot-in">
          <span>Bué de Mestres</span>
          <span className="flex flex-wrap gap-4">
            <Link href="/termos">Termos</Link>
            <Link href="/privacidade">Privacidade</Link>
            <Link href="/ajuda">Ajuda</Link>
          </span>
        </div>
      </footer>
    </div>
  )
}
