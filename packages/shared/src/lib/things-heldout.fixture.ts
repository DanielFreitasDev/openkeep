import type { ThingCategory } from './things.js';

/**
 * Notes written for this test after the lexicons, by the same hand, to check
 * what the reference notes cannot: that the lists generalize, and that
 * ordinary notes stay empty. `expect` is what a reader would say the note is
 * about, not what the classifier happens to answer.
 */
export interface HeldOut {
  lang: 'pt' | 'en' | 'es';
  title?: string;
  body?: string;
  items?: string[];
  expect: ThingCategory[];
  /** A miss the classifier is known to make, and why: the test pins it rather than hiding it. */
  knownMiss?: string;
}

export const HELD_OUT: HeldOut[] = [
  // ------------------------------------------------------------ Portuguese
  { lang: 'pt', title: 'Compras', items: ['Leite', 'Pão', 'Ovos', 'Detergente'], expect: ['FOOD'] },
  { lang: 'pt', title: 'Dentista', body: 'Consulta terça às 15h, levar o convênio.', expect: [] },
  {
    lang: 'pt',
    title: 'Para ler',
    body: 'Grande Sertão: Veredas, Memórias Póstumas de Brás Cubas.',
    expect: ['BOOKS'],
  },
  { lang: 'pt', body: 'Show do Caetano Veloso dia 12, comprar ingresso.', expect: ['MUSIC'] },
  {
    lang: 'pt',
    title: 'Fim de semana em Gramado',
    body: 'Pousada reservada, chocolate quente e fondue.',
    expect: ['FOOD', 'PLACES', 'TRAVEL'],
  },
  {
    lang: 'pt',
    title: 'Roteiro Chile',
    body: 'Santiago, Valparaíso, deserto do Atacama.',
    expect: ['PLACES', 'TRAVEL'],
  },
  {
    lang: 'pt',
    title: 'Reunião de planejamento',
    body: 'Definir as metas do trimestre.',
    expect: [],
  },
  { lang: 'pt', body: 'Senha do wifi: casa123', expect: [] },
  {
    lang: 'pt',
    body: 'Maratonar The Last of Us e Succession no fim de semana.',
    expect: ['TV'],
  },
  {
    lang: 'pt',
    body: 'Bohemian Rhapsody — Queen',
    expect: ['MUSIC'],
    knownMiss:
      'a song title and a band name that is also an everyday word: no lexicon of titles is kept',
  },
  { lang: 'pt', body: 'Pagar o boleto de luz, água e internet.', expect: [] },
  {
    lang: 'pt',
    title: 'Receita de brigadeiro',
    body: 'Leite condensado, chocolate e manteiga.',
    expect: ['FOOD'],
  },
  {
    lang: 'pt',
    title: 'Filmes para ver',
    body: 'Interestelar, Parasita e Oppenheimer.',
    expect: ['MOVIES'],
  },
  { lang: 'pt', body: 'Cardápio do jantar de sábado: lasanha e salada.', expect: ['FOOD'] },
  { lang: 'pt', body: 'Tocar violão às 19h e estudar teoria musical.', expect: ['MUSIC'] },
  { lang: 'pt', body: 'Cuidar do jardim: regar as plantas e podar a roseira.', expect: [] },
  {
    lang: 'pt',
    body: 'O passaporte vence em março; renovar antes da viagem para Orlando.',
    expect: ['PLACES', 'TRAVEL'],
    knownMiss: 'Orlando is a first name too, so the city counts as a hint, not as a place',
  },
  { lang: 'pt', body: 'Aniversário do Pedro: comprar presente.', expect: [] },
  { lang: 'pt', title: 'Treino', body: 'Peito e tríceps, 4 séries de 12 repetições.', expect: [] },
  { lang: 'pt', body: 'O mercado financeiro fechou em alta.', expect: [] },
  { lang: 'pt', body: 'Ligar para o banco sobre a fatura do cartão.', expect: [] },
  { lang: 'pt', body: 'Devolver o livro na biblioteca.', expect: ['BOOKS'] },
  { lang: 'pt', body: 'Festival de jazz no Rio, sábado à noite.', expect: ['MUSIC'] },
  { lang: 'pt', body: 'Terminar a terceira temporada da série Dark.', expect: ['TV'] },
  { lang: 'pt', body: 'A cena do filme foi linda.', expect: ['MOVIES'] },
  { lang: 'pt', body: 'Salvar o arquivo na pasta do projeto.', expect: [] },
  { lang: 'pt', body: 'Pedir um açaí e uma pizza no iFood.', expect: ['FOOD'] },
  { lang: 'pt', body: 'Carnaval em Olinda: reservar a hospedagem.', expect: ['PLACES', 'TRAVEL'] },
  // --------------------------------------------------------------- English
  {
    lang: 'en',
    title: 'Grocery list',
    items: ['Milk', 'Eggs', 'Bread', 'Apples'],
    expect: ['FOOD'],
  },
  { lang: 'en', body: 'Call the plumber about the kitchen sink.', expect: [] },
  {
    lang: 'en',
    title: 'Books to read',
    body: 'Dune, Sapiens, The Pragmatic Programmer.',
    expect: ['BOOKS'],
  },
  {
    lang: 'en',
    title: 'Trip to Tokyo',
    body: 'Flight confirmation, hotel near Shinjuku, rail pass.',
    expect: ['PLACES', 'TRAVEL'],
  },
  { lang: 'en', body: 'Watch Oppenheimer this weekend.', expect: ['MOVIES'] },
  { lang: 'en', body: 'Book the dentist appointment.', expect: [] },
  { lang: 'en', body: 'Pasta carbonara: eggs, pecorino, guanciale.', expect: ['FOOD'] },
  {
    lang: 'en',
    body: 'Concert on Friday: Coldplay at the stadium.',
    expect: ['MUSIC', 'PLACES'],
  },
  { lang: 'en', body: 'Season 2 of The Bear was great; start Severance.', expect: ['TV'] },
  { lang: 'en', title: 'Meeting notes', body: 'Q3 roadmap and the hiring plan.', expect: [] },
  { lang: 'en', title: 'Reading list', body: 'Atomic Habits, Deep Work.', expect: ['BOOKS'] },
  { lang: 'en', body: 'Learn the guitar chords G, C and D.', expect: ['MUSIC'] },
  { lang: 'en', body: 'The new library update broke the build.', expect: [] },
  { lang: 'en', body: 'Parking at the airport costs $40 a day.', expect: ['TRAVEL'] },
  { lang: 'en', body: 'Passport photo, renew by June.', expect: ['TRAVEL'] },
  { lang: 'en', body: 'Lunch with Sam at the new ramen place.', expect: ['FOOD'] },
  { lang: 'en', body: 'Fix the oil leak under the car.', expect: [] },
  { lang: 'en', body: 'Tea, honey and lemon for the cold.', expect: ['FOOD'] },
  { lang: 'en', body: 'Apple stock earnings next week.', expect: [] },
  { lang: 'en', body: 'Visit the Louvre and the Eiffel Tower.', expect: ['PLACES', 'TRAVEL'] },
  { lang: 'en', body: 'Show me the report when it is ready.', expect: [] },
  { lang: 'en', body: 'Check the directory permissions on the server.', expect: [] },
  { lang: 'en', body: 'Authorization header is missing in the request.', expect: [] },
  // --------------------------------------------------------------- Spanish
  {
    lang: 'es',
    title: 'Lista de compras',
    items: ['Leche', 'Huevos', 'Pan', 'Tomates'],
    expect: ['FOOD'],
  },
  {
    lang: 'es',
    title: 'Viaje a Cusco',
    body: 'Vuelo, hotel y Machu Picchu.',
    expect: ['PLACES', 'TRAVEL'],
  },
  { lang: 'es', body: 'Pelis para ver: El padrino y Casablanca.', expect: ['MOVIES'] },
  {
    lang: 'es',
    body: 'Canciones para la fiesta: playlist de salsa y cumbia.',
    expect: ['MUSIC'],
  },
  { lang: 'es', title: 'Libros pendientes', body: 'Cien años de soledad.', expect: ['BOOKS'] },
  { lang: 'es', body: 'Cita con el médico el martes.', expect: [] },
  { lang: 'es', body: 'Cena con mamá; comprar vino y postre.', expect: ['FOOD'] },
  { lang: 'es', body: 'Serie nueva: La casa de papel, temporada 3.', expect: ['TV'] },
  { lang: 'es', body: 'Reunión con el cliente y revisar el contrato.', expect: [] },
  { lang: 'es', body: 'Museo del Prado y parque del Retiro en Madrid.', expect: ['PLACES'] },
  { lang: 'es', body: 'Pagar la luz y el agua.', expect: [] },
  {
    lang: 'es',
    body: 'Escala en Bogotá, maleta de mano y pasaporte.',
    expect: ['PLACES', 'TRAVEL'],
  },
  { lang: 'es', body: 'Tengo que ver al médico y llamar a mi hermano.', expect: [] },
  { lang: 'es', body: 'Mamá vino a casa y trajo tamales.', expect: [] },
];
