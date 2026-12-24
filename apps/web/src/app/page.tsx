import type { Metadata } from 'next'
import Link from 'next/link'
import { AdsRail } from '@/components/ads/AdsRail'
import { loadDiscoveryData } from '@/lib/discovery-server'
import { getOptionalSession } from '@/lib/session'
import DiscoveryView from './resultados/DiscoveryView'
import './resultados/discovery.css'

export const dynamic = 'force-dynamic'

const ANDROID_CLIENTE =
  'https://github.com/afonsinhobrown/buedemestres/releases/download/apps-latest/bue-de-mestres-cliente.apk'
const ANDROID_PRO =
  'https://github.com/afonsinhobrown/buedemestres/releases/download/apps-latest/bue-de-mestres-pro.apk'

export const metadata: Metadata = {
  // O manifest global é o do painel de gestão; aqui instalaria o ícone errado.
  manifest: null,
  title: 'Bué de Mestres — Encontrar mestres perto de ti',
  description:
    'Precisas de um mestre? Encontra mecânicos, electricistas, canalizadores, explicadores e outros profissionais verificados perto de ti, em Moçambique.',
}

export default async function HomePage() {
  const data = await loadDiscoveryData({})
  const session = await getOptionalSession().catch(() => null)

  return (
    <DiscoveryView
      {...data}
      q=""
      verifiedOnly={false}
      availableOnly={false}
      isAuthenticated={Boolean(session?.userId)}
      home
    >
      <div className="dx-home-content">
        <section className="shell dx-home-intro">
          <p className="kicker">Moçambique · Ofícios verificados</p>
          <h2 className="h2">Precisas de um mestre? Bué deles, no teu bairro.</h2>
          <p className="mut">
            Descreves o que precisas, o mestre mais perto aceita e pagas só depois do
            serviço feito. Sem intermediários e sem surpresas.
          </p>
        </section>

        <section className="shell dx-apps" id="aplicacoes" aria-labelledby="apps-title">
          <div className="dx-apps-head">
            <p className="kicker">Aplicações</p>
            <h2 id="apps-title" className="h2">
              Leva o Bué de Mestres contigo
            </h2>
            <p className="mut">
              No Android instala o APK. No iPhone instala pelo Safari, sem App Store.
              No computador usa a versão web.
            </p>
          </div>

          <div className="dx-apps-grid">
            <article className="dx-app-card">
              <p className="kicker">Cliente</p>
              <h3>Pedir um mestre</h3>
              <p className="mut">
                Descreve o problema, acompanha a chegada e paga só depois do serviço.
              </p>
              <div className="dx-app-actions">
                <a className="btn b1" href={ANDROID_CLIENTE} download>
                  Baixar APK (Android)
                </a>
                <Link className="btn b1" href="/iphone">
                  Instalar no iPhone
                </Link>
                <Link className="btn b2" href="/apps/cliente-v2">
                  Abrir no navegador
                </Link>
              </div>
            </article>

            <article className="dx-app-card">
              <p className="kicker">Mestre</p>
              <h3>Receber trabalhos</h3>
              <p className="mut">
                Recebe pedidos perto de ti, combina o preço e gere os trabalhos.
              </p>
              <div className="dx-app-actions">
                <a className="btn b1" href={ANDROID_PRO} download>
                  Baixar APK (Android)
                </a>
                <Link className="btn b1" href="/iphone">
                  Instalar no iPhone
                </Link>
                <Link className="btn b2" href="/apps/pro-v2">
                  Abrir no navegador
                </Link>
              </div>
            </article>
          </div>
        </section>

        <section className="shell">
          <h2 id="como-funciona" className="h2 h2s h2s--flush">
            Como funciona
          </h2>
          <div className="how">
            <div>
              <b>1</b>
              <h3>Descreve o que precisas</h3>
              <p>
                Indica o problema e onde estás. Se for urgente, o pedido segue logo para
                os mestres mais próximos.
              </p>
            </div>
            <div>
              <b>2</b>
              <h3>Um mestre aceita</h3>
              <p>
                Vês quem é, a avaliação e a chegada no mapa. O preço é combinado na
                aplicação.
              </p>
            </div>
            <div>
              <b>3</b>
              <h3>Pagas e avalias</h3>
              <p>
                O valor fica retido até confirmares o serviço. Depois, avalias o mestre.
              </p>
            </div>
          </div>
        </section>

        <div className="shell">
          <div
            id="para-mestres"
            className="placa py band"
            style={{ transform: 'rotate(-.5deg)' }}
          >
            Tens um ofício? Cria a tua placa.
            <Link href="/registar?redirect=/pro/activar" className="btn b1 ml-4">
              Criar a minha placa
            </Link>
          </div>
        </div>

        <AdsRail />

        <footer className="foot">
          <div className="shell foot-in">
            <span>Bué de Mestres</span>
            <span style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <Link href="/termos">Termos</Link>
              <Link href="/privacidade">Privacidade</Link>
              <Link href="/faq">FAQ</Link>
              <Link href="/ajuda">Ajuda</Link>
              <Link href="#aplicacoes">Aplicações</Link>
            </span>
          </div>
        </footer>
      </div>
    </DiscoveryView>
  )
}
