import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import { decrypt } from '@/lib/session'
import DeleteAccountButton from './DeleteAccountButton'

export const metadata: Metadata = {
  title: 'Eliminar conta · Bué de Mestres',
}

export const dynamic = 'force-dynamic'

export default async function EliminarContaPage() {
  const store = await cookies()
  const session = await decrypt(store.get('bdm_session')?.value)
  const loggedIn = Boolean(session?.userId)

  return (
    <div className="mx-auto min-h-screen max-w-3xl bg-gray-50 p-8">
      <div className="rounded-2xl border bg-white p-8 shadow-sm">
        <p className="mb-2 text-sm font-bold uppercase tracking-wider text-orange-600">Bué de Mestres</p>
        <h1 className="mb-2 text-3xl font-bold text-gray-900">Eliminar a tua conta</h1>
        <p className="mb-8 text-sm text-gray-500">
          Aplica-se às apps Bué de Mestres (clientes), Bué de Mestres Pro (mestres) e ao site.
        </p>

        <div className="space-y-6 text-sm leading-6 text-gray-700">
          <section>
            <h2 className="mb-2 text-lg font-bold text-gray-900">Como eliminar</h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Na app:</strong> abre o <strong>Perfil</strong> e toca em <strong>Eliminar conta</strong>.
                Confirma e a conta é eliminada de imediato.
              </li>
              <li>
                <strong>No site:</strong>{' '}
                <Link href="/entrar?redirect=/eliminar-conta" className="font-semibold text-blue-600 hover:underline">
                  entra na tua conta
                </Link>{' '}
                e volta a esta página para usar o botão abaixo.
              </li>
              <li>
                <strong>Por pedido:</strong> se não conseguires entrar, abre um pedido no{' '}
                <Link href="/ajuda" className="font-semibold text-blue-600 hover:underline">
                  Centro de Ajuda
                </Link>{' '}
                com o número de telemóvel da conta. Tratamos o pedido em até 30 dias.
              </li>
            </ol>
            <p className="mt-2">
              Não é possível eliminar a conta enquanto tiveres um trabalho em curso. Conclui-o ou cancela-o primeiro.
            </p>
          </section>

          <section>
            <h2 className="mb-2 text-lg font-bold text-gray-900">O que é apagado</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Nome, e-mail, número de telemóvel e fotografia de perfil.</li>
              <li>Acesso à conta (login na app e no site) e sessões activas.</li>
              <li>Localização, descrição, contactos e perfil público de mestre.</li>
              <li>Notificações, favoritos, propostas abertas e registos de notificações push.</li>
            </ul>
          </section>

          <section>
            <h2 className="mb-2 text-lg font-bold text-gray-900">O que é guardado</h2>
            <p>
              Por obrigação legal e fiscal, guardamos o histórico de trabalhos, pagamentos e comissões,
              mas <strong>anonimizado</strong>: deixa de estar associado ao teu nome ou contacto. Estes
              registos são conservados pelo período exigido pela lei moçambicana. O saldo que fique na
              carteira não é reembolsado automaticamente; pede o levantamento antes de eliminar a conta.
            </p>
          </section>

          <section className="border-t pt-6">
            {loggedIn ? (
              <DeleteAccountButton />
            ) : (
              <p>
                <Link href="/entrar?redirect=/eliminar-conta" className="font-semibold text-blue-600 hover:underline">
                  Entra na tua conta
                </Link>{' '}
                para a eliminar a partir desta página.
              </p>
            )}
          </section>
        </div>

        <div className="mt-8 border-t pt-6 text-sm">
          <Link href="/privacidade" className="font-semibold text-blue-600 hover:underline">
            Política de Privacidade
          </Link>
        </div>
      </div>
    </div>
  )
}
