// Toda atualização publicada ganha uma entrada aqui, no topo.
export type ChangelogEntry = {
  id: string
  date: string
  title: string
  items: string[]
}

export const changelog: ChangelogEntry[] = [
  {
    id: '2026-12-16-erro-cliente',
    date: '2026-12-16',
    title: 'Cliente não vê mais tela de erro técnico',
    items: [
      'No agendamento, no clube e na conta do cliente, a tela “Algo falhou” não aparece mais. Se algo falhar, o aviso vai direto para o suporte.',
      'Essa tela continua aparecendo só para você e a equipe.',
    ],
  },
  {
    id: '2026-12-16-semana-e-descritivo',
    date: '2026-12-16',
    title: 'Financeiro por semana e descritivo de cada barbeiro',
    items: [
      'No Financeiro, escolha “Semana” ou “Mês” e use as setas para voltar ou avançar. A semana vai de segunda a domingo.',
      'Em Equipe, toque no barbeiro para ver tudo o que ele fez: serviço, cliente, valor, porcentagem e quanto ganhou de comissão, por semana ou por mês.',
      'Para pagar uma semana que já fechou, volte até ela e toque em “Pagar”: entra o que está pendente até o domingo daquela semana.',
      'Ao cadastrar um barbeiro, o app já abre “Cadastro e acesso”, onde você cria a senha e envia o link de entrada pelo WhatsApp.',
    ],
  },
  {
    id: '2026-12-14-comissao-por-servico',
    date: '2026-12-14',
    title: 'Comissão própria em cada serviço',
    items: [
      'Ao editar um serviço, em “Comissão do barbeiro”, escolha “Própria (%)” e digite a porcentagem que o barbeiro ganha naquele serviço.',
      'Ela vale para qualquer barbeiro que fizer o serviço. Em “Padrão do barbeiro”, continua valendo a porcentagem do cadastro de cada um, como antes.',
      'Só vale para os atendimentos fechados daqui para frente: comissões já lançadas não mudam.',
    ],
  },
  {
    id: '2026-12-09-agenda-livre',
    date: '2026-12-09',
    title: 'Agenda livre e conta do cliente com senha',
    items: [
      'Você e a equipe podem marcar qualquer dia e qualquer hora, mesmo fechado, na folga ou fora do horário. Use “Outro horário”. O app só não deixa dois clientes ao mesmo tempo com o mesmo profissional.',
      'O cliente agora entra no app com e-mail e senha, sem precisar confirmar o e-mail. Esqueceu a senha? Abra a ficha dele e toque em “Cliente esqueceu a senha do app”.',
      'O preço especial do 1º mês saiu dos planos: a primeira mensalidade já vem no valor normal.',
      'O aviso de erro das notificações ao abrir o app não aparece mais.',
      'Pix Automático revisado: se o cliente pagar um Pix de uma tentativa antiga, a assinatura é ativada do mesmo jeito.',
    ],
  },
  {
    id: '2026-12-08-painel-falhas',
    date: '2026-12-08',
    title: 'Aviso de falha com detalhes',
    items: [
      'Se algo falhar, aparece uma tela com o motivo e um código — tire print e mande para o suporte.',
      'Em qualquer tela, o link “Não funcionou?” manda um relato automático.',
    ],
  },
  {
    id: '2026-12-08-escolha-cliente-v2',
    date: '2026-12-08',
    title: 'Escolha do cliente refeita',
    items: [
      'Escolher o cliente agora marca na hora em dourado com um check.',
      'Se algo der errado, o app avisa a equipe técnica automaticamente para corrigir.',
    ],
  },
  {
    id: '2026-12-08-cliente',
    date: '2026-12-08',
    title: 'Escolha do cliente no agendamento e no encaixe',
    items: [
      'Agora você encontra clientes pelo nome, com ou sem acento, ou pelo celular em qualquer formato.',
      'Os clientes cadastrados mais recentemente aparecem como sugestão.',
      'Você consegue cadastrar um cliente mesmo sem celular.',
      'Se faltar escolher o cliente, o botão avisa: “Escolha o cliente”.',
    ],
  },
  {
    id: '2026-12-07-horarios-passados',
    date: '2026-12-07',
    title: 'Encaixes e horários que já passaram',
    items: [
      'Os horários que já passaram aparecem com “já passou” e podem ser lançados com o botão “Registrar às...”.',
      'Você também consegue lançar atendimentos de dias anteriores.',
      'No encaixe, os horários livres de hoje que já passaram continuam disponíveis para registro.',
      'Clientes lançados em horários passados não recebem mensagem.',
    ],
  },
  {
    id: '2026-12-03-app-cliente-comissao',
    date: '2026-12-03',
    title: 'App do cliente e comissão por produto',
    items: [
      'Agora o cliente tem uma área própria no app.',
      'Você consegue acompanhar a comissão dos produtos vendidos.',
    ],
  },
  {
    id: '2026-12-02-clube',
    date: '2026-12-02',
    title: 'Novidades nos planos do clube',
    items: [
      'Agora você pode oferecer um valor especial no primeiro mês do plano.',
      'Os planos podem incluir um brinde de aniversário.',
      'Você também pode usar indicação para trazer novos clientes ao clube.',
    ],
  },
  {
    id: '2026-11-25-produtos-clientes',
    date: '2026-11-25',
    title: 'Produtos e cadastro de clientes',
    items: [
      'Agora você pode ler códigos de barras, guardar vários códigos por produto e buscar o nome automaticamente.',
      'O cadastro avisa quando parece haver um erro de digitação no e-mail.',
      'Você pode registrar a data de nascimento completa e ver a idade no relatório.',
      'No celular, a versão nova do app chega sozinha.',
    ],
  },
  {
    id: '2026-11-24-pix-balcao',
    date: '2026-11-24',
    title: 'Pix do balcão',
    items: [
      'Agora o Pix pago no balcão cai na conta da barbearia.',
      'O pagamento aparece sozinho no caixa.',
    ],
  },
]
