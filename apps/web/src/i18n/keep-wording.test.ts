import { describe, expect, it } from 'vitest';
import { resources } from './index.js';

/**
 * Wording read off keep.google.com with the account set to each language
 * (December 2026). Keep renamed its English note colours and keeps some
 * accessible names apart from the visible ones; these are the strings that
 * had drifted, pinned so they do not drift again.
 */
/** `null` where only the Portuguese was read off Keep. */
const KEEP: Record<string, [en: string | null, pt: string]> = {
  'notes:color_coral': ['Coral', 'Vermelho'],
  'notes:color_peach': ['Peach', 'Laranja'],
  'notes:color_sand': ['Sand', 'Amarelo'],
  'notes:color_mint': ['Mint', 'Verde'],
  'notes:color_sage': ['Sage', 'Verde-azulado'],
  'notes:color_fog': ['Fog', 'Azul'],
  'notes:color_storm': ['Storm', 'Azul-escuro'],
  'notes:color_dusk': ['Dusk', 'Roxo'],
  'notes:color_blossom': ['Blossom', 'Rosa'],
  'notes:color_clay': ['Clay', 'Marrom'],
  'notes:color_chalk': ['Chalk', 'Cinza'],
  'notes:paletteLabel': [
    'Background options. Select to change note color or add background.',
    'Opções de plano de fundo. Selecione para mudar a cor da nota ou adicionar um plano de fundo.',
  ],
  'notes:colorGroup': [
    '1 of 2: Color: 12 options. Select to add note color.',
    '1 de 2: cor: 12 opções. Selecione para adicionar uma cor à nota.',
  ],
  'notes:backgroundGroup': [
    '2 of 2: Background: 10 options. Select to add note background.',
    '2 de 2: plano de fundo: 10 opções. Selecione para adicionar um plano de fundo à nota.',
  ],
  'notes:archivedSection': ['Archive', 'Arquivadas'],
  'editor:formatNormal': ['Normal', 'Normal'],
  // English read off Keep on a brand-new English account (2026-12-19).
  'notes:promoDarkTitle': ['Dark theme is here', 'O tema escuro está disponível'],
  'notes:promoDarkBody': [
    'Enjoy a more comfortable reading experience. Toggle it on or off in Settings.',
    'Tenha uma experiência de leitura muito melhor. Ative ou desative o recurso nas configurações.',
  ],
  'notes:promoGotIt': ['Got it', 'Entendi'],
  'notes:promoTurnOn': ['Turn it on', 'Ativar'],
  'editor:tipIndent': [
    'To indent, drag the items on your list or use the shortcut CTRL + ].',
    'Para recuar, arraste os itens da sua lista ou use o atalho CTRL + ].',
  ],
  'editor:tipGotIt': ['Got it', 'Entendi'],
  'editor:versionHistory': ['Version history', 'Histórico de versões'],
  'editor:versionHistoryHint': [
    'Download a previous version of your note in text format.',
    'Baixe uma versão anterior da sua anotação em formato de texto.',
  ],
  'editor:currentVersion': ['Current Version', 'Versão atual'],
  'editor:downloadVersionText': ['Download', 'Download'],
  'editor:dismiss': ['Dismiss', 'Dispensar'],
  'notes:selectNote': ['Select note', 'Selecionar nota'],
  'notes:selectPinnedNote': ['Select pinned note', 'Selecionar nota fixada'],
  'settings:notesAndLists': ['Notes and Lists', 'Notas e listas'],
  'settings:moveChecked': [
    'Move checked items to bottom',
    'Mover os itens marcados para o fim da lista',
  ],
  'shell:goBack': ['Go back', 'Voltar'],
  'shell:editLabels': ['Edit labels', 'Editar marcadores'],
  'shell:editLabelsTip': ['Edit Labels', 'Editar marcadores'],
  'shell:navArchive': ['Archive', 'Arquivo'],
  'shell:navArchiveTip': ['Archive', 'Arquivadas'],
  'shell:searchLabel': ['Search', 'Pesquisa'],
  'shell:searchPlaceholder': ['Search', 'Pesquisar'],
  'sharing:emailPlaceholder': [
    'Person or email to share with',
    'Pessoa ou e-mail para compartilhamento',
  ],
  // Read off Keep's search screen (pt-BR account, 2026-12-19). The English
  // names are Keep's ids in plain words and have not been read off an English
  // account (MATRIX, SRCH-06).
  'search:thingsSection': [null, 'Coisas'],
  'search:thing_BOOKS': [null, 'Livros'],
  'search:thing_FOOD': [null, 'Comida'],
  'search:thing_MOVIES': [null, 'Filmes'],
  'search:thing_MUSIC': [null, 'Música'],
  'search:thing_PLACES': [null, 'Lugares'],
  'search:thing_TRAVEL': [null, 'Viagem'],
  'search:thing_TV': [null, 'TV'],
  'search:more': [null, 'Mais'],
  'search:less': [null, 'Menos'],
  'trash:emptyTrashAction': ['Empty Trash', 'Esvaziar lixeira'],
  'trash:bannerWeek': [null, 'As notas na lixeira são excluídas após sete dias.'],
  'notes:emptyStateArchive': [null, 'Suas notas arquivadas são exibidas aqui'],
  'labels:emptyLabelView': [null, 'Não há notas com este marcador ainda'],
  'reminders:emptyState': [null, 'As notas com lembretes próximos são exibidas aqui'],
  // Two accounts sharing one note (SHARE-02, 2026-12-19): the band and the question.
  'sharing:sharedFrom': ['Shared from', 'Compartilhada por'],
  'sharing:pendingTitle': [
    'This note has been shared with you',
    'Esta nota foi compartilhada com você',
  ],
  'sharing:pendingBody': [
    'The owner of this note is {{email}}. You should only open notes from someone you trust. How would you like to proceed?',
    'A nota pertence a {{email}}. Só abra notas de pessoas confiáveis. O que você quer fazer?',
  ],
  'sharing:pendingDelete': ['Delete note', 'Excluir nota'],
  'sharing:pendingOpen': ['Open note', 'Abrir nota'],
  'sharing:pendingCancel': ['Cancel', 'Cancelar'],
  // The reminder chip (REM-02): English on account 2, Portuguese on account 1.
  'reminders:taskSetFor': ['Task set for {{when}}', 'Tarefa definida para {{when}}'],
  'reminders:deleteTask': ['Delete task', 'Excluir tarefa'],
};

function lookup(lang: 'en' | 'pt-BR', id: string): unknown {
  const [ns, key] = id.split(':') as [string, string];
  const table = (resources[lang] as unknown as Record<string, Record<string, unknown>>)[ns];
  return table?.[key];
}

describe('Keep wording', () => {
  for (const [id, [en, pt]] of Object.entries(KEEP)) {
    it(`${id} reads as Keep's`, () => {
      if (en !== null) expect(lookup('en', id)).toBe(en);
      expect(lookup('pt-BR', id)).toBe(pt);
    });
  }
});
