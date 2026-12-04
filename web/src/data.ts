export const SLIDES8 = [
    { texto: '', visual: 'Fundo cinza #706F6F, chamada grande em branco com destaque verde-limão.' },
    { texto: 'Toda peça nasce de uma pauta com fonte.', visual: 'Ícone de documento com link, fundo claro.' },
    { texto: 'Você vê a prévia no formato real do canal.', visual: 'Moldura do canal com a arte dentro.' },
    { texto: 'Cada canal recebe sua versão de arte e legenda.', visual: 'Três molduras lado a lado.' },
    { texto: 'Cada ajuste vira nova versão. Nada sai sem aprovação.', visual: 'Duas versões empilhadas, a nova em verde-limão.' },
    { texto: 'Você aprova um registro fechado, não um rascunho solto.', visual: 'Selo de aprovado sobre a prévia.' },
    { texto: 'A entrega usa só o que foi aprovado.', visual: 'Seta saindo do selo de aprovado.' },
    { texto: 'Quer ver o fluxo funcionando? Fale com a Caiman Tech.', visual: 'Fundo verde-limão, botão de chamada para ação.' },
];
const SLIDES8_V1 = SLIDES8.map((s, i) => i === 4 ? { ...s, texto: 'Cada ajuste vira uma nova versão que volta para quem aprova antes de qualquer envio.' } : s);

export const CATALOGO0 = [
    { id: 'c1', canal: 'Instagram', formato: 'Carrossel', ratio: '3:4', nota: 'Proporção do carrossel a confirmar. Legenda até 2.200 caracteres (documentação Meta, conferida em 26/11/2026). Hashtags: as fontes divergem, conferir antes de produzir.', ativo: true, kind: 'carrossel', n: 8, limLeg: 2200, limCham: null },
    { id: 'c2', canal: 'Instagram', formato: 'Imagem única', ratio: '3:4 (1080x1440)', nota: 'Regra de design já definida por você. Legenda até 2.200 caracteres (documentação Meta, conferida em 26/11/2026).', ativo: true, kind: 'imagem', n: 1, limLeg: 2200, limCham: null },
    { id: 'c3', canal: 'Instagram', formato: 'Stories', ratio: '9:16', nota: 'Proporção a confirmar. Sem limite de legenda verificado.', ativo: true, kind: 'video', n: 4, limLeg: null, limCham: null },
    { id: 'c4', canal: 'LinkedIn', formato: 'Capa de artigo', ratio: 'a definir', nota: 'Página da empresa ainda sem você como administrador. Texto do post até 3.000 caracteres (ajuda do LinkedIn, conferida em 26/11/2026).', ativo: true, kind: 'capa', n: 1, limLeg: 3000, limCham: null },
    { id: 'c5', canal: 'YouTube', formato: 'Post estático da Comunidade', ratio: '1:1', nota: 'Arquivo até 16 MB, 1:1 sugerido (ajuda do YouTube). Limite oficial de texto não encontrado: campo livre, preencha se quiser um teto.', ativo: true, kind: 'imagem', n: 1, limLeg: null, limCham: null },
    { id: 'c6', canal: 'YouTube', formato: 'Vídeo curto vertical', ratio: '9:16', nota: 'Proporção e duração a confirmar. Título até 100 e descrição até 5.000 caracteres (ajuda do YouTube, conferida em 26/11/2026).', ativo: true, kind: 'video', n: 4, limLeg: 5000, limCham: 100 },
    { id: 'c7', canal: 'Site e blog', formato: 'Artigo', ratio: 'a definir', nota: 'caimantech.com.br em construção. Sem limite de texto definido.', ativo: true, kind: 'capa', n: 1, limLeg: null, limCham: null },
];

export const PUBLICO0 = {
    geral: 'Donos de pequenas, médias e grandes empresas, sem micro. A Caiman Tech aparece como hub, não como software house.',
    tom: 'Direto, claro, sem jargão. Ponto de partida editável.',
    canais: { Instagram: 'Gestor que decide rápido: frases curtas.', LinkedIn: 'Dono ou diretor: tom mais analítico, frases completas.', YouTube: 'Quem acompanha o canal: tom próximo, uma ideia só.', 'Site e blog': '' } as Record<string, string>,
};

const base = (o: any) => ({ autor: 'IA (exemplo)', mudou: [] as string[], ...o });

export const ENTREGAS0: any[] = [
    {
        id: 'e1', pauta: 'p1', canal: 'Instagram', formato: 'Carrossel', ratio: '3:4', kind: 'carrossel', s1: true,
        porque: 'Passos curtos, um por slide, para quem rola rápido.',
        versoes: [
            base({ n: 1, status: 'substituida', chamada: 'Como aprovar uma peça sem retrabalho', legenda: 'Aprovar depois de produzir custa caro. Aprovar antes custa uma pergunta. Como você aprova hoje?', alt: 'Carrossel de 8 slides sobre aprovar antes de produzir.', slides: SLIDES8_V1 }),
            base({ n: 2, status: 'aguardando', chamada: 'Aprove antes de produzir', legenda: 'Aprovar depois de produzir custa caro. Aprovar antes custa uma pergunta. Como você aprova hoje?', alt: 'Carrossel de 8 slides sobre aprovar antes de produzir.', slides: SLIDES8, mudou: ['chamada', 'texto do slide 5'] }),
        ],
    },
    {
        id: 'e5', pauta: 'p1', canal: 'Instagram', formato: 'Imagem única', ratio: '3:4', kind: 'imagem', s1: true, teste: true,
        porque: 'Uma ideia só, legível no feed.',
        versoes: [
            base({ n: 1, status: 'aprovada', chamada: 'Nada sai sem você aprovar', legenda: 'Cada peça passa por você antes de sair. Sem surpresa.', alt: 'Arte cinza com a frase Nada sai sem você aprovar.', slides: [{ texto: '', visual: 'Fundo cinza, frase em branco, faixa verde-limão.' }],
                aprovacao: { em: '26/11/2026, 14h20 (exemplo)', resumo: 'Instagram, imagem única, chamada, legenda e texto alternativo.' } }),
            base({ n: 2, status: 'aguardando', chamada: 'Nada sai sem você aprovar', legenda: 'Cada peça passa por você antes de sair. Sem surpresa, sem retrabalho.', alt: 'Arte cinza com a frase Nada sai sem você aprovar.', slides: [{ texto: '', visual: 'Fundo cinza, frase em branco, faixa verde-limão.' }], mudou: ['legenda'] }),
        ],
    },
    {
        id: 'e2', pauta: 'p1', canal: 'LinkedIn', formato: 'Capa de artigo', ratio: 'a definir', kind: 'capa', s1: false,
        porque: 'Dono ou diretor lê com mais contexto; tom analítico.',
        versoes: [
            base({ n: 1, status: 'aguardando', chamada: 'Por que a aprovação vem antes da produção', legenda: 'Refazer peça custa mais do que decidir antes.\n\nQuando a aprovação vem depois, o erro já foi pago.\n\nNo artigo, o fluxo que usamos para inverter essa ordem. Como a sua equipe decide hoje?', alt: 'Capa do artigo com o título sobre aprovação antes da produção.', slides: [{ texto: 'Um fluxo em que ninguém produz antes de você decidir.', visual: 'Capa cinza, título branco, faixa verde-limão.' }] }),
        ],
    },
    {
        id: 'e3', pauta: 'p1', canal: 'YouTube', formato: 'Vídeo curto vertical', ratio: '9:16', kind: 'video', s1: true,
        porque: 'Uma ideia por cena para quem rola rápido.',
        versoes: [
            base({ n: 1, status: 'aguardando', chamada: 'Peça refeita é dinheiro perdido', legenda: 'Aprove antes de produzir. Quatro cenas, 15 segundos.', alt: 'Vídeo vertical de 4 cenas com texto na tela.', slides: [
                { texto: '', visual: 'Gancho: texto grande sobre fundo cinza.' },
                { texto: 'Passo 1: a pauta chega com fonte.', visual: 'cartão de pauta.' },
                { texto: 'Passo 2: você aprova a prévia.', visual: 'prévia com selo de aprovado.' },
                { texto: 'Só então a peça é produzida.', visual: 'Chamada: fundo verde-limão.' }] }),
        ],
    },
    {
        id: 'e4', pauta: 'p1', canal: 'YouTube', formato: 'Post estático da Comunidade', ratio: '1:1', kind: 'imagem', s1: true, teste: true,
        porque: 'Quem acompanha o canal lê rápido; uma ideia só.',
        versoes: [
            base({ n: 1, status: 'aguardando', chamada: 'Aprove antes de produzir', legenda: 'Uma regra simples: ninguém produz antes de você aprovar. Qual etapa você mais gostaria de ver antes?', alt: 'Arte quadrada com a frase Aprove antes de produzir.', slides: [{ texto: '', visual: 'Quadrado cinza, frase em branco, detalhe verde-limão.' }] }),
        ],
    },
];

export const PAUTAS0 = [
    { id: 'p1', titulo: 'Como aprovar uma peça sem retrabalho', fonte: 'Ideia própria, sem fonte externa', link: '', porque: 'Mostra o valor do fluxo com aprovação antes da produção.', angulo: 'Hipótese: nenhuma peça sai sem aprovação humana. Confirme ou troque.' },
    { id: 'p2', titulo: 'O custo escondido de refazer uma arte', fonte: 'Ideia própria, sem fonte externa', link: '', porque: 'Conecta com a dor de retrabalho.', angulo: 'Hipótese: falar de tempo perdido, sem citar números.' },
    { id: 'p3', titulo: 'Um calendário editorial que cabe numa tela', fonte: 'Ideia própria, sem fonte externa', link: '', porque: 'Ajuda quem decide rápido a ver o que vem.', angulo: 'Hipótese: mostrar o painel de controle como exemplo.' },
];
