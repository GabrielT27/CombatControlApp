import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { CookiePreferencesButton } from '../components/CookieConsent'
import { Brand } from '../components/Brand'
import './LegalPages.css'

type LegalSection = {
  heading: string
  paragraphs?: string[]
  bullets?: string[]
}

const policies: Record<string, { title: string; updated: string; intro: string; sections: LegalSection[] }> = {
  '/privacidade': {
    title: 'Política de Privacidade',
    updated: '16 de dezembro de 2026',
    intro: 'Esta política explica como o app.combate trata dados no sistema de gestão de centros de treinamento (CTs), em conformidade com a Lei nº 13.709/2018 (LGPD).',
    sections: [
      {
        heading: 'Quem trata os dados e a quem se aplica',
        paragraphs: [
          'O CT que cadastra e administra seus alunos decide as finalidades e os meios do tratamento dos dados de seus membros e atua como controlador desses dados. O app.combate fornece a plataforma e trata dados conforme as instruções do CT, na função de operador quando aplicável. Para os dados de conta e operação da própria plataforma, o app.combate poderá atuar como controlador.',
          'O canal de contato do encarregado (DPO) do CT é o endereço informado pelo próprio CT no campo email_dpo de suas configurações. Se esse endereço não estiver informado, solicite ao CT o canal de atendimento do controlador ou utilize o suporte da plataforma indicado nos canais oficiais do app.combate.',
        ],
      },
      {
        heading: 'Dados tratados e necessidade',
        bullets: [
          'Cadastro e conta: nome, e-mail de autenticação, telefone quando informado e identificadores necessários para vincular a conta ao CT.',
          'Operação do CT: modalidade, graduação, frequência, presenças e informações de cobrança e plano mantidas pelo CT.',
          'Dados sensíveis: biometria facial e, quando informado pelo titular, dados de saúde ou aptidão física. O app.combate não solicita diagnóstico médico para o cadastro.',
          'Imagem: fotos coletivas e registros visuais somente para finalidades autorizadas e conforme a permissão registrada pelo CT.',
          'Dados técnicos estritamente necessários: informações de sessão, segurança e preferência de cookies.',
        ],
      },
      {
        heading: 'Biometria facial e dados sensíveis',
        paragraphs: [
          'Quando o CT habilita o reconhecimento facial, a câmera é processada localmente no navegador para detectar o rosto e gerar um vetor matemático facial com 128 valores numéricos (floats). O vídeo bruto não é enviado para servidores externos nem transmitido em loop para a nuvem. Se o titular autorizar a funcionalidade, o vetor pode ser enviado e armazenado no Supabase para comparar a identificação e registrar presença; portanto, o vetor continua sendo dado pessoal sensível biométrico.',
          'A biometria somente deve ser capturada após consentimento específico, destacado e informado do aluno ou de seu responsável legal, quando aplicável, nos termos do art. 11, I, da LGPD. A finalidade é identificação para check-in no CT. A alternativa é o registro manual de presença. A autorização de imagem e a declaração de aptidão física são finalidades distintas e não substituem o consentimento biométrico.',
          'O consentimento pode ser revogado a qualquer momento. A revogação interrompe novos usos e solicita a exclusão do vetor e o registro de consentimento; dados que precisem ser mantidos por obrigação legal ou para exercício regular de direitos serão tratados conforme essa finalidade e pelo prazo aplicável.',
        ],
      },
      {
        heading: 'Finalidades e bases legais',
        paragraphs: [
          'Os dados são usados para autenticar usuários, administrar o CT, organizar turmas e presenças, acompanhar graduações, registrar cobranças, proteger a plataforma e atender solicitações. Conforme o contexto, as bases legais podem incluir execução de contrato ou procedimentos preliminares, cumprimento de obrigação legal, exercício regular de direitos, legítimo interesse avaliado com respeito aos direitos do titular e consentimento.',
          'Dados biométricos e outros dados sensíveis são tratados apenas quando necessário e com uma hipótese legal do art. 11 da LGPD aplicável. Para reconhecimento facial, a plataforma requer consentimento específico e destacado. A ausência ou revogação não deve impedir o uso do check-in manual.',
        ],
      },
      {
        heading: 'Compartilhamento e segurança',
        paragraphs: [
          'Os dados podem ser tratados pelo CT e pelos prestadores de infraestrutura necessários à operação do serviço, incluindo autenticação, banco de dados e armazenamento, sob controles contratuais e técnicos apropriados. Não comercializamos dados pessoais. O CT deve limitar o acesso aos dados de seus alunos a pessoas autorizadas.',
          'Adotamos controles de acesso, isolamento por CT e medidas de segurança compatíveis com o risco. Nenhum sistema conectado à internet pode garantir segurança absoluta; incidentes são tratados conforme a legislação aplicável.',
        ],
      },
      {
        heading: 'Retenção',
        paragraphs: [
          'Os dados são mantidos pelo período necessário às finalidades informadas, à relação com o CT, à prestação do serviço e ao cumprimento de obrigações legais ou regulatórias, ou ao exercício regular de direitos. Após o encerramento da finalidade, os dados são eliminados ou anonimizados quando possível, respeitados prazos legais e cópias de segurança sujeitas a ciclos técnicos de expiração.',
        ],
      },
      {
        heading: 'Direitos do titular',
        paragraphs: ['Nos termos da LGPD, o titular pode solicitar, conforme aplicável:'],
        bullets: [
          'confirmação da existência de tratamento e acesso aos dados;',
          'correção de dados incompletos, inexatos ou desatualizados;',
          'anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade;',
          'portabilidade, observados os segredos comercial e industrial e a regulamentação;',
          'informações sobre compartilhamento, consequências da negativa de consentimento e possibilidade de revogá-lo;',
          'eliminação dos dados tratados com consentimento, ressalvadas as hipóteses legais de conservação;',
          'oposição, revisão de decisões automatizadas e petição perante a ANPD, nos termos da lei.',
        ],
      },
      {
        heading: 'Atualizações',
        paragraphs: ['Esta política pode ser atualizada para refletir mudanças legais, técnicas ou operacionais. A versão vigente será publicada nesta página, com a data de atualização.'],
      },
    ],
  },
  '/termos': {
    title: 'Termos de Uso',
    updated: '16 de dezembro de 2026',
    intro: 'Estes termos disciplinam o uso do app.combate por centros de treinamento, seus gestores, professores e alunos.',
    sections: [
      {
        heading: 'Uso da plataforma',
        paragraphs: [
          'O app.combate oferece ferramentas de gestão de CT, cadastro de alunos, turmas, presença, graduação, comunicados e acompanhamento financeiro. O acesso é pessoal, sujeito à autenticação e às permissões atribuídas. O usuário deve manter suas credenciais em sigilo, fornecer informações corretas e avisar o CT sobre uso não autorizado.',
          'É proibido tentar acessar dados de outro CT ou usuário, interferir na segurança ou disponibilidade do sistema, inserir conteúdo ilícito ou utilizar a plataforma para finalidade incompatível com a lei.',
        ],
      },
      {
        heading: 'Responsabilidades do gestor e do CT',
        bullets: [
          'manter dados empresariais, canais de contato, preços, regras e informações de alunos atualizados;',
          'definir permissões de acesso, orientar sua equipe e revisar os dados cadastrados;',
          'informar os alunos sobre o tratamento de dados, obter e registrar consentimentos válidos antes de usar biometria ou imagem, e atender pedidos de titulares;',
          'oferecer alternativa de check-in sem biometria e não condicionar acesso a consentimento facultativo;',
          'definir e comunicar diretamente seus planos, cobranças, cancelamentos e condições comerciais aos alunos.',
        ],
      },
      {
        heading: 'Responsabilidades do aluno',
        bullets: [
          'manter seus dados de conta corretos e proteger suas credenciais;',
          'usar os recursos de acordo com sua finalidade e respeitar os demais membros do CT;',
          'ler as informações apresentadas antes de fornecer consentimento e utilizar os canais de contato do CT para exercer direitos ou corrigir dados.',
        ],
      },
      {
        heading: 'Dados, conteúdo e disponibilidade',
        paragraphs: [
          'O CT permanece responsável pelos dados e conteúdos que insere e pelas instruções que fornece à plataforma. O usuário não deve inserir dados excessivos ou dados de terceiros sem autorização ou base legal. O serviço pode receber manutenção e sofrer indisponibilidades temporárias; serão adotadas medidas razoáveis para preservar a operação e os dados.',
        ],
      },
      {
        heading: 'Atividade física e aptidão',
        paragraphs: [
          'Artes marciais e exercícios intensos envolvem esforço físico e risco de lesões. O aluno declara que buscará avaliação profissional quando necessário, informará ao CT restrições relevantes e interromperá a atividade se sentir dor, mal-estar ou risco à saúde. A declaração de aptidão registrada no sistema não substitui avaliação médica, não é diagnóstico e não afasta deveres legais de segurança do CT ou dos profissionais.',
        ],
      },
      {
        heading: 'Cancelamento e atendimento',
        paragraphs: [
          'O acesso pode ser encerrado pelo usuário ou pelo CT conforme as condições comerciais aplicáveis, sem prejuízo de direitos previstos em lei. O uso da plataforma pelo CT e os planos oferecidos ao aluno podem ter relações contratuais distintas; o app.combate não substitui o canal de atendimento do CT para cobranças ou cancelamento do plano de treinamento.',
          'Estes termos não limitam direitos obrigatórios previstos no Código de Defesa do Consumidor ou na legislação de proteção de dados.',
        ],
      },
    ],
  },
  '/cookies': {
    title: 'Política de Cookies',
    updated: '16 de dezembro de 2026',
    intro: 'Esta política descreve o uso de cookies e armazenamento local pelo app.combate e como controlar preferências.',
    sections: [
      {
        heading: 'Tecnologias estritamente necessárias',
        paragraphs: [
          'O sistema utiliza armazenamento essencial para autenticação e manutenção de sessão, segurança e para lembrar sua escolha de consentimento de cookies no navegador. Essas tecnologias são necessárias à prestação das funções solicitadas e não são usadas para publicidade.',
          'A preferência de cookies fica no localStorage do navegador. Remover os dados do navegador ou usar outro dispositivo pode fazer o aviso aparecer novamente.',
        ],
      },
      {
        heading: 'Analytics opcional',
        paragraphs: [
          'Recursos de analytics, quando disponibilizados, são opcionais. Não devem ser carregados scripts, pixels, widgets ou embeds de terceiros antes de uma escolha afirmativa para analytics. A opção “Apenas Essenciais” mantém esses recursos desativados. O app.combate não incorpora conteúdo externo automaticamente sem consentimento explícito prévio.',
          'A escolha pode ser alterada a qualquer momento pelo botão “Preferências de cookies” disponível nas áreas de perfil e configurações.',
        ],
      },
      {
        heading: 'Como escolher',
        paragraphs: [
          'No aviso inicial, você pode aceitar todas as categorias, manter apenas as essenciais ou personalizar analytics. A recusa de categorias opcionais não impede o uso das funções principais do sistema.',
        ],
      },
    ],
  },
  '/reembolso': {
    title: 'Política de Reembolso e Cancelamento',
    updated: '16 de dezembro de 2026',
    intro: 'As condições de cobrança dependem de quem contratou o serviço. Esta política diferencia o plano do CT no app.combate das mensalidades de treinamento cobradas pelo próprio CT.',
    sections: [
      {
        heading: 'Direito de arrependimento',
        paragraphs: [
          'Nas contratações realizadas fora do estabelecimento comercial, inclusive pela internet, o consumidor pode exercer o direito de arrependimento no prazo de 7 (sete) dias corridos, contado da assinatura ou do recebimento do serviço, conforme o art. 49 do Código de Defesa do Consumidor. O pedido deve ser enviado ao fornecedor indicado no comprovante ou contrato. Os valores pagos durante o prazo legal serão devolvidos conforme a legislação, sem prejuízo de direitos mais favoráveis.',
        ],
      },
      {
        heading: 'Plano do CT com o app.combate',
        paragraphs: [
          'O gestor do CT pode solicitar o cancelamento da assinatura do app.combate pelo canal de gestão disponibilizado na plataforma ou pelo suporte oficial do serviço. Quando o cancelamento for efetivado, novas renovações e cobranças futuras serão interrompidas. Valores vencidos ou correspondentes a serviços já prestados permanecem sujeitos ao contrato e à lei. Reembolsos de períodos não utilizados dependem da oferta, do contrato aplicável e dos direitos legais do contratante.',
          'O prazo de processamento, a forma de pagamento e os detalhes da renovação devem ser informados no momento da contratação e no comprovante. Em caso de divergência, prevalecem a legislação de consumo e as condições mais favoráveis legalmente aplicáveis.',
        ],
      },
      {
        heading: 'Mensalidades de treinamento do aluno',
        paragraphs: [
          'A mensalidade de aulas é cobrada pelo CT, que define seus valores, vencimentos, renovação e regras de cancelamento. O aluno deve encaminhar o pedido diretamente ao CT pelos canais informados por ele. O cancelamento solicitado deve impedir cobranças de períodos futuros após sua efetivação, sem afastar valores vencidos ou obrigações legalmente devidas. O app.combate fornece ferramentas administrativas e não decide, em nome do CT, pedidos de reembolso.',
        ],
      },
      {
        heading: 'Como solicitar',
        paragraphs: [
          'Informe o nome do contratante, o serviço, a data da contratação e o pedido desejado ao fornecedor responsável indicado no contrato ou comprovante. Evite enviar dados de pagamento completos ou senhas. Se não souber quem é o fornecedor, consulte a área de configurações do CT ou os canais oficiais de atendimento.',
        ],
      },
    ],
  },
}

export function LegalFooterLinks() {
  return (
    <nav aria-label="Informações legais" className="legal-footer-links">
      <Link to="/privacidade">Privacidade</Link>
      <Link to="/termos">Termos de Uso</Link>
      <Link to="/cookies">Cookies</Link>
      <Link to="/reembolso">Reembolso</Link>
    </nav>
  )
}

export function CompanyDetails({
  values,
}: {
  values: {
    nome: string
    razao_social: string | null
    cnpj_cpf: string | null
    email_dpo: string | null
    endereco: string | null
  }
}) {
  return (
    <dl className="legal-company-details">
      {([
        ['Nome', values.nome],
        ['Razão social', values.razao_social],
        ['CNPJ / CPF', values.cnpj_cpf],
        ['E-mail do encarregado (DPO)', values.email_dpo],
        ['Endereço', values.endereco],
      ] as const).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value?.trim() || 'Não informado pelo CT'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function LegalPage() {
  const { pathname } = useLocation()
  const policy = policies[pathname.replace(/\/+$/, '') || '/']
  if (!policy) return null

  return (
    <main className="legal-page">
      <header className="legal-header">
        <Link aria-label="Voltar ao login" className="legal-back" to="/login">
          <ArrowLeft size={17} /> <span>Voltar</span>
        </Link>
        <Brand compact />
      </header>
      <article className="legal-document">
        <p className="legal-kicker">APP.COMBATE · INFORMAÇÕES LEGAIS</p>
        <h1>{policy.title}</h1>
        <p className="legal-updated">Atualizada em {policy.updated}</p>
        <p className="legal-intro">{policy.intro}</p>
        {policy.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            {section.bullets && (
              <ul>{section.bullets.map((item) => <li key={item}>{item}</li>)}</ul>
            )}
          </section>
        ))}
        {pathname === '/cookies' && <CookiePreferencesButton />}
        <footer>
          <LegalFooterLinks />
          <Link className="legal-login-link" to="/login">Acessar o app.combate</Link>
        </footer>
      </article>
    </main>
  )
}
