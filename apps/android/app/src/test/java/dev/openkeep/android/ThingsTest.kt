package dev.openkeep.android

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test

/**
 * Parity with the web classifier (`packages/shared/src/lib/things.ts`). The expected sets in
 * [reference], [heldOut], [languages] and [lengthAndExtras] are what the TypeScript classifier
 * answers for the same input (the notes come from `things-reference.fixture.json`,
 * `things-heldout.fixture.ts` and `things.test.ts`); the tests after them pin the reading rules by
 * hand. If the lexicon or the algorithm changes in TypeScript, regenerate the asset with
 * `scripts/things-lexicon.mjs` and update these sets from the TypeScript output.
 */
class ThingsTest {
    private class Case(
        val title: String,
        val body: String,
        val items: List<String>,
        val extra: List<String>,
        val expected: Set<String>,
    )

    private fun check(cases: List<Case>) {
        val misses =
            cases.mapNotNull {
                val got = Things.classify(it.title, it.body, it.items, it.extra)
                if (got == it.expected) null
                else
                    "${it.title} | ${it.body.take(60)} | ${it.items}: wanted ${it.expected}, got $got"
            }
        assertTrue(
            "${misses.size} of ${cases.size} differ from the web:\n" + misses.joinToString("\n"),
            misses.isEmpty(),
        )
    }

    private fun classify(body: String, title: String = "") =
        Things.classify(title, body, emptyList(), emptyList())

    private fun score(body: String, title: String = "", category: String) =
        Things.score(title, body, emptyList(), emptyList()).scores.getValue(category)

    @Test fun referenceNotes() = check(reference)

    @Test fun heldOutNotes() = check(heldOut)

    @Test fun languagesAndReadingRules() = check(languages)

    @Test fun lengthAndExtras() = check(lengthAndExtras)

    @Test
    fun categoriesAreKeepsTileOrder() {
        assertEquals(
            listOf("BOOKS", "FOOD", "MOVIES", "MUSIC", "PLACES", "TRAVEL", "TV"),
            Things.categories,
        )
        val all = classify("Viagem com pizza, museu, filme, música, livro e série: episódio novo")
        assertEquals(Things.categories, all.toList())
    }

    @Test
    fun carnavalIsNotCarne() {
        // "carne" is a Food term; matching is on whole words, so "carnaval" must not reach it.
        assertEquals(0.0, score("carnaval", category = "FOOD"), 0.0)
        assertTrue(score("carne", category = "FOOD") > 0.0)
        assertEquals(emptySet<String>(), classify("Carnaval"))
        assertEquals(emptySet<String>(), classify("Estudos sobre o islamismo"))
    }

    @Test
    fun aTrailingStarIsAPrefix() {
        // "restaurante*" and "aeroporto*" take inflections, but never match a shorter word.
        assertTrue("FOOD" in classify("Restaurantes perto"))
        assertEquals(setOf("TRAVEL"), classify("Aeroportos fechados"))
        assertEquals(setOf("TRAVEL"), classify("aeroporto"))
        assertEquals(emptySet<String>(), classify("aeropor"))
    }

    @Test
    fun phrasesAreReadInOrder() {
        assertEquals(setOf("TRAVEL"), classify("Comprar passagem aérea"))
        assertEquals(setOf("MUSIC"), classify("Tom Jobim"))
        assertEquals(emptySet<String>(), classify("Jobim e Tom"))
    }

    @Test
    fun weakTermsNeedASecondDistinctOne() {
        assertEquals(emptySet<String>(), classify("visitar visitar visitar visitar"))
        assertEquals(setOf("PLACES"), classify("visitar o museu"))
    }

    @Test
    fun titleCountsHalfAgainAndOnlyOnce() {
        assertEquals(1.0, score("mercado", category = "FOOD"), 0.0)
        assertEquals(1.5, score("", title = "mercado", category = "FOOD"), 0.0)
        assertEquals(3.5, score("pão", title = "Mercado", category = "FOOD"), 0.0)
        assertEquals(3.0, score("pizza", title = "pizza", category = "FOOD"), 0.0)
    }

    @Test
    fun thresholdGrowsWithLength() {
        fun threshold(words: Int) =
            Things.score(
                    "",
                    List(words) { "palavra$it" }.joinToString(" "),
                    emptyList(),
                    emptyList(),
                )
                .threshold
        assertEquals(2, threshold(0))
        assertEquals(2, threshold(159))
        assertEquals(3, threshold(160))
        assertEquals(4, threshold(320))
        assertEquals(5, threshold(640))
    }

    @Test
    fun linksAreIgnored() {
        assertEquals(
            emptySet<String>(),
            classify("https://www.netflix.com/title/hotel-pizza-airport"),
        )
        assertEquals(listOf("veja", "agora"), Things.words("veja www.exemplo.com/viagem agora"))
        assertEquals(
            listOf("café", "e", "pão").map { it.replace("é", "e").replace("ã", "a") },
            Things.words("Café e PÃO"),
        )
    }

    @Test
    fun readsANoteAsTheApiReturnsIt() {
        val note =
            JSONObject(
                """{"title":null,"bodyHtml":"<p>Comprar</p><p>passagem a&eacute;rea &amp; hotel</p>",
            "items":[{"text":"arroz"},{"text":null}],"attachments":[{"text":"Voo 123"},{"id":"x"}]}"""
            )
        assertEquals(setOf("FOOD", "TRAVEL"), Things.classify(note))
        assertEquals(emptySet<String>(), Things.classify(JSONObject("{}")))
        assertEquals(
            "a < b & \"c\" 'd' e",
            Things.plainText("a &lt; b &amp; &quot;c&quot; &#39;d&#39;&nbsp;e").replace("  ", " "),
        )
    }

    companion object {
        @JvmStatic
        @BeforeClass
        fun loadLexicon() {
            // Gradle runs unit tests with the module (apps/android/app) as the working directory.
            Things.load(File("src/main/assets/things-lexicon.json").readText())
        }

        private val reference =
            listOf(
                Case(
                    "OKP Coisas livros",
                    "Ler: O Senhor dos Anéis, Dom Casmurro e 1984 de George Orwell.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS", "MOVIES"),
                ),
                Case(
                    "OKP Coisas filmes",
                    "Assistir no cinema: Cidade de Deus, O Poderoso Chefão e Matrix.",
                    listOf(),
                    listOf(),
                    setOf("MOVIES"),
                ),
                Case(
                    "OKP Coisas música",
                    "Playlist: Tom Jobim, Elis Regina e o álbum Abbey Road dos Beatles.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "OKP Coisas viagem",
                    "Viagem a Lisboa: passagem aérea, hotel reservado, voo às 10h.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "OKP Coisas lugares",
                    "Visitar: Museu do Louvre, Torre Eiffel e Parque Ibirapuera.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "OKP Coisas citação",
                    "\"A vida é o que acontece enquanto você faz outros planos.\" John Lennon",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "OKP Coisas séries",
                    "Séries para ver: Breaking Bad, Friends e The Office.",
                    listOf(),
                    listOf(),
                    setOf("TV"),
                ),
                Case(
                    "OKP Coisas receita",
                    "Bolo de cenoura: 3 cenouras, 2 xícaras de farinha, açúcar, forno a 180 graus.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "OKP Coisas neutra",
                    "Reunião sobre o relatório trimestral do projeto com a equipe.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "OKP Coisas ambígua",
                    "Livro de receitas da viagem pela Itália.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS", "PLACES", "TRAVEL"),
                ),
                Case(
                    "Feira de sábado",
                    "Café, pão de queijo e maça.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "Lista do mercado",
                    "",
                    listOf("Feijão", "Ovos", "Arroz"),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "OKP OCR teste",
                    "OKP teste OCR\nCafé com pão de queijo\nAçúcar, maçã e feijão\nTotal: R\$ 42,50",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "Planejamento da semana",
                    "Segunda: revisar o orçamento da casa e pagar as contas de luz e água antes do vencimento.\nTerça: levar o carro para a revisão às 8h e aproveitar para comprar ração.\nQuarta: reunião às 14h — preparar a apresentação com os números do trimestre.\nQuinta: academia, mercado e ligar para a vovó.\nSexta: cinema com a família; escolher um filme que agrade às crianças.",
                    listOf(),
                    listOf(),
                    setOf("FOOD", "MOVIES"),
                ),
                Case(
                    "OKP Coisas teste 1",
                    "Sexta: cinema com a família; escolher um filme que agrade às crianças.",
                    listOf(),
                    listOf(),
                    setOf("MOVIES"),
                ),
                Case(
                    "OKP Coisas teste 2",
                    "Devolver o livro na biblioteca.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case(
                    "OKP Coisas teste 3",
                    "Livro de receitas da vovó.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case(
                    "OKP Coisas teste 4",
                    "A cena do filme foi linda.",
                    listOf(),
                    listOf(),
                    setOf("MOVIES"),
                ),
            )

        private val heldOut =
            listOf(
                Case(
                    "Compras",
                    "",
                    listOf("Leite", "Pão", "Ovos", "Detergente"),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "Dentista",
                    "Consulta terça às 15h, levar o convênio.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "Para ler",
                    "Grande Sertão: Veredas, Memórias Póstumas de Brás Cubas.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case(
                    "",
                    "Show do Caetano Veloso dia 12, comprar ingresso.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "Fim de semana em Gramado",
                    "Pousada reservada, chocolate quente e fondue.",
                    listOf(),
                    listOf(),
                    setOf("FOOD", "PLACES", "TRAVEL"),
                ),
                Case(
                    "Roteiro Chile",
                    "Santiago, Valparaíso, deserto do Atacama.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "Reunião de planejamento",
                    "Definir as metas do trimestre.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case("", "Senha do wifi: casa123", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Maratonar The Last of Us e Succession no fim de semana.",
                    listOf(),
                    listOf(),
                    setOf("TV"),
                ),
                Case("", "Bohemian Rhapsody — Queen", listOf(), listOf(), setOf()),
                Case("", "Pagar o boleto de luz, água e internet.", listOf(), listOf(), setOf()),
                Case(
                    "Receita de brigadeiro",
                    "Leite condensado, chocolate e manteiga.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "Filmes para ver",
                    "Interestelar, Parasita e Oppenheimer.",
                    listOf(),
                    listOf(),
                    setOf("MOVIES"),
                ),
                Case(
                    "",
                    "Cardápio do jantar de sábado: lasanha e salada.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "Tocar violão às 19h e estudar teoria musical.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "",
                    "Cuidar do jardim: regar as plantas e podar a roseira.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "O passaporte vence em março; renovar antes da viagem para Orlando.",
                    listOf(),
                    listOf(),
                    setOf("TRAVEL"),
                ),
                Case("", "Aniversário do Pedro: comprar presente.", listOf(), listOf(), setOf()),
                Case(
                    "Treino",
                    "Peito e tríceps, 4 séries de 12 repetições.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case("", "O mercado financeiro fechou em alta.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Ligar para o banco sobre a fatura do cartão.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case("", "Devolver o livro na biblioteca.", listOf(), listOf(), setOf("BOOKS")),
                Case(
                    "",
                    "Festival de jazz no Rio, sábado à noite.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "",
                    "Terminar a terceira temporada da série Dark.",
                    listOf(),
                    listOf(),
                    setOf("TV"),
                ),
                Case("", "A cena do filme foi linda.", listOf(), listOf(), setOf("MOVIES")),
                Case("", "Salvar o arquivo na pasta do projeto.", listOf(), listOf(), setOf()),
                Case("", "Pedir um açaí e uma pizza no iFood.", listOf(), listOf(), setOf("FOOD")),
                Case(
                    "",
                    "Carnaval em Olinda: reservar a hospedagem.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "Grocery list",
                    "",
                    listOf("Milk", "Eggs", "Bread", "Apples"),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case("", "Call the plumber about the kitchen sink.", listOf(), listOf(), setOf()),
                Case(
                    "Books to read",
                    "Dune, Sapiens, The Pragmatic Programmer.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case(
                    "Trip to Tokyo",
                    "Flight confirmation, hotel near Shinjuku, rail pass.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case("", "Watch Oppenheimer this weekend.", listOf(), listOf(), setOf("MOVIES")),
                Case("", "Book the dentist appointment.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Pasta carbonara: eggs, pecorino, guanciale.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "Concert on Friday: Coldplay at the stadium.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC", "PLACES"),
                ),
                Case(
                    "",
                    "Season 2 of The Bear was great; start Severance.",
                    listOf(),
                    listOf(),
                    setOf("TV"),
                ),
                Case(
                    "Meeting notes",
                    "Q3 roadmap and the hiring plan.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "Reading list",
                    "Atomic Habits, Deep Work.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case("", "Learn the guitar chords G, C and D.", listOf(), listOf(), setOf("MUSIC")),
                Case("", "The new library update broke the build.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Parking at the airport costs \$40 a day.",
                    listOf(),
                    listOf(),
                    setOf("TRAVEL"),
                ),
                Case("", "Passport photo, renew by June.", listOf(), listOf(), setOf("TRAVEL")),
                Case(
                    "",
                    "Lunch with Sam at the new ramen place.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case("", "Fix the oil leak under the car.", listOf(), listOf(), setOf()),
                Case("", "Tea, honey and lemon for the cold.", listOf(), listOf(), setOf("FOOD")),
                Case("", "Apple stock earnings next week.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Visit the Louvre and the Eiffel Tower.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case("", "Show me the report when it is ready.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Check the directory permissions on the server.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "Authorization header is missing in the request.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "Lista de compras",
                    "",
                    listOf("Leche", "Huevos", "Pan", "Tomates"),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "Viaje a Cusco",
                    "Vuelo, hotel y Machu Picchu.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "",
                    "Pelis para ver: El padrino y Casablanca.",
                    listOf(),
                    listOf(),
                    setOf("MOVIES"),
                ),
                Case(
                    "",
                    "Canciones para la fiesta: playlist de salsa y cumbia.",
                    listOf(),
                    listOf(),
                    setOf("MUSIC"),
                ),
                Case(
                    "Libros pendientes",
                    "Cien años de soledad.",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case("", "Cita con el médico el martes.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Cena con mamá; comprar vino y postre.",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "Serie nueva: La casa de papel, temporada 3.",
                    listOf(),
                    listOf(),
                    setOf("TV"),
                ),
                Case(
                    "",
                    "Reunión con el cliente y revisar el contrato.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "Museo del Prado y parque del Retiro en Madrid.",
                    listOf(),
                    listOf(),
                    setOf("PLACES"),
                ),
                Case("", "Pagar la luz y el agua.", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Escala en Bogotá, maleta de mano y pasaporte.",
                    listOf(),
                    listOf(),
                    setOf("PLACES", "TRAVEL"),
                ),
                Case(
                    "",
                    "Tengo que ver al médico y llamar a mi hermano.",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case("", "Mamá vino a casa y trajo tamales.", listOf(), listOf(), setOf()),
            )

        private val languages =
            listOf(
                Case(
                    "",
                    "Receita de bolo: farinha, açúcar e ovos",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "Recipe for cake: flour, sugar and eggs",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "Receta de pastel: harina, azúcar y huevos",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case("", "Comprar passagem e reservar hotel", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "Book a flight and a hotel", listOf(), listOf(), setOf("TRAVEL")),
                Case(
                    "",
                    "Reservar vuelo y hotel para el viaje",
                    listOf(),
                    listOf(),
                    setOf("TRAVEL"),
                ),
                Case("", "Ir ao cinema ver um filme", listOf(), listOf(), setOf("MOVIES")),
                Case("", "Go to the cinema to see a movie", listOf(), listOf(), setOf("MOVIES")),
                Case("", "Ir al cine a ver una película", listOf(), listOf(), setOf("MOVIES")),
                Case("", "Ouvir um álbum novo no Spotify", listOf(), listOf(), setOf("MUSIC")),
                Case("", "Listen to the new album on Spotify", listOf(), listOf(), setOf("MUSIC")),
                Case("", "Escuchar el disco nuevo en Spotify", listOf(), listOf(), setOf("MUSIC")),
                Case(
                    "",
                    "Emprestar um livro de romance na livraria",
                    listOf(),
                    listOf(),
                    setOf("BOOKS"),
                ),
                Case("", "Buy a novel at the bookstore", listOf(), listOf(), setOf("BOOKS")),
                Case("", "Comprar una novela en la librería", listOf(), listOf(), setOf("BOOKS")),
                Case("", "Ver o episódio da série na Netflix", listOf(), listOf(), setOf("TV")),
                Case("", "Watch the new episode of the series", listOf(), listOf(), setOf("TV")),
                Case("", "Ver el episodio de la serie en Netflix", listOf(), listOf(), setOf("TV")),
                Case("", "Visitar o museu e a praia", listOf(), listOf(), setOf("PLACES")),
                Case("", "See the museum and the beach", listOf(), listOf(), setOf("PLACES")),
                Case("", "Ver el museo y la playa", listOf(), listOf(), setOf("PLACES")),
                Case("", "Reunião com o time de vendas às 15h", listOf(), listOf(), setOf()),
                Case("", "Meeting with the sales team at 3pm", listOf(), listOf(), setOf()),
                Case("", "Reunión con el equipo de ventas a las 15h", listOf(), listOf(), setOf()),
                Case("", "Trocar a bateria do carro e pagar o seguro", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "Replace the car battery and pay the insurance",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "Cambiar la batería del coche y pagar el seguro",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case("", "Receita médica para renovar", listOf(), listOf(), setOf()),
                Case("", "Receita da empresa caiu no trimestre", listOf(), listOf(), setOf()),
                Case("", "Read the manual before the demo", listOf(), listOf(), setOf()),
                Case("", "The new orange logo", listOf(), listOf(), setOf()),
                Case("", "La cena de la obra de teatro", listOf(), listOf(), setOf()),
                Case("", "Mandar a pasta com os documentos", listOf(), listOf(), setOf()),
                Case("", "Série de exercícios para o joelho", listOf(), listOf(), setOf()),
                Case("", "Rio de Janeiro fica ao sul", listOf(), listOf(), setOf("PLACES")),
                Case("", "Roteiro em Lisboa", listOf(), listOf(), setOf("PLACES", "TRAVEL")),
                Case("", "VIAGEM com PASSAPORTE", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "Viagem com passaporte", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "MÚSICA e ÁLBUM", listOf(), listOf(), setOf("MUSIC")),
                Case("", "Carnaval", listOf(), listOf(), setOf()),
                Case("", "Falar com a diretoria sobre o diretório", listOf(), listOf(), setOf()),
                Case("", "Authorization and authority checks", listOf(), listOf(), setOf()),
                Case("", "Eu acordei e fechei o acordo", listOf(), listOf(), setOf()),
                Case("", "Estudos sobre o islamismo", listOf(), listOf(), setOf()),
                Case("", "Restaurantes perto", listOf(), listOf(), setOf("FOOD", "PLACES")),
                Case("", "Aeroportos fechados", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "Comprar passagem aérea", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "A aérea passagem", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "Tom Jobim", listOf(), listOf(), setOf("MUSIC")),
                Case("", "Jobim e Tom", listOf(), listOf(), setOf()),
                Case("", "visitar", listOf(), listOf(), setOf()),
                Case("", "visitar visitar visitar visitar", listOf(), listOf(), setOf()),
                Case("", "visitar o museu", listOf(), listOf(), setOf("PLACES")),
                Case("", "ler e leitura", listOf(), listOf(), setOf("BOOKS")),
                Case("", "mercado", listOf(), listOf(), setOf()),
                Case("", "Mercado, ração", listOf(), listOf(), setOf("FOOD")),
                Case(
                    "",
                    "https://www.netflix.com/title/hotel-pizza-airport",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "Viagem com pizza, museu, filme, música, livro e série: episódio novo",
                    listOf(),
                    listOf(),
                    setOf("BOOKS", "FOOD", "MOVIES", "MUSIC", "PLACES", "TRAVEL", "TV"),
                ),
                Case("", "Devolver o livro na biblioteca.", listOf(), listOf(), setOf("BOOKS")),
                Case("", "A cena do filme foi linda.", listOf(), listOf(), setOf("MOVIES")),
                Case("", "pizza", listOf(), listOf(), setOf("FOOD")),
                Case("", "carne e carnaval", listOf(), listOf(), setOf("FOOD")),
                Case("", "Carne assada e carnaval", listOf(), listOf(), setOf("FOOD")),
                Case("", "Hotel   —  voo 123", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "İSTANBUL viagem hotel", listOf(), listOf(), setOf("PLACES", "TRAVEL")),
            )

        private val lengthAndExtras =
            listOf(
                Case("", "", listOf("arroz", "feijão"), listOf(), setOf("FOOD")),
                Case("Foto", "", listOf(), listOf("Café com pão de queijo"), setOf("FOOD")),
                Case("", "", listOf(), listOf("Voo 123 — embarque às 10h"), setOf("TRAVEL")),
                Case("Foto", "", listOf(), listOf(), setOf()),
                Case("Mercado", "ração", listOf(), listOf(), setOf("FOOD")),
                Case("Viagem", "hotel, voo e roteiro", listOf(), listOf(), setOf("TRAVEL")),
                Case("", "", listOf(), listOf(), setOf()),
                Case(
                    "",
                    "pizza palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259",
                    listOf(),
                    listOf(),
                    setOf(),
                ),
                Case(
                    "",
                    "pizza, arroz, feijão, queijo palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "pizza, arroz, feijão, queijo palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
                Case(
                    "",
                    "pizza, arroz, feijão, queijo, receita, jantar palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259palavra0 palavra1 palavra2 palavra3 palavra4 palavra5 palavra6 palavra7 palavra8 palavra9 palavra10 palavra11 palavra12 palavra13 palavra14 palavra15 palavra16 palavra17 palavra18 palavra19 palavra20 palavra21 palavra22 palavra23 palavra24 palavra25 palavra26 palavra27 palavra28 palavra29 palavra30 palavra31 palavra32 palavra33 palavra34 palavra35 palavra36 palavra37 palavra38 palavra39 palavra40 palavra41 palavra42 palavra43 palavra44 palavra45 palavra46 palavra47 palavra48 palavra49 palavra50 palavra51 palavra52 palavra53 palavra54 palavra55 palavra56 palavra57 palavra58 palavra59 palavra60 palavra61 palavra62 palavra63 palavra64 palavra65 palavra66 palavra67 palavra68 palavra69 palavra70 palavra71 palavra72 palavra73 palavra74 palavra75 palavra76 palavra77 palavra78 palavra79 palavra80 palavra81 palavra82 palavra83 palavra84 palavra85 palavra86 palavra87 palavra88 palavra89 palavra90 palavra91 palavra92 palavra93 palavra94 palavra95 palavra96 palavra97 palavra98 palavra99 palavra100 palavra101 palavra102 palavra103 palavra104 palavra105 palavra106 palavra107 palavra108 palavra109 palavra110 palavra111 palavra112 palavra113 palavra114 palavra115 palavra116 palavra117 palavra118 palavra119 palavra120 palavra121 palavra122 palavra123 palavra124 palavra125 palavra126 palavra127 palavra128 palavra129 palavra130 palavra131 palavra132 palavra133 palavra134 palavra135 palavra136 palavra137 palavra138 palavra139 palavra140 palavra141 palavra142 palavra143 palavra144 palavra145 palavra146 palavra147 palavra148 palavra149 palavra150 palavra151 palavra152 palavra153 palavra154 palavra155 palavra156 palavra157 palavra158 palavra159 palavra160 palavra161 palavra162 palavra163 palavra164 palavra165 palavra166 palavra167 palavra168 palavra169 palavra170 palavra171 palavra172 palavra173 palavra174 palavra175 palavra176 palavra177 palavra178 palavra179 palavra180 palavra181 palavra182 palavra183 palavra184 palavra185 palavra186 palavra187 palavra188 palavra189 palavra190 palavra191 palavra192 palavra193 palavra194 palavra195 palavra196 palavra197 palavra198 palavra199 palavra200 palavra201 palavra202 palavra203 palavra204 palavra205 palavra206 palavra207 palavra208 palavra209 palavra210 palavra211 palavra212 palavra213 palavra214 palavra215 palavra216 palavra217 palavra218 palavra219 palavra220 palavra221 palavra222 palavra223 palavra224 palavra225 palavra226 palavra227 palavra228 palavra229 palavra230 palavra231 palavra232 palavra233 palavra234 palavra235 palavra236 palavra237 palavra238 palavra239 palavra240 palavra241 palavra242 palavra243 palavra244 palavra245 palavra246 palavra247 palavra248 palavra249 palavra250 palavra251 palavra252 palavra253 palavra254 palavra255 palavra256 palavra257 palavra258 palavra259",
                    listOf(),
                    listOf(),
                    setOf("FOOD"),
                ),
            )
    }
}
