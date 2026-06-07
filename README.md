# Portfólio & Admin — Mayra Balboni

Sistema web para portfólio fotográfico, atendimento de clientes e gestão operacional de ensaios, com painel administrativo integrado, portal do cliente, contratos digitais, galerias privadas e recursos voltados à organização do fluxo comercial e criativo.

## Stack

- Frontend: React 18 + TypeScript + Vite
- Estilização: Tailwind CSS + Radix UI + shadcn/ui + Framer Motion
- Backend: Node.js + Express + Prisma
- Banco de dados: PostgreSQL
- Formulários: React Hook Form + Zod
- Roteamento: React Router DOM v6
- Infraestrutura: VPS, Nginx e PM2
- Integrações: Google Calendar, e-mail, WhatsApp e InfinitePay

## Sobre o projeto

O projeto reúne um site público de fotografia com uma área administrativa criada para centralizar a operação do negócio: recebimento de leads, organização de clientes, contratos, agenda, galerias, documentos e acompanhamento dos fluxos de atendimento.

Meu foco principal neste projeto foi a criação, estruturação e evolução do painel administrativo, além da definição dos fluxos operacionais, melhorias de layout, organização visual e validação da experiência real de uso.

O site público já existia como base visual/estrutura inicial, mas passou por ajustes de layout, navegação, SEO, textos e organização de componentes. A maior parte da minha atuação foi concentrada no admin e nos fluxos internos do sistema.

## Funcionalidades

### Painel Administrativo

O painel administrativo foi idealizado, estruturado e evoluído por mim para atender à rotina real de um estúdio fotográfico.

Principais áreas:

- Dashboard & Visão Geral — resumo de atividades, status e visão operacional
- Leads & Orçamentos — recebimento de consultas, acompanhamento comercial e propostas
- Clientes — cadastro, histórico e organização de informações
- Contratos — geração, envio, assinatura externa, upload de documentos assinados e acompanhamento de status
- Agenda — gestão de datas, pré-reservas, bloqueios e integração com Google Calendar
- Galerias de Clientes — galerias privadas por link, seleção de fotos e liberação de download final
- Documentos — organização de PDFs, contratos, respostas de formulários e comprovantes
- Financeiro — apoio ao controle de pagamentos e status comerciais
- Configurações — ajustes comerciais, conteúdo, automações e dados institucionais

## Minha participação

Minha atuação neste projeto foi focada principalmente em produto, admin, fluxo operacional, layout e validação do sistema em uso real.

Principais contribuições:

- Criação e estruturação do painel administrativo
- Definição das áreas internas de leads, clientes, contratos, agenda, documentos e galerias
- Organização dos fluxos de atendimento, orçamento, contrato, assinatura e entrega
- Planejamento da lógica operacional do admin para uso real com clientes
- Ajustes no layout, espaçamento, responsividade, hierarquia visual e usabilidade
- Refinamento da estética do painel para uma identidade escura, editorial e premium
- Testes de uso com fluxos reais e identificação de bugs
- Definição das regras de galeria privada, seleção de fotos e download final
- Definição dos fluxos de contrato, documentos assinados e acompanhamento de status
- Apoio na criação de textos, mensagens, estados do sistema e experiência do usuário
- Uso de ferramentas de IA/Codex como apoio técnico para implementação, revisão e depuração

Este projeto representa minha atuação na interseção entre produto, design operacional, automação, fotografia e tecnologia aplicada a um negócio real.

## Site público

O site público funciona como vitrine institucional e portfólio fotográfico.

Atuei em ajustes de layout, organização visual, navegação, SEO técnico e refinamento da experiência pública, mantendo foco em apresentar a fotógrafa, os serviços, o portfólio e os canais de contato.

Páginas públicas principais:

- Home
- Portfólio
- Ensaios
- Serviços
- Contato
- Páginas legais

## LGPD e privacidade

Estruturei páginas e fluxos voltados à privacidade e ao tratamento de dados pessoais, incluindo:

- Política de Privacidade
- Termos de Uso
- Política de Cookies
- Avisos de consentimento em formulários
- Separação entre áreas públicas e áreas privadas
- Bloqueio de indexação para admin, contratos, galerias privadas e documentos

O sistema foi pensado para evitar exposição pública de contratos, documentos, galerias privadas e dados sensíveis de clientes.

## Portal do Cliente

O sistema inclui áreas privadas acessadas por link exclusivo, permitindo que clientes visualizem contratos, escolham datas, acompanhem etapas e acessem galerias ou documentos relacionados ao atendimento.

## Estrutura do projeto

txt src/   pages/     admin/       # Painel administrativo     galleries/   # Galerias e fluxos de cliente     contracts/   # Fluxos de contrato e assinatura   components/    # Componentes reutilizáveis  server/   src/           # API REST, serviços e regras de negócio   prisma/        # Schema e migrações do banco 

## Instalação

bash # Instalar dependências do frontend npm install  # Instalar dependências do backend cd server && npm install  # Rodar em desenvolvimento npm run dev 

Consulte INSTALL.md para configuração completa do banco de dados e variáveis de ambiente.

## Segurança

Este repositório não deve conter arquivos sensíveis, como:

- .env
- credenciais
- tokens
- documentos privados
- PDFs reais de clientes
- uploads privados
- fotos privadas
- dados pessoais de clientes

Esses arquivos devem permanecer apenas no ambiente de produção ou em armazenamento privado.

## Status

Projeto em desenvolvimento e uso real, com melhorias contínuas em layout, fluxos administrativos, contratos, agenda, galerias e automações.