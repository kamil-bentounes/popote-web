import type { BrowserContext, Page } from "@playwright/test";
import { getResponse, http, HttpResponse, type RequestHandler } from "msw";
import type { components } from "../../src/api/schema.d.ts";
import { QUIET_POPOTE } from "./popote.ts";

type Schemas = components["schemas"];
type CookingSession = Schemas["CookingSession"];
type SessionRecipe = CookingSession["recipes"][number];
type RecipeItem = Schemas["RecipeItem"];
type RecipeSheet = Schemas["RecipeSheet"];
type MenuDemand = Schemas["MenuDemand"];
type MenuProposal = Schemas["MenuProposal"];
type MenuItem = Schemas["MenuItem"];
type MenuReason = MenuItem["reason"];
type ShoppingList = Schemas["ShoppingList"];
type ShoppingLine = Schemas["ShoppingLine"];
type Aisle = Schemas["AisleLines"]["aisle"];
type Quantity = Schemas["Quantity-Output"];
type RecipeToRemove = Schemas["RecipeToRemove"];
type NotFoundChoice = Schemas["NotFoundChoice"]["choice"];
type CompletionMode = Schemas["ShoppingCompletion"]["mode"];

// La fausse API des scénarios du monde Cuisiner (spec § 20) : des gestionnaires msw, joués ici dans Node, derrière `page.route`. Elle
// tient l'état du foyer pour les deux téléphones : ce que Léa écrit, Sam le relit. Les réponses sont fixées par chaque scénario : le
// front ne recalcule rien, il montre ce que l'API rend.

export const API = "*/api/v1";

export const SAM = {
  id: "p1",
  email: "sam@exemple.fr",
  display_name: "Sam",
  household: { id: "f1", name: "Sam et Léa" },
};
export const LEA = {
  id: "p2",
  email: "lea@exemple.fr",
  display_name: "Léa",
  household: { id: "f1", name: "Sam et Léa" },
};
export type Person = typeof SAM;

const HOUSEHOLD = {
  id: "f1",
  name: "Sam et Léa",
  seats: 2,
  members: [
    { id: SAM.id, first_name: "Sam", role: "owner", is_me: true },
    { id: LEA.id, first_name: "Léa", role: "member", is_me: false },
  ],
};

/** L'en-tête par lequel la fausse API sait de quel téléphone vient la requête. */
const WHO = "x-essai-personne";

/** Un texte qui contient ces morceaux dans l'ordre ; une espace y vaut aussi l'insécable que l'écran met entre un nombre et son unité. */
export const loosely = (...parts: string[]) =>
  new RegExp(
    parts
      .map((part) =>
        part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s"),
      )
      .join(".*"),
  );

/** La personne dont le téléphone envoie la requête. */
export const whoSent = (request: Request) =>
  request.headers.get(WHO) === LEA.id ? LEA : SAM;

export const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    {
      type: `https://notre-popote.fr/problemes/${code}`,
      title: "Refus",
      status,
      code,
      ...extra,
    },
    {
      status,
      headers: { "Content-Type": "application/problem+json" },
    },
  );

/** Une réponse que le navigateur ne garde pas : comme l'API, sans quoi une relecture servirait la réponse d'avant. */
export const fresh = (
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
) =>
  HttpResponse.json(body as object, {
    ...init,
    headers: { "Cache-Control": "no-store", ...init.headers },
  });

/** Ce que tout écran du monde lit, quel que soit le scénario : le compte, le foyer, ses préférences, les notifications. */
const everywhere = (): RequestHandler[] => [
  http.get(`${API}/me`, ({ request }) => fresh(whoSent(request))),
  http.get(`${API}/household`, ({ request }) =>
    fresh({
      ...HOUSEHOLD,
      members: HOUSEHOLD.members.map((member) => ({
        ...member,
        is_me: member.id === whoSent(request).id,
      })),
    }),
  ),
  http.get(`${API}/me/preferences`, () =>
    fresh({ person: { speak_replies: false }, device: { hands_free: false } }),
  ),
  // Sur PC, la colonne de Popote lit le fil du jour et la limite sur chaque écran connecté.
  http.get(`${API}/threads`, () => fresh(QUIET_POPOTE["/api/v1/threads"])),
  http.get(`${API}/assistant/limite`, () =>
    fresh(QUIET_POPOTE["/api/v1/assistant/limite"]),
  ),
  http.get(`${API}/push-config`, () =>
    fresh({ enabled: false, public_key: null }),
  ),
];

/**
 * Branche le téléphone de `person` sur la fausse API : chaque appel vers `/api/v1` passe par les gestionnaires (le premier qui répond
 * l'emporte) ; un appel que personne n'attend rend `404` et se note dans `unexpected`, que le scénario vérifie vide.
 */
export async function connect(
  target: Page | BrowserContext,
  person: Person,
  handlers: RequestHandler[],
  unexpected: string[],
) {
  const all = [...handlers, ...everywhere()];
  // Playwright refuse sous WebKit de rendre une `304` (« redirect status ») : la fausse API n'y voit pas l'étiquette de la version
  // gardée, et rend la version entière. Chromium joue la `304`.
  const browser =
    "context" in target ? target.context().browser() : target.browser();
  const keepsEtag = browser?.browserType().name() !== "webkit";
  await target.route("**/api/v1/**", async (route) => {
    const sent = route.request();
    const body = sent.postDataBuffer();
    const headers: Record<string, string> = {
      ...(await sent.allHeaders()),
      [WHO]: person.id,
    };
    if (!keepsEtag) delete headers["if-none-match"];
    const request = new Request(sent.url(), {
      method: sent.method(),
      headers,
      body: body === null ? undefined : new Uint8Array(body),
    });
    const response =
      (await getResponse(all, request)) ??
      (unexpected.push(`${sent.method()} ${new URL(sent.url()).pathname}`),
      problem(404, "introuvable"));
    // `HttpResponse.error()` : la réponse se perd en route, comme une connexion coupée.
    if (response.type === "error") return route.abort("connectionreset");
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
}

export const sessionId = (rank: number) =>
  `00000000-0000-4000-8000-${String(rank).padStart(12, "0")}`;
export const recipeId = (rank: number) =>
  `00000000-0000-4000-9000-${String(rank).padStart(12, "0")}`;

/** Les recettes du foyer : un titre, et les parts qu'elle écrit. Le gratin a un ingrédient sans quantité : ses valeurs sont inconnues. */
const RECIPES: {
  rank: number;
  title: string;
  servings: number;
  withoutQuantity?: string;
}[] = [
  { rank: 1, title: "Lasagnes aux épinards et ricotta", servings: 4 },
  { rank: 2, title: "Curry de pois chiches", servings: 4 },
  {
    rank: 3,
    title: "Gratin de courge",
    servings: 2,
    withoutQuantity: "crème fraîche",
  },
  { rank: 4, title: "Chili sin carne", servings: 6 },
  { rank: 5, title: "Soupe de lentilles corail", servings: 4 },
];
export const titleOf = (rank: number) =>
  RECIPES.find((recipe) => recipe.rank === rank)!.title;

const recipeItem = ({ rank, title }: (typeof RECIPES)[number]): RecipeItem => ({
  id: recipeId(rank),
  title,
  image_id: null,
  active_min: 20,
  kcal: 520,
  protein_g: 28,
  freezable: true,
  missing_count: null,
  provenance: "added",
});

/** La fiche d'une recette aux parts demandées : l'API en recalcule les quantités, l'écran les montre telles quelles. */
function sheetOf(
  recipe: (typeof RECIPES)[number],
  servings: number,
): RecipeSheet {
  const factor = servings / recipe.servings;
  return {
    id: recipeId(recipe.rank),
    title: recipe.title,
    image_id: null,
    provenance: "added",
    version: 1,
    servings,
    recipe_servings: recipe.servings,
    servings_origin: "written",
    freezable: true,
    preference: { kind: null, version: 0 },
    times: { for_you: 20, in_all: 60 },
    ingredients: [
      {
        rank: 1,
        text: "400 g d’épinards",
        quantity: 400 * factor,
        unit: "g",
        state: "recognized",
        food: { id: "a1", name: "épinard, cru" },
      },
      {
        rank: 2,
        text: "250 g de ricotta",
        quantity: 250 * factor,
        unit: "g",
        state: "recognized",
        food: { id: "a2", name: "ricotta" },
      },
      {
        rank: 3,
        text: "sel",
        quantity: null,
        unit: null,
        state: "seasoning",
        food: null,
      },
      ...(recipe.withoutQuantity === undefined
        ? []
        : [
            {
              rank: 4,
              text: recipe.withoutQuantity,
              quantity: null,
              unit: null,
              state: "no_quantity" as const,
              food: null,
            },
          ]),
    ],
    steps: [
      {
        rank: 1,
        text: "Coupe les épinards et égoutte la ricotta.",
        nature: "hands",
        minutes: 10,
        time_origin: "written",
        appliance_type: null,
        temperature_c: null,
        needs_check: false,
        learned_from: null,
      },
      {
        rank: 2,
        text: "Monte les lasagnes couche par couche.",
        nature: "hands",
        minutes: 10,
        time_origin: "written",
        appliance_type: null,
        temperature_c: null,
        needs_check: false,
        learned_from: null,
      },
      {
        rank: 3,
        text: "Laisse cuire au four.",
        nature: "alone",
        minutes: 45,
        time_origin: "estimated",
        appliance_type: "four",
        temperature_c: 180,
        needs_check: false,
        learned_from: null,
      },
    ],
    values: null,
    values_unknown:
      recipe.withoutQuantity === undefined
        ? null
        : { reason: "no_quantity", count: 1 },
  };
}

export function session(
  rank: number,
  overrides: Partial<CookingSession> = {},
): CookingSession {
  return {
    id: sessionId(rank),
    state: "menu",
    recipes: [],
    target_servings: 10,
    retained_servings: 0,
    day: null,
    created_on: "2026-11-14",
    version: 1,
    ...overrides,
  };
}

export const retained = (rank: number, servings: number): SessionRecipe => ({
  recipe_id: recipeId(rank),
  title: titleOf(rank),
  image_id: null,
  servings,
  recipe_servings: RECIPES.find((recipe) => recipe.rank === rank)!.servings,
});

const OPEN: CookingSession["state"][] = [
  "menu",
  "shopping",
  "ready",
  "cooking",
  "paused",
  "to_store",
];

/**
 * Les sessions du foyer, telles que l'API les tient : leur version avance à chaque écriture, une version périmée rend `412`. Ouvrir une
 * session la crée aux parts demandées ; retenir, changer les parts d'une recette ou la retirer suivent le menu.
 */
export function household(start: CookingSession[]) {
  const sessions = new Map(start.map((each) => [each.id, each]));
  const save = (changed: CookingSession) => {
    const next = {
      ...changed,
      retained_servings: changed.recipes.reduce(
        (sum, each) => sum + each.servings,
        0,
      ),
      version: changed.version + 1,
    };
    sessions.set(next.id, next);
    return next;
  };
  const stale = (request: Request, found: CookingSession) =>
    request.headers.get("If-Match") !== `"v${found.version}"`;
  const openOf = (each: CookingSession) => ({
    id: each.id,
    state: each.state,
    recipes: each.recipes.map(({ recipe_id, image_id }) => ({
      recipe_id,
      image_id,
    })),
    target_servings: each.target_servings,
    retained_servings: each.retained_servings,
    day: each.day,
    created_on: each.created_on,
    current_step: null,
    ask_still_current: false,
  });

  const handlers = [
    http.get(`${API}/cooking/state`, () =>
      fresh({
        bubble: { situation: "nothing" },
        ringing: [],
        sessions: [...sessions.values()]
          .filter((each) => OPEN.includes(each.state))
          .map(openOf),
      }),
    ),
    http.get(`${API}/cooking-sessions/:id`, ({ params }) => {
      const found = sessions.get(String(params.id));
      return found === undefined
        ? problem(404, "introuvable")
        : fresh(found, { headers: { ETag: `"v${found.version}"` } });
    }),
    // Le Budget n'est pas branché dans ce foyer : la banque ne propose aucun achat, et aucune session ne connaît son coût.
    http.get(`${API}/cooking-sessions/:id/cost`, () =>
      fresh({
        cents_per_part: null,
        approximate: false,
        speakable: false,
      } satisfies Schemas["SessionCost"]),
    ),
    http.get(`${API}/cooking-sessions/:id/cost-candidates`, () =>
      fresh({
        items: [],
        speakable: false,
      } satisfies Schemas["CostCandidates"]),
    ),
    http.post(`${API}/cooking-sessions`, async ({ request }) => {
      const body = (await request.json()) as {
        id: string;
        target_servings: number;
      };
      const created =
        sessions.get(body.id) ??
        session(0, { id: body.id, target_servings: body.target_servings });
      sessions.set(created.id, created);
      return fresh(created, { status: 201 });
    }),
    http.post(
      `${API}/cooking-sessions/:id/recipes`,
      async ({ request, params }) => {
        const body = (await request.json()) as {
          recipe_id: string;
          servings: number;
        };
        const found = sessions.get(String(params.id))!;
        const recipe = RECIPES.find(
          (each) => recipeId(each.rank) === body.recipe_id,
        )!;
        return fresh(
          save({
            ...found,
            recipes: [
              ...found.recipes,
              { ...retained(recipe.rank, body.servings) },
            ],
          }),
        );
      },
    ),
    http.patch(
      `${API}/cooking-sessions/:id/recipes/:recipe`,
      async ({ request, params }) => {
        const { servings } = (await request.json()) as { servings: number };
        const found = sessions.get(String(params.id))!;
        if (stale(request, found)) return problem(412, "precondition_echouee");
        return fresh(
          save({
            ...found,
            recipes: found.recipes.map((each) =>
              each.recipe_id === params.recipe ? { ...each, servings } : each,
            ),
          }),
        );
      },
    ),
    http.delete(
      `${API}/cooking-sessions/:id/recipes/:recipe`,
      ({ request, params }) => {
        const found = sessions.get(String(params.id))!;
        if (stale(request, found)) return problem(412, "precondition_echouee");
        return fresh(
          save({
            ...found,
            recipes: found.recipes.filter(
              (each) => each.recipe_id !== params.recipe,
            ),
          }),
        );
      },
    ),
    http.get(`${API}/recipes`, () =>
      fresh({ items: RECIPES.map(recipeItem), next_cursor: null }),
    ),
    http.get(`${API}/recipes/:id`, ({ request, params }) => {
      const recipe = RECIPES.find((each) => recipeId(each.rank) === params.id);
      if (recipe === undefined) return problem(404, "recette_introuvable");
      const asked = new URL(request.url).searchParams.get("servings");
      return fresh(
        sheetOf(recipe, asked === null ? recipe.servings : Number(asked)),
      );
    }),
  ];

  return {
    handlers,
    find: (id: string) => sessions.get(id),
    all: () => [...sessions.values()],
    /** Ce qu'un geste ailleurs a changé. */
    change: (id: string, overrides: Partial<CookingSession>) => {
      const found = sessions.get(id)!;
      const changed = { ...found, ...overrides, version: found.version + 1 };
      sessions.set(id, changed);
      return changed;
    },
  };
}

export const menuItem = (
  rank: number,
  servings: number,
  reason: MenuReason,
): MenuItem => ({
  recipe_id: recipeId(rank),
  title: titleOf(rank),
  image_id: null,
  servings,
  reason,
});

/** Un menu classé `rank` : son temps à deux (1 h 50) et ses courses (62 €), calculés par l'API. */
export const proposal = (rank: number, menu: MenuItem[]): MenuProposal => ({
  menu_hash: rank.toString(16).padStart(64, "0"),
  rank,
  menu,
  summary: {
    servings: menu.reduce((sum, item) => sum + item.servings, 0),
    minutes_two: 110,
    minutes_job_id: null,
    estimate_cents: 6200,
  },
  reduced_to: null,
  all_freeze: false,
  allergy_notice: null,
  filters: {
    exclude_dish_types: [],
    exclude_foods: [],
    max_minutes: null,
    want_appliance: null,
  },
  understood: null,
});

/**
 * Le classement des menus, fixé : « Propose-moi » rend le premier, « Autre menu » le suivant. Les mêmes entrées rendent le même menu :
 * l'API le garantit (le socle le prouve), la fausse API le rejoue. Valider un menu servi passe la session aux courses, ou la rend prête
 * quand le placard le couvre en entier (`pantryCovers`).
 */
export function menus(
  api: ReturnType<typeof household>,
  ranking: MenuProposal[],
  { pantryCovers = false } = {},
) {
  const served = new Map<string, MenuProposal>();
  return [
    http.post(
      `${API}/cooking-sessions/:id/menu-proposals`,
      async ({ request }) => {
        const demand = (await request.json()) as MenuDemand;
        const next =
          demand.mode === "propose"
            ? ranking[0]
            : ranking[(demand.rank ?? -1) + 1];
        if (next === undefined) return problem(409, "plus_de_menu");
        served.set(next.menu_hash, next);
        return fresh(next);
      },
    ),
    http.post(
      `${API}/cooking-sessions/:id/menu-confirmations`,
      async ({ request, params }) => {
        const { menu_hash } = (await request.json()) as { menu_hash: string };
        const menu = served.get(menu_hash)!;
        const recipes = menu.menu.map((item) =>
          retained(
            RECIPES.find((recipe) => recipeId(recipe.rank) === item.recipe_id)!
              .rank,
            item.servings,
          ),
        );
        const state = pantryCovers ? "ready" : "shopping";
        const changed = api.change(String(params.id), {
          state,
          recipes,
          retained_servings: menu.summary.servings,
        });
        return fresh({
          id: changed.id,
          version: changed.version,
          state: changed.state,
        });
      },
    ),
  ];
}

/**
 * Un aliment des recettes du foyer : ce que chacune en demande pour les parts qu'elle écrit (par son rang), son rayon, et s'il compte.
 * Une recette se passe d'un article mineur (la muscade) ; sans un ingrédient qui compte, elle quitte le menu. Le placard couvre
 * `pantry` : l'aliment va dans « Déjà chez toi ».
 */
interface Food {
  key: string;
  name: string;
  aisle: Aisle;
  unit: Quantity["unit"];
  needs: Record<number, number>;
  minor?: boolean;
  pantry?: boolean;
}

const FOODS: Food[] = [
  {
    key: "food:a1",
    name: "Épinards",
    aisle: "produce",
    unit: "g",
    needs: { 1: 400, 2: 200 },
  },
  {
    key: "food:a6",
    name: "Courge butternut",
    aisle: "produce",
    unit: "g",
    needs: { 3: 800 },
  },
  {
    key: "food:a2",
    name: "Ricotta",
    aisle: "chilled",
    unit: "g",
    needs: { 1: 250 },
  },
  {
    key: "food:a3",
    name: "Pâtes à lasagnes",
    aisle: "dry_savory",
    unit: "g",
    needs: { 1: 250 },
  },
  {
    key: "food:a4",
    name: "Pois chiches",
    aisle: "dry_savory",
    unit: "g",
    needs: { 2: 400 },
  },
  {
    key: "food:a5",
    name: "Lait de coco",
    aisle: "dry_savory",
    unit: "cl",
    needs: { 2: 40 },
    pantry: true,
  },
  {
    key: "food:a7",
    name: "Muscade",
    aisle: "dry_savory",
    unit: "g",
    needs: { 3: 2 },
    minor: true,
  },
];

/** Le remplaçant sûr que l'API propose pour un aliment introuvable. */
const SUBSTITUTES: Record<string, Pick<Food, "key" | "name" | "aisle">> = {
  "food:a1": { key: "food:a8", name: "Épinards surgelés", aisle: "frozen" },
};

/** L'ordre des rayons du magasin du foyer. */
const STORE: Aisle[] = [
  "produce",
  "butcher_fish",
  "chilled",
  "frozen",
  "dry_savory",
  "dry_sweet",
  "drinks",
  "cleaning",
  "hygiene",
  "other",
];

/** Ce que le foyer a fait d'une ligne : rien, prise (par qui), à reprendre, chez soi, ou retirée. */
interface LineFate {
  version: number;
  taken: { by: string; quantities: Quantity[] } | null;
  place: "list" | "to_resume" | "at_home" | "gone";
}

const rankOf = (recipeIdentifier: string) =>
  RECIPES.find((recipe) => recipeId(recipe.rank) === recipeIdentifier)!.rank;

/**
 * La liste de courses du foyer, telle que l'API la tient : elle suit les recettes des sessions en courses ou prêtes. Chaque ligne a sa
 * version : un geste sur une version périmée rend `409 ligne_changee` avec la liste à jour. Une session dont toutes les lignes sont
 * prises, ou chez soi, devient prête ; « J'ai fini » la rend prête quand rien de ce qui compte ne la retient plus. Le remplaçant
 * proposé dit si le foyer a donné ses allergies (`allergiesKnown`).
 */
export function shopping(
  api: ReturnType<typeof household>,
  { allergiesKnown = true } = {},
) {
  const foods = FOODS.map((food) => ({ ...food }));
  const fates = new Map<string, LineFate>();
  let lastCheck: {
    aisle: Aisle;
    checked_at: string;
    person_id: string;
  } | null = null;
  const fateOf = (key: string) =>
    fates.get(key) ?? { version: 1, taken: null, place: "list" };
  const settle = (key: string, change: Partial<LineFate>) => {
    const fate = fateOf(key);
    fates.set(key, { ...fate, ...change, version: fate.version + 1 });
  };
  const listed = () =>
    api
      .all()
      .filter((each) => each.state === "shopping" || each.state === "ready");

  function lineOf(food: Food): ShoppingLine | null {
    const fate = fateOf(food.key);
    const needing = listed().flatMap((each) =>
      each.recipes
        .filter((recipe) => rankOf(recipe.recipe_id) in food.needs)
        .map((recipe) => ({ session: each, recipe })),
    );
    // Une ligne prise reste sur la liste, même quand plus aucune recette ne la demande : l'article est dans le panier.
    if (fate.place === "gone" || (needing.length === 0 && fate.taken === null))
      return null;
    const needs = needing.map(({ session: each, recipe }) => ({
      session_id: each.id,
      amount:
        (food.needs[rankOf(recipe.recipe_id)]! * recipe.servings) /
        (recipe.recipe_servings ?? recipe.servings),
      unit: food.unit,
    }));
    const wanted =
      needs.length === 0
        ? []
        : [
            {
              amount: needs.reduce((sum, need) => sum + need.amount, 0),
              unit: food.unit,
            },
          ];
    const atHome =
      fate.taken === null && (food.pantry === true || fate.place === "at_home");
    return {
      line_key: food.key,
      name: food.name,
      state:
        fate.taken !== null
          ? "checked"
          : atHome
            ? "at_home"
            : fate.place === "to_resume"
              ? "to_resume"
              : "to_buy",
      to_buy: atHome ? [] : wanted,
      taken: fate.taken?.quantities ?? null,
      at_home: atHome ? wanted : [],
      at_home_unknown: false,
      checked_by: fate.taken?.by ?? null,
      added_by: null,
      for: {
        manual: false,
        recipes: needing.map(({ recipe }) => ({
          recipe_id: recipe.recipe_id,
          title: recipe.title,
        })),
      },
      needs,
      recurring: false,
      last_price_age_days: null,
      version: fate.version,
    };
  }

  const lines = () =>
    foods
      .map((food) => ({ food, line: lineOf(food) }))
      .filter((each) => each.line !== null) as {
      food: Food;
      line: ShoppingLine;
    }[];

  function listFor(person: Person): ShoppingList {
    const all = lines();
    const inAisles = all.filter(({ line }) => line.state !== "at_home");
    return {
      aisles: STORE.map((aisle) => ({
        aisle,
        lines: inAisles
          .filter(({ food }) => food.aisle === aisle)
          .map(({ line }) => line),
      })).filter((aisle) => aisle.lines.length > 0),
      at_home: all
        .filter(({ line }) => line.state === "at_home")
        .map(({ line }) => line),
      checked_by: { [SAM.id]: { name: "Sam" }, [LEA.id]: { name: "Léa" } },
      added_by: {},
      counts: {
        done: inAisles.filter(({ line }) => line.state === "checked").length,
        total: inAisles.length,
      },
      estimate_cents: 4800,
      last_aisle_of_other:
        lastCheck?.person_id === person.id ? null : lastCheck,
    };
  }

  /** Ce qu'un aliment retient de chaque session : ses lignes ni prises, ni chez soi. */
  const holding = (sessionIdentifier: string) =>
    lines().filter(
      ({ line }) =>
        line.taken === null &&
        line.state !== "at_home" &&
        line.needs.some((need) => need.session_id === sessionIdentifier),
    );

  /** Les sessions en courses que plus rien ne retient (une ligne à reprendre les retient encore) deviennent prêtes. */
  function readySessions() {
    const ready = api
      .all()
      .filter(
        (each) => each.state === "shopping" && holding(each.id).length === 0,
      );
    for (const each of ready) api.change(each.id, { state: "ready" });
    return ready.map((each) => each.id);
  }

  const recipesNeeding = (line: ShoppingLine): RecipeToRemove[] =>
    line.needs.flatMap((need) =>
      api
        .find(need.session_id)!
        .recipes.filter((recipe) =>
          line.for.recipes.some((each) => each.recipe_id === recipe.recipe_id),
        )
        .map((recipe) => ({
          session_id: need.session_id,
          recipe_id: recipe.recipe_id,
          title: recipe.title,
        })),
    );

  /** La ligne visée à la version vue, ou le `409` qui rend la liste à jour. */
  function seen(request: Request, key: string) {
    const found = lines().find(({ line }) => line.line_key === key);
    if (
      found !== undefined &&
      request.headers.get("If-Match") === `"v${found.line.version}"`
    )
      return found;
    return problem(409, "ligne_changee", {
      shopping_list: listFor(whoSent(request)),
    });
  }

  /** Retirer, ou faire sans : un ingrédient qui compte ne part pas seul, l'API nomme les recettes qui le demandent. */
  function drop(line: ShoppingLine, food: Food) {
    if (food.minor !== true && line.needs.length > 0)
      return {
        outcome: "remove_recipe" as const,
        recipes: recipesNeeding(line),
      };
    settle(food.key, { place: "gone" });
    return { outcome: "removed" as const, recipes: [] };
  }

  const handlers = [
    http.get(`${API}/shopping-list`, ({ request }) =>
      fresh(listFor(whoSent(request))),
    ),
    http.put(
      `${API}/shopping-lines/:key/taken`,
      async ({ request, params }) => {
        const found = seen(request, String(params.key));
        if (found instanceof Response) return found;
        const { taken } = (await request.json()) as { taken: Quantity[] };
        const person = whoSent(request);
        settle(found.food.key, { taken: { by: person.id, quantities: taken } });
        lastCheck = {
          aisle: found.food.aisle,
          checked_at: new Date().toISOString(),
          person_id: person.id,
        };
        return fresh({
          outcome: "checked",
          ready_sessions: readySessions(),
          shopping_list: listFor(person),
        });
      },
    ),
    http.delete(`${API}/shopping-lines/:key`, ({ request, params }) => {
      const found = seen(request, String(params.key));
      if (found instanceof Response) return found;
      return fresh({
        ...drop(found.line, found.food),
        shopping_list: listFor(whoSent(request)),
      });
    }),
    http.post(
      `${API}/shopping-lines/:key/not-found`,
      async ({ request, params }) => {
        const found = seen(request, String(params.key));
        if (found instanceof Response) return found;
        const { choice } = (await request.json()) as { choice: NotFoundChoice };
        const answer = {
          allergies_known: allergiesKnown,
          proposal: null,
          ready_sessions: [],
          recipes: [],
        };
        if (choice === "replace") {
          const substitute = SUBSTITUTES[found.food.key];
          const proposal =
            substitute === undefined
              ? null
              : {
                  food_id: substitute.key,
                  name: substitute.name,
                  aisle: substitute.aisle,
                  quantities: found.line.to_buy,
                };
          return fresh({ ...answer, outcome: "proposed", proposal });
        }
        if (choice === "later") {
          settle(found.food.key, { place: "to_resume" });
          return fresh({ ...answer, outcome: "resume_later" });
        }
        const dropped = drop(found.line, found.food);
        return fresh({
          ...answer,
          ...dropped,
          ready_sessions: readySessions(),
        });
      },
    ),
    // Le remplaçant prend la place de la ligne, avec ses besoins, dans son propre rayon.
    http.post(
      `${API}/shopping-lines/:key/substitutions`,
      async ({ request, params }) => {
        const found = seen(request, String(params.key));
        if (found instanceof Response) return found;
        const { food_id } = (await request.json()) as { food_id: string };
        const substitute = SUBSTITUTES[found.food.key];
        if (substitute?.key !== food_id)
          return problem(422, "remplacant_inconnu");
        foods.splice(foods.indexOf(found.food), 1, {
          ...found.food,
          ...substitute,
        });
        return fresh({
          outcome: "replaced",
          line_key: substitute.key,
          ready_sessions: readySessions(),
        });
      },
    ),
    http.put(`${API}/shopping-lines/:key/at-home`, ({ request, params }) => {
      const found = seen(request, String(params.key));
      if (found instanceof Response) return found;
      settle(found.food.key, { place: "at_home" });
      return fresh({
        outcome: "at_home",
        ready_sessions: readySessions(),
        shopping_list: listFor(whoSent(request)),
      });
    }),
    // « J'ai fini » : ce qui reste est déjà là, attendra, ou part ; un ingrédient qui compte ne part pas, il retient la session.
    http.post(
      `${API}/cooking-sessions/:id/shopping-completions`,
      async ({ request, params }) => {
        const id = String(params.id);
        const { mode } = (await request.json()) as { mode: CompletionMode };
        const blocking: string[] = [];
        for (const { food, line } of holding(id)) {
          if (mode === "have_them") settle(food.key, { place: "at_home" });
          else if (mode === "keep_them")
            settle(food.key, { place: "to_resume" });
          else if (drop(line, food).outcome === "remove_recipe")
            blocking.push(line.line_key);
        }
        const session = api.find(id)!;
        const state =
          blocking.length > 0
            ? session.state
            : api.change(id, { state: "ready" }).state;
        return fresh({ blocking, state });
      },
    ),
  ];

  return handlers;
}
