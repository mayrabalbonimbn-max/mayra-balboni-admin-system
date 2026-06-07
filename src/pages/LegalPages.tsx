import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LegalLinks from "@/components/LegalLinks";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { officialContacts } from "@/config/officialContacts";
import {
  CookieConsentPreferences,
  cookieCategories,
  defaultCookiePreferences,
  readCookieConsent,
  saveCookieConsent,
} from "@/lib/cookieConsent";

type LegalSection = {
  title: string;
  body: string[];
};

type LegalPageProps = {
  eyebrow: string;
  title: string;
  intro: string;
  sections: LegalSection[];
};

const revisionNotice = "Atualizada em 11 de maio de 2026.";

const { generalEmail } = officialContacts;
const contactSentence = `Para solicitações de privacidade, atendimento, contratos, pagamentos e galerias, entre em contato pelo e-mail: ${generalEmail}.`;

const LegalPage = ({ eyebrow, title, intro, sections }: LegalPageProps) => (
  <main className="min-h-dvh bg-[#f5f0ea] px-4 py-6 text-[#15110f] sm:px-5 md:px-8 md:py-8">
    <div className="mx-auto max-w-4xl">
      <Link to="/" className="text-[10px] font-black uppercase tracking-[0.24em] text-black/35 transition hover:text-black">
        Mayra Balboni
      </Link>

      <header className="mt-12 border-b border-black/10 pb-10">
        <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#9d4f61]">{eyebrow}</p>
        <h1 className="mt-4 text-3xl font-black uppercase italic tracking-tight sm:text-4xl md:text-6xl">{title}</h1>
        <p className="mt-5 max-w-3xl text-sm leading-7 text-black/55">{intro}</p>
        <p className="mt-5 rounded-2xl border border-[#9d4f61]/20 bg-[#9d4f61]/10 p-4 text-sm font-semibold leading-7 text-black/62">
          {revisionNotice}
        </p>
      </header>

      <div className="space-y-8 py-10">
        {sections.map((section) => (
          <section key={section.title} className="border-b border-black/10 pb-8">
            <h2 className="text-xl font-black uppercase italic tracking-tight">{section.title}</h2>
            <div className="mt-4 space-y-3 text-sm leading-7 text-black/62">
              {section.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <footer className="border-t border-black/10 py-8">
        <LegalLinks
          className="flex flex-wrap gap-4"
          linkClassName="text-[10px] font-black uppercase tracking-[0.18em] text-black/40 transition hover:text-black"
        />
      </footer>
    </div>
  </main>
);

export const PrivacyPage = () => (
  <LegalPage
    eyebrow="Privacidade"
    title="Política de Privacidade"
    intro="Esta política explica, em linguagem clara, como Mayra Balboni / Mayra Balboni Nunes trata dados pessoais no site, atendimento, formulários, contratos, pagamentos e galerias privadas."
    sections={[
      {
        title: "Controladora e contato",
        body: [
          `A controladora dos dados é Mayra Balboni / Mayra Balboni Nunes, responsável pela definição das finalidades e meios de tratamento relacionados aos serviços fotográficos, atendimento, contratação, agenda, entrega de fotos e administração do site.`,
          contactSentence,
        ],
      },
      {
        title: "Dados coletados",
        body: [
          "Podem ser coletados nome, e-mail, WhatsApp, Instagram, preferências de contato, informações sobre ensaio, evento, local, data desejada, briefing, orçamento, pacote escolhido, observações de edição e histórico de atendimento.",
          "Para contratos, podem ser tratados CPF, RG, endereço, data de nascimento, profissão, estado civil, dados de testemunhas, documentos e PDFs contratuais, registros de aceite, assinatura manual via gov.br/assinador e informações necessárias para validação administrativa.",
          "Para pagamentos, podem ser tratados identificadores de checkout, status de pagamento, método usado, comprovantes ou respostas técnicas da InfinitePay, sempre com limitação ao necessário para conciliação e segurança.",
          "Para galerias, podem ser tratados fotos, nomes de arquivos, seleções, favoritos, observações, links privados, downloads, registros de acesso e controles de liberação. Também podem ser registrados IP, user-agent, data/hora e eventos técnicos quando necessário para segurança, auditoria e prevenção de abuso.",
        ],
      },
      {
        title: "Finalidades",
        body: [
          "Os dados são usados para responder contatos, preparar orçamentos, avaliar disponibilidade, gerar e revisar contratos, administrar assinatura manual via gov.br, confirmar pagamentos, organizar agenda, entregar fotos, liberar galerias privadas, controlar downloads e manter histórico administrativo.",
          "Também podem ser usados para cumprir obrigações legais, registrar consentimentos, prevenir fraude, proteger áreas privadas, auditar ações administrativas e defender direitos em processos administrativos, judiciais ou extrajudiciais.",
          "O uso de imagem para portfólio, redes sociais, divulgação comercial ou materiais públicos depende de autorização contratual ou consentimento específico quando aplicável.",
        ],
      },
      {
        title: "Ensaio de Portfólio",
        body: [
          "Quando a titular participa de um Ensaio de Portfólio, podem ser tratados dados pessoais, informações contratuais, autorização de uso de imagem, registros de assinatura, fotos, seleção de imagens e eventuais compras de fotos extras.",
          "As imagens poderão ser utilizadas conforme autorização contratual específica, respeitados os limites informados no contrato. Fotos inclusas, fotos extras opcionais, galeria de escolha e entrega final seguem as condições apresentadas no contrato e no portal privado.",
        ],
      },
      {
        title: "Bases legais",
        body: [
          "O tratamento pode ocorrer para execução de contrato ou procedimentos preliminares solicitados pela cliente, como orçamento, formulário contratual, agenda, assinatura, pagamento e entrega das fotos.",
          "Também podem ser aplicáveis cumprimento de obrigação legal ou regulatória, exercício regular de direitos, legítimo interesse para segurança, administração e prevenção de fraude, e consentimento quando necessário, especialmente para cookies não essenciais, marketing e uso de imagem.",
        ],
      },
      {
        title: "Compartilhamento com terceiros",
        body: [
          "Dados podem ser compartilhados com provedores necessários ao serviço, como hospedagem/servidor, e-mail, ferramentas administrativas, WhatsApp para comunicação, InfinitePay para pagamentos e gov.br/assinador quando a cliente optar por assinar documentos por esse serviço.",
          "O compartilhamento deve ocorrer apenas na medida necessária para prestar o serviço, cumprir obrigações, manter segurança ou atender solicitação da própria cliente. Links externos e serviços de terceiros seguem também suas próprias políticas.",
        ],
      },
      {
        title: "Fotos, galerias e downloads",
        body: [
          "Fotos privadas ficam em áreas restritas, com links por token ou código, e não devem ser indexadas como conteúdo público. Previews, miniaturas, seleção de fotos e entrega final podem ter permissões diferentes.",
          "A galeria de escolha permite visualização e seleção quando liberada. Downloads finais ficam disponíveis apenas quando a galeria final estiver publicada e o download tiver sido habilitado.",
          "Arquivos originais, documentos privados e materiais administrativos devem permanecer protegidos por rotas privadas e controles de acesso. A cliente é responsável por não repassar links privados a terceiros não autorizados.",
        ],
      },
      {
        title: "Retenção",
        body: [
          "Dados contratuais, documentos, comprovantes, registros de pagamento, agenda e histórico administrativo podem ser mantidos pelo tempo necessário para a relação contratual, cumprimento de obrigações legais, prestação de contas e defesa de direitos.",
          "Dados de atendimento, formulários e galerias podem ser excluídos, anonimizados ou arquivados quando não forem mais necessários, respeitados limites técnicos, contratuais e legais.",
        ],
      },
      {
        title: "Direitos da titular na LGPD",
        body: [
          "A titular pode solicitar confirmação da existência de tratamento, acesso aos dados, correção de dados incompletos ou desatualizados, eliminação ou anonimização quando cabível, informação sobre compartilhamento, oposição a tratamentos, revogação de consentimento e portabilidade quando aplicável.",
          "Alguns pedidos podem exigir verificação de identidade e podem ser limitados quando houver necessidade de manter dados para execução de contrato, cumprimento de obrigação legal, prestação de contas, prevenção de fraude, preservação de evidências ou exercício regular de direitos.",
        ],
      },
      {
        title: "Segurança",
        body: [
          "O sistema utiliza rotas privadas, autenticação administrativa, links privados de contrato e galeria, downloads protegidos, arquivos privados, controle de permissões, logs sanitizados e registros de atividade para reduzir possibilidades de acesso indevido.",
          "Nenhum sistema é totalmente imune a falhas. Incidentes relevantes devem ser avaliados, mitigados e comunicados quando a legislação exigir.",
        ],
      },
      {
        title: "Atualizações",
        body: [
          "Esta política pode ser atualizada para refletir ajustes no sistema, novos fornecedores, mudanças legais ou alterações nos fluxos de contratação, pagamento, assinatura, galeria e entrega.",
        ],
      },
    ]}
  />
);

export const TermsPage = () => (
  <LegalPage
    eyebrow="Termos"
    title="Termos de Uso"
    intro="Estes termos explicam as regras gerais de uso do site público, portfólio, formulários, portais privados de contrato e galerias da Mayra Balboni."
    sections={[
      {
        title: "Uso do site",
        body: [
          "O site apresenta portfólio, categorias, informações institucionais, contato, formulários, páginas legais e acessos privados relacionados a contratos e galerias.",
          "A navegação deve respeitar a finalidade de conhecer, solicitar, contratar e acompanhar serviços fotográficos. É proibido tentar acessar áreas administrativas, tokens, contratos, galerias, fotos ou dados de terceiros sem autorização.",
        ],
      },
      {
        title: "Formulários e orçamentos",
        body: [
          "Os formulários de contato, orçamento e contratação devem ser preenchidos com informações verdadeiras e atualizadas. O envio de formulário não garante aprovação de orçamento, assinatura de contrato, confirmação de agenda ou reserva definitiva de data.",
          "Pacotes, valores, condições de pagamento, quantidade de fotos e prazos podem depender de confirmação administrativa, disponibilidade, escopo do ensaio e contrato aprovado.",
        ],
      },
      {
        title: "Contrato e assinatura gov.br",
        body: [
          "A contratação depende de revisão e liberação administrativa. O portal de contrato pode permitir leitura, download de PDF, envio de dados contratuais e acompanhamento de status.",
          "O fluxo principal de assinatura é manual via gov.br/assinador ou serviço equivalente indicado. O contrato só deve ser considerado assinado quando a documentação final for validada administrativamente.",
          "Documentos em rascunho, revisão ou pendentes não substituem contrato final aprovado. Contratos assinados ou bloqueados podem ter edição restrita.",
        ],
      },
      {
        title: "Pagamentos e agenda",
        body: [
          "Pagamentos podem ser iniciados por checkout InfinitePay ou outro meio informado. Redirecionamentos, recibos de tela ou início de checkout não significam confirmação automática até validação segura pelo sistema, provedor ou administração.",
          "A data pode ficar como pré-reserva ou tentativa enquanto contrato, pagamento e validação administrativa estiverem pendentes. A confirmação definitiva depende das regras acordadas no contrato e do status operacional do pedido.",
        ],
      },
      {
        title: "Ensaio de Portfólio",
        body: [
          "O Ensaio de Portfólio possui regras próprias e depende de contrato específico de autorização de uso de imagem. Nesse fluxo, não há cachê ou remuneração financeira para a participante, salvo condição expressamente escrita em contrato.",
          "A participante recebe fotos inclusas conforme o contrato e a galeria. Fotos extras são opcionais e podem ser adquiridas depois da seleção, pelo valor informado na própria galeria. O uso de imagem, a galeria de escolha e a entrega final seguem os limites e prazos do contrato específico.",
        ],
      },
      {
        title: "Galerias e downloads",
        body: [
          "Links de galerias privadas são destinados à cliente autorizada. A galeria de escolha pode permitir visualizar previews, favoritar e selecionar fotos, mas não significa liberação de arquivos finais em alta resolução.",
          "Fotos extras, seleção acima do pacote, publicação da galeria final e downloads podem depender de liberação administrativa, pagamento, contrato e status da entrega.",
          "Downloads individuais ou ZIPs finais devem usar os arquivos finais quando publicados. A cliente deve guardar links e arquivos com cuidado e não tentar acessar galerias de terceiros.",
        ],
      },
      {
        title: "Propriedade intelectual",
        body: [
          "Fotografias, textos, layout, identidade visual, seleção curatorial, documentos e materiais do site pertencem à Mayra Balboni ou aos respectivos titulares.",
          "Não é permitido copiar, baixar, capturar, redistribuir, remover créditos, vender, treinar sistemas, explorar comercialmente ou publicar conteúdo sem autorização ou fora dos limites contratados.",
        ],
      },
      {
        title: "Responsabilidades da cliente",
        body: [
          "A cliente deve fornecer dados corretos, revisar informações antes de enviar formulários, manter meios de contato atualizados, conferir contrato e valores antes de assinar ou pagar, e proteger links privados de contrato e galeria.",
          "O envio de arquivos, PDFs assinados ou comprovantes deve ocorrer apenas pelos canais indicados. Tentativas de burlar limites, acessar áreas alheias, automatizar requisições abusivas ou interferir no funcionamento do sistema podem gerar bloqueio de acesso.",
        ],
      },
      {
        title: "Disponibilidade e links externos",
        body: [
          "O site e os portais podem passar por manutenção, ajustes, instabilidades, indisponibilidade temporária ou bloqueios preventivos de segurança. Links privados podem ser revogados, substituídos ou limitados quando necessário.",
          "Serviços externos, como WhatsApp, InfinitePay e gov.br/assinador, podem ter regras, disponibilidade e políticas próprias. A Mayra Balboni não controla integralmente esses ambientes.",
        ],
      },
      {
        title: "Contrato prevalece",
        body: [
          "Estes termos tratam do uso geral do sistema. Condições comerciais, escopo, prazo, entrega, autorização de uso de imagem, cancelamento, remarcação, foro e demais obrigações específicas devem seguir o contrato aprovado entre as partes.",
          contactSentence,
        ],
      },
    ]}
  />
);

export const CookiesPage = () => (
  <LegalPage
    eyebrow="Cookies"
    title="Política de Cookies"
    intro="Esta página explica o uso de cookies, localStorage e tecnologias similares no site e nos portais da Mayra Balboni, além das opções de controle disponíveis."
    sections={[
      {
        title: "O que são cookies",
        body: [
          "Cookies são pequenos arquivos ou identificadores usados pelo navegador. Tecnologias similares, como localStorage e sessionStorage, podem guardar preferências, consentimentos e dados técnicos necessários à navegação.",
        ],
      },
      {
        title: "Cookies necessários",
        body: [
          "Cookies necessários mantêm o site funcionando, preservam escolhas essenciais, registram preferências de privacidade, apoiam segurança, autenticação administrativa e acesso a links privados.",
          "Rotas privadas de contrato, galeria, documentos, downloads e áreas administrativas não devem ser cacheadas como conteúdo público. Tokens e permissões devem ser tratados como informações sensíveis.",
        ],
      },
      {
        title: "Preferências, analytics e marketing",
        body: [
          "Preferências podem guardar escolhas visuais e configurações não essenciais da experiência, como consentimento de cookies ou preferências de interface.",
          "Analytics e marketing ficam desativados por padrão e só devem ser usados após autorização. Se ferramentas de medição, campanhas ou pixels forem ativadas no futuro, deverão respeitar a escolha registrada na página de preferências.",
          "O site pode carregar recursos técnicos de terceiros, como fontes externas, além de integrar serviços operacionais como WhatsApp, InfinitePay e gov.br/assinador nos respectivos fluxos.",
        ],
      },
      {
        title: "Como controlar",
        body: [
          "A página de preferências permite aceitar todos, rejeitar não essenciais ou personalizar categorias. A escolha é salva localmente neste navegador e pode ser alterada a qualquer momento.",
          "Também é possível apagar cookies e dados locais nas configurações do navegador. Isso pode remover preferências salvas e exigir novo login em áreas administrativas.",
        ],
      },
      {
        title: "Canais de contato",
        body: [
          contactSentence,
        ],
      },
    ]}
  />
);

export const CookiePreferencesPage = () => {
  const [preferences, setPreferences] = useState<CookieConsentPreferences>(defaultCookiePreferences);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const stored = readCookieConsent();
    if (stored) {
      setPreferences(stored.preferences);
      setSavedAt(stored.savedAt);
    }
  }, []);

  const update = (key: keyof CookieConsentPreferences, value: boolean) => {
    setSaved(false);
    setPreferences((current) => ({ ...current, [key]: key === "necessary" ? true : value }));
  };

  const persist = (nextPreferences = preferences) => {
    saveCookieConsent(nextPreferences);
    setPreferences({ ...nextPreferences, necessary: true });
    setSavedAt(new Date().toISOString());
    setSaved(true);
  };

  const acceptAll = () => persist({ necessary: true, analytics: true, marketing: true, preferences: true });
  const rejectOptional = () => persist({ necessary: true, analytics: false, marketing: false, preferences: false });

  return (
    <main className="min-h-dvh bg-[#f5f0ea] px-4 py-6 text-[#15110f] sm:px-5 md:px-8 md:py-8">
      <div className="mx-auto max-w-4xl">
        <Link to="/" className="text-[10px] font-black uppercase tracking-[0.24em] text-black/35 transition hover:text-black">
          Mayra Balboni
        </Link>

        <header className="mt-12 border-b border-black/10 pb-10">
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#9d4f61]">Preferências</p>
          <h1 className="mt-4 text-3xl font-black uppercase italic tracking-tight sm:text-4xl md:text-6xl">Preferências de Cookies</h1>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-black/55">
            Escolha quais categorias não essenciais podem ser usadas. Você pode aceitar, rejeitar ou personalizar. A preferência fica salva apenas neste navegador, sem dados sensíveis, e pode ser alterada depois.
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-black/48">
            Cookies necessários ficam sempre ativos. Analytics e marketing permanecem desativados até autorização. Preferências opcionais podem ser alteradas a qualquer momento.
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-black/48">{contactSentence}</p>
          <p className="mt-5 rounded-2xl border border-[#9d4f61]/20 bg-[#9d4f61]/10 p-4 text-sm font-semibold leading-7 text-black/62">
            {revisionNotice}
          </p>
        </header>

        <section className="py-10">
          <div className="grid gap-4">
            {cookieCategories.map((category) => (
              <div key={category.key} className="flex flex-col gap-4 border-b border-black/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-black uppercase italic tracking-tight">{category.title}</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-7 text-black/55">{category.description}</p>
                  {category.required ? <p className="mt-1 text-[10px] font-black uppercase tracking-[0.18em] text-black/35">Sempre ativo</p> : null}
                </div>
                <Switch
                  checked={preferences[category.key]}
                  disabled={category.required}
                  onCheckedChange={(checked) => update(category.key, checked)}
                  className="data-[state=checked]:bg-[#15110f] data-[state=unchecked]:bg-black/20"
                  aria-label={`Alternar ${category.title}`}
                />
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => persist()} className="h-11 rounded-full bg-[#15110f] px-6 text-[10px] font-black uppercase tracking-[0.16em] text-white hover:bg-[#9d4f61]">
              Salvar preferências
            </Button>
            <Button onClick={acceptAll} variant="outline" className="h-11 rounded-full border-black/10 bg-transparent px-6 text-[10px] font-black uppercase tracking-[0.16em] text-[#15110f] hover:bg-black/5">
              Aceitar todos
            </Button>
            <Button onClick={rejectOptional} variant="outline" className="h-11 rounded-full border-black/10 bg-transparent px-6 text-[10px] font-black uppercase tracking-[0.16em] text-[#15110f] hover:bg-black/5">
              Rejeitar não essenciais
            </Button>
          </div>

          {saved ? <p className="mt-4 text-sm font-bold text-[#9d4f61]">Preferências salvas.</p> : null}
          {savedAt ? <p className="mt-3 text-xs font-semibold text-black/38">Última escolha salva: {new Date(savedAt).toLocaleString("pt-BR")}</p> : null}
        </section>

        <footer className="border-t border-black/10 py-8">
          <LegalLinks
            className="flex flex-wrap gap-4"
            linkClassName="text-[10px] font-black uppercase tracking-[0.18em] text-black/40 transition hover:text-black"
          />
        </footer>
      </div>
    </main>
  );
};
