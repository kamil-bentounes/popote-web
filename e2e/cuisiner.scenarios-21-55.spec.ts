import type { Locator, Page } from "@playwright/test";
import { http } from "msw";
import {
  API,
  connect,
  fresh,
  household,
  LEA,
  menuItem,
  menus,
  problem,
  proposal,
  recipeId,
  retained,
  SAM,
  session,
  sessionId,
  shopping,
  titleOf,
} from "./aides/cuisiner.ts";
import { dressingAndStoring, stopping } from "./aides/dresser-et-ranger.ts";
import {
  alarm,
  bubbleSaying,
  cardSaying,
  containerWeights,
  dressingCard,
  EXAMPLE,
  HOB_TIMER,
  inKitchen,
  kitchenOf,
  OVEN_TIMER,
  ring,
  secondPhone,
  storingOf,
  sum,
  timers,
  toStore,
} from "./aides/ecrans-cuisiner.ts";
import {
  COOK,
  kitchen,
  network,
  plan,
  STEPS,
} from "./aides/plan-et-cuisine.ts";
import { expect, test } from "./garde.ts";

// Les scénarios au clic du monde Cuisiner, critères 21 à 55 (spec § 20), joués contre les fausses API de `aides/`, aux réponses fixées.
// Les critères que l'API tient se rejouent ici avec ses réponses, sans les recalculer.

test.use({ serviceWorkers: "block" });

const done = (page: Page) =>
  page.getByRole("button", { name: "Fait", exact: true }).click();

async function moreActions(page: Page) {
  await page.getByRole("button", { name: "Plus d’actions" }).click();
  return page.getByRole("dialog", { name: "En cuisine" });
}

const planOf = (id: string) => `/cuisiner/session/${id}/plan`;

test("21. une session en cuisine : « C’est parti ! » d’une autre propose d’abord de finir la première", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = household([
    session(1, { state: "cooking", recipes: EXAMPLE }),
    session(2, { state: "ready", recipes: EXAMPLE }),
  ]);
  const cooking = kitchen(sessionId(1), {
    [COOK.sam]: [STEPS.onions],
    [COOK.lea]: [STEPS.assemble],
  });
  await connect(
    page,
    SAM,
    [...api.handlers, ...plan(api, sessionId(2)).handlers, ...cooking.handlers],
    unexpected,
  );
  await page.goto(planOf(sessionId(2)));
  await page.getByRole("button", { name: "Préparer le plan" }).click();

  await page.getByRole("button", { name: "C’est parti !" }).click();
  await expect(bubbleSaying(page, "déjà en cuisine")).toHaveText(
    "Une autre session est déjà en cuisine.",
  );
  expect(api.find(sessionId(2))!.state).toBe("ready");
  await page.getByRole("link", { name: "Y aller" }).click();
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible();
  await expect(page).toHaveURL(kitchenOf(sessionId(1)));
  expect(unexpected).toEqual([]);
  // Le navigateur journalise lui-même le `404 plan_introuvable` de la session encore sans plan, et le `409 autre_session_en_cuisine`.
  expect(problemes.splice(0)).toEqual([
    expect.stringMatching(/status of 404/),
    expect.stringMatching(/status of 409/),
  ]);
});

test("27. un menu que le placard couvre en entier : « Ça me va » rend la session prête et mène à son plan, sans passer par les courses", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = household([session(1, { target_servings: 4 })]);
  const covered = proposal(0, [menuItem(1, 4, { code: "freezes_well" })]);
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      ...menus(api, [covered], { pantryCovers: true }),
      ...plan(api, sessionId(1)).handlers,
    ],
    unexpected,
  );
  await page.goto(`/cuisiner/session/${sessionId(1)}/menu?propose=true`);
  await page.getByRole("button", { name: "Ça me va" }).click();

  await expect(
    page.getByRole("button", { name: "Préparer le plan" }),
  ).toBeVisible();
  await expect(page).toHaveURL(planOf(sessionId(1)));
  expect(api.find(sessionId(1))!.state).toBe("ready");
  expect(unexpected).toEqual([]);
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 404/)]);
});

test("50. sans allergie enregistrée, Popote le dit au menu proposé comme au remplaçant d’un article", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = household([session(1, { target_servings: 4 })]);
  const unchecked = {
    ...proposal(0, [menuItem(1, 4, { code: "freezes_well" })]),
    allergy_notice: "unknown" as const,
  };
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      ...menus(api, [unchecked]),
      ...shopping(api, { allergiesKnown: false }),
    ],
    unexpected,
  );
  const allergiesUnknown = (where: Locator) =>
    where.getByText(
      "Je ne connais pas tes allergies : vérifie les ingrédients.",
    );
  await page.goto(`/cuisiner/session/${sessionId(1)}/menu?propose=true`);
  await expect(allergiesUnknown(page.getByRole("main"))).toBeVisible();

  await page.getByRole("button", { name: "Ça me va" }).click();
  await page
    .getByRole("button", { name: "Plus d’actions pour Épinards" })
    .click();
  await page
    .getByRole("dialog", { name: "Épinards" })
    .getByRole("button", { name: "Pas trouvé" })
    .click();
  const notFound = page.getByRole("dialog", { name: "Pas d’épinards ?" });
  await notFound.getByRole("button", { name: "Remplacer" }).click();
  await expect(allergiesUnknown(notFound)).toBeVisible();
  expect(unexpected).toEqual([]);
});

/** Répondre « Oui » ou « Non » à « « Le gratin » : c’est cuit ? », recette par recette, dans l’ordre de la feuille. */
async function answer(
  sheet: Locator,
  answers: [rank: number, said: "Oui" | "Non"][],
) {
  for (const [rank, said] of answers) {
    await expect(
      sheet.getByText(`«\u00a0${titleOf(rank)}\u00a0» :`),
    ).toBeVisible();
    await sheet.getByRole("button", { name: said, exact: true }).click();
  }
}

test("22. Sam arrête une session dont le gratin n’est pas cuit : le gratin n’est pas dressé, ses ingrédients restent au placard", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = household([
    session(1, { state: "cooking", recipes: [retained(1, 6), retained(3, 2)] }),
  ]);
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.parmesan] });
  const stop = stopping(
    api,
    sessionId(1),
    [
      { rank: 1, started: true },
      { rank: 3, started: false },
    ],
    [],
  );
  const end = dressingAndStoring(api, sessionId(1), {
    dishes: [{ rank: 1, containers: 6, estimated: 1130 }],
  });
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      ...plan(api, sessionId(1)).handlers,
      ...stop.handlers,
      ...cooking.handlers,
      ...end.handlers,
    ],
    unexpected,
  );
  await page.goto(kitchenOf(sessionId(1)));
  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible();

  await (
    await moreActions(page)
  )
    .getByRole("button", { name: "Arrêter la session" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Arrêter la session" });
  await answer(sheet, [
    [1, "Oui"],
    [3, "Non"],
  ]);
  await expect(
    sheet.getByText("Je retire du placard ce que la session a pris."),
  ).toHaveCount(0);
  await sheet.getByRole("button", { name: "Arrêter la session" }).click();

  await expect(dressingCard(page, 1)).toBeVisible();
  await expect(dressingCard(page, 3)).toHaveCount(0);
  expect(stop.stops).toEqual([
    {
      cooked: { [recipeId(1)]: true, [recipeId(3)]: false },
      pantry_corrections: [],
      touch_pantry: true,
    },
  ]);
  // Le gratin pas commencé n'a rien pris au placard : l'arrêt ne relit pas ce qu'il en retirerait.
  expect(stop.previews).toEqual([[]]);
  expect(unexpected).toEqual([]);
});

test("33. Sam arrête une session dont aucune recette n’est cuite : elle est arrêtée, Popote demande ce qui a été utilisé, « Nouvelle session » est libre", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.spices] });
  const onions = {
    food_id: "00000000-0000-4000-b000-000000000001",
    label: "Oignons",
    measure: "count",
    before: 5,
    after: 2,
  } as const;
  const stop = stopping(
    api,
    sessionId(1),
    [
      { rank: 1, started: false },
      { rank: 2, started: true },
    ],
    [onions],
  );
  await connect(
    page,
    SAM,
    [
      ...api.handlers,
      ...plan(api, sessionId(1)).handlers,
      ...stop.handlers,
      ...cooking.handlers,
    ],
    unexpected,
  );
  await page.goto(kitchenOf(sessionId(1)));
  await expect(cardSaying(page, STEPS.spices.text)).toBeVisible();

  await (
    await moreActions(page)
  )
    .getByRole("button", { name: "Arrêter la session" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Arrêter la session" });
  await answer(sheet, [
    [1, "Non"],
    [2, "Non"],
  ]);
  await expect(
    sheet.getByText("Je retire du placard ce que la session a pris."),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Voir" }).click();
  await sheet
    .getByRole("button", { name: "Oignons : 5, il en reste 2" })
    .click();
  await sheet
    .getByRole("textbox", { name: "Oignons : il en reste combien ?" })
    .fill("3");
  await sheet.getByRole("button", { name: "Garder" }).click();
  await sheet.getByRole("button", { name: "Arrêter la session" }).click();

  await expect(page).toHaveURL("/cuisiner");
  expect(api.find(sessionId(1))!.state).toBe("stopped");
  expect(stop.stops).toEqual([
    {
      cooked: { [recipeId(1)]: false, [recipeId(2)]: false },
      pantry_corrections: [{ food_id: onions.food_id, remaining: 3 }],
      touch_pantry: true,
    },
  ]);
  // Seul le curry commencé a pris au placard : la seconde lecture ne demande que lui.
  expect(stop.previews).toEqual([[], [recipeId(2)]]);
  await expect(
    page.getByRole("list", { name: "Les sessions ouvertes" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Nouvelle session" }).first().click();
  await expect(
    page.getByRole("group", { name: "Combien de parts ?" }),
  ).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("24. au lecteur d’écran, la frise du plan se lit en liste, chaque nouvelle carte de cuisine est annoncée, et l’alarme d’un minuteur aussitôt", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = household([session(1, { state: "ready", recipes: EXAMPLE })]);
  let skipped = 0;
  const cooking = kitchen(
    sessionId(1),
    { [COOK.sam]: [STEPS.bake, STEPS.parmesan], [COOK.lea]: [STEPS.onions] },
    { now: () => Date.now() + skipped },
  );
  await connect(
    page,
    SAM,
    [...api.handlers, ...plan(api, sessionId(1)).handlers, ...cooking.handlers],
    unexpected,
  );
  await page.clock.install();
  await page.goto(planOf(sessionId(1)));
  await page.getByRole("button", { name: "Préparer le plan" }).click();
  await expect(
    page
      .getByRole("list", { name: "Les étapes, dans l’ordre" })
      .getByRole("listitem"),
  ).toHaveCount(Object.keys(STEPS).length);

  await page.getByRole("button", { name: "C’est parti !" }).click();
  const said = page.getByRole("status").filter({ hasText: "À toi :" });
  await expect(said).toHaveText(`À toi : ${STEPS.bake.text}`);
  await done(page);
  await expect(said).toHaveText(`À toi : ${STEPS.parmesan.text}`);

  skipped += 35 * 60_000;
  await page.clock.fastForward(35 * 60_000);
  await expect(alarm(page).getByRole("alert")).toHaveText(
    `Dring ! Sors « ${titleOf(1)} » du four.`,
  );
  expect(unexpected).toEqual([]);
  // Le navigateur journalise lui-même le `404 plan_introuvable` de la session encore sans plan.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 404/)]);
});

/**
 * La reconnaissance de la parole de l'appareil, simulée : elle écoute de `start` à `stop`, et entend alors la phrase suivante de
 * `heard`. Ce que dit la voix de l'appareil va dans `said`.
 */
async function deviceSpeech(page: Page) {
  await page.addInitScript(() => {
    const heard: string[] = [];
    const said: string[] = [];
    const microphone = { listening: false };
    Object.assign(window, { heard, said, microphone });
    speechSynthesis.speak = (utterance) => void said.push(utterance.text);
    class Recognition {
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        microphone.listening = true;
      }
      stop() {
        microphone.listening = false;
        const transcript = heard.shift() ?? "";
        this.onresult?.({
          resultIndex: 0,
          results: [Object.assign([{ transcript }], { isFinal: true })],
        });
        this.onend?.();
      }
      abort() {
        microphone.listening = false;
      }
    }
    Object.assign(window, { SpeechRecognition: Recognition });
  });
  type Speech = {
    heard: string[];
    said: string[];
    microphone: { listening: boolean };
  };
  const listening = () =>
    page.evaluate(() => (window as unknown as Speech).microphone.listening);
  return {
    /** Garder le doigt sur le micro le temps de dire `sentence`. */
    say: async (sentence: string) => {
      await page.evaluate(
        (each) => (window as unknown as Speech).heard.push(each),
        sentence,
      );
      await page.getByRole("button", { name: "Maintenir pour parler" }).hover();
      await page.mouse.down();
      expect(await listening()).toBe(true);
      await page.mouse.up();
      expect(await listening()).toBe(false);
    },
    said: () => page.evaluate(() => (window as unknown as Speech).said),
  };
}

test("23 et 39. au micro maintenu, « c’est fait » finit l’étape et le micro n’écoute plus une fois le doigt levé ; Popote dit des durées et des quantités, jamais un montant, et aucune phrase n’arrête la session", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  const cooking = kitchen(sessionId(1), {
    [COOK.sam]: [STEPS.bake, STEPS.assemble],
  });
  const speaking = http.get(`${API}/me/preferences`, () =>
    fresh({ person: { speak_replies: true }, device: { hands_free: false } }),
  );
  await connect(
    page,
    SAM,
    [speaking, ...api.handlers, ...cooking.handlers],
    unexpected,
  );
  const voice = await deviceSpeech(page);
  await page.goto(kitchenOf(sessionId(1)));
  await expect(cardSaying(page, STEPS.bake.text)).toBeVisible();

  await voice.say("C’est fait");
  await expect(cardSaying(page, STEPS.assemble.text)).toBeVisible();
  expect(cooking.received.map(({ kind, target }) => [kind, target])).toEqual([
    ["done", STEPS.bake.id],
  ]);

  // Seule compte la réponse à la dernière demande : chaque question attend la réponse dite de la précédente.
  const replies = [
    ["Il reste combien de temps ?", /^Encore 3[45]\smin pour le four\.$/],
    ["Combien de ricotta ?", /^375\sg, pour 6 parts\.$/],
    ["Arrête la session", /^Je n’ai pas compris\./],
  ] as const;
  for (const [index, [question, reply]] of replies.entries()) {
    await voice.say(question);
    await expect.poll(async () => (await voice.said())[index]).toMatch(reply);
  }
  const said = await voice.said();
  expect(said).toHaveLength(replies.length);
  expect(said.join(" ")).not.toMatch(/€|euro/i);
  expect(api.find(sessionId(1))!.state).toBe("cooking");
  await expect(cardSaying(page, STEPS.assemble.text)).toBeVisible();
  expect(unexpected).toEqual([]);
});

/** Ce que la cuisine garde dans IndexedDB ; rien tant que l'écran n'a pas ouvert la base. */
const keptKitchens = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const opening = indexedDB.open("popote-cuisine");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          if (!database.objectStoreNames.contains("cuisines")) {
            database.close();
            resolve([]);
            return;
          }
          const reading = database
            .transaction("cuisines")
            .objectStore("cuisines")
            .getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            database.close();
            resolve(reading.result as Record<string, unknown>[]);
          };
        };
      }),
  );

test("42. ce que la cuisine garde sur l’appareil tient dans la liste blanche, sous la clé foyer, personne et session, sans prénom ; une réponse 401 le vide", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  const cooking = kitchen(
    sessionId(1),
    { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble] },
    { guestNames: { [COOK.lea]: "Mamie" } },
  );
  let expired = false;
  const sessionExpired = http.post(
    `${API}/cooking-sessions/${sessionId(1)}/gestures`,
    () => (expired ? problem(401, "non_authentifie") : undefined),
  );
  await connect(
    page,
    SAM,
    [sessionExpired, ...api.handlers, ...cooking.handlers],
    unexpected,
  );
  await page.goto(kitchenOf(sessionId(1)));
  await done(page);
  await expect(cardSaying(page, STEPS.spices.text)).toBeVisible();

  await expect.poll(() => keptKitchens(page)).toHaveLength(1);
  const [kept] = await keptKitchens(page);
  expect(Object.keys(kept!).sort()).toEqual([
    "household",
    "kitchen",
    "pending",
    "person",
    "readOn",
    "savedOn",
    "session",
  ]);
  expect(kept).toMatchObject({
    household: SAM.household.id,
    person: SAM.id,
    session: sessionId(1),
    pending: [],
  });
  expect(kept!.kitchen).toMatchObject({
    others: [{ cook_id: COOK.lea, display_name: null }],
    others_todo: [],
  });
  expect(JSON.stringify(kept)).not.toMatch(/Mamie|Sam|Léa/);

  expired = true;
  await done(page);
  await expect.poll(() => keptKitchens(page)).toEqual([]);
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 401/)]);
  expect(unexpected).toEqual([]);
});

test("31. « Annuler » à temps arrête le minuteur lancé ; une fois l’étape qui en dépendait donnée à Léa, « Annuler » n’est plus offert, ni dans « … »", async ({
  page,
  browser,
  problemes,
}, info) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  const spicesAfterOnions = { ...STEPS.spices, after: [STEPS.onions.id] };
  const cooking = kitchen(sessionId(1), {
    [COOK.sam]: [STEPS.bake, STEPS.onions, STEPS.parmesan],
    [COOK.lea]: [STEPS.assemble, spicesAfterOnions],
  });
  const lea = await secondPhone(browser, info);
  // « … » lit l'équipage : c'est la fausse API du plan qui le tient.
  await connect(
    page,
    SAM,
    [...api.handlers, ...cooking.handlers, ...plan(api, sessionId(1)).handlers],
    unexpected,
  );
  await connect(
    lea.page,
    LEA,
    [...api.handlers, ...cooking.handlers],
    unexpected,
  );
  await page.goto(kitchenOf(sessionId(1)));
  await lea.page.goto(kitchenOf(sessionId(1)));

  await done(page);
  await expect(timers(lea.page)).toContainText(OVEN_TIMER);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(bubbleSaying(page, "annulé")).toHaveText(
    "Ton « Fait » est annulé.",
  );
  await expect(cardSaying(page, STEPS.bake.text)).toBeVisible();
  await expect(timers(page)).toHaveCount(0);
  await expect(timers(lea.page)).toHaveCount(0);

  await done(page);
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible();
  await done(page);
  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible();
  await done(lea.page);
  await expect(cardSaying(lea.page, STEPS.spices.text)).toBeVisible();
  await (
    await moreActions(page)
  )
    .getByRole("button", { name: "Annuler le dernier Fait" })
    .click();
  await expect(bubbleSaying(page, "Trop tard")).toHaveText(
    "Trop tard pour annuler : la suite est déjà donnée.",
  );
  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Annuler", exact: true }),
  ).toHaveCount(0);
  await expect(
    (await moreActions(page)).getByRole("button", {
      name: "Annuler le dernier Fait",
    }),
  ).toHaveCount(0);
  await lea.context.close();
  expect(lea.problems).toEqual([]);
  expect(unexpected).toEqual([]);
  // Le navigateur journalise lui-même le `409 annulation_impossible` : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)]);
});

test("32. le plan refait pendant que Sam regardait l’ancien : son « Fait » sur une étape qui n’est plus la sienne n’écrit rien, et sa nouvelle carte s’affiche", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  const cooking = kitchen(sessionId(1), {
    [COOK.sam]: [STEPS.onions, STEPS.spices],
    [COOK.lea]: [STEPS.assemble, STEPS.parmesan],
  });
  await connect(page, SAM, [...api.handlers, ...cooking.handlers], unexpected);
  await page.goto(kitchenOf(sessionId(1)));
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible();
  // L'écran de Sam ne relit pas la cuisine avant son appui : il montre encore l'ancien plan.
  let reread = () => {};
  const rereading = new Promise<void>((resolve) => (reread = resolve));
  await page.route("**/kitchen", async (route) => {
    await rereading;
    await route.fallback();
  });
  cooking.replan({
    [COOK.sam]: [STEPS.parmesan, STEPS.spices],
    [COOK.lea]: [STEPS.assemble, STEPS.onions],
  });

  const answer = page.waitForResponse((response) =>
    response.url().endsWith("/gestures"),
  );
  await done(page);
  expect((await answer).status()).toBe(409);
  reread();
  await expect(bubbleSaying(page, "Le plan a changé.")).toHaveText(
    "Le plan a changé. Regarde ta nouvelle carte.",
  );
  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible();
  await expect(ring(page, 0, 4)).toBeAttached();
  expect(unexpected).toEqual([]);
  // Le navigateur journalise lui-même le `409 plan_perime` : c'est le seul message admis.
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)]);
});

test("43. sans réseau, l’heure de l’appareil avancée de 10 minutes ne décale ni un décompte ni l’heure d’un geste ; « Fait » montre la carte donnée d’avance ; « Passer », « Pause », « Sorti » et « + 5 min » partent au retour du réseau, dans l’ordre, sans doublon", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = inKitchen();
  // Le temps passe d'un coup dans le navigateur, et du même coup pour la fausse API ; l'heure de l'appareil, elle, avance seule.
  let skipped = 0;
  const pass = async (minutes: number) => {
    skipped += minutes * 60_000;
    await page.clock.fastForward(minutes * 60_000);
  };
  const cooking = kitchen(
    sessionId(1),
    {
      [COOK.sam]: [STEPS.bake, STEPS.simmer, STEPS.onions, STEPS.spices],
      [COOK.lea]: [STEPS.assemble],
    },
    { now: () => Date.now() + skipped },
  );
  // « … » lit l'équipage : c'est la fausse API du plan qui le tient.
  await connect(
    page,
    SAM,
    [...api.handlers, ...cooking.handlers, ...plan(api, sessionId(1)).handlers],
    unexpected,
  );
  const line = await network(page);
  await page.clock.install();
  await page.goto(kitchenOf(sessionId(1)));
  await done(page);
  await expect(cardSaying(page, STEPS.simmer.text)).toBeVisible();
  await done(page);
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible();
  const oven = timers(page).filter({ hasText: OVEN_TIMER }).locator("time");
  await expect(oven).toHaveText(/^3[45]:\d\d$/);

  await line.cut();
  await page.clock.setSystemTime(
    (await page.evaluate(() => Date.now())) + 10 * 60_000,
  );
  await page.clock.runFor(2_000);
  await expect(oven).toHaveText(/^3[45]:\d\d$/);
  await done(page);
  await expect(cardSaying(page, STEPS.spices.text)).toBeVisible();
  // Deux appuis à moins d'une demi-seconde ne font qu'un : « Passer » vient après.
  await page.clock.runFor(1_000);
  await page.getByRole("button", { name: "Passer", exact: true }).click();
  await expect(
    page
      .getByRole("strong")
      .filter({ hasText: "Pas d’autre carte sans réseau." }),
  ).toBeVisible();
  // La feuille « … » s'ouvre avant que le temps saute : l'horloge simulée figerait son glissement.
  await (
    await moreActions(page)
  )
    .getByRole("button", { name: "Pause", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "La pause" })).toContainText(
    "En pause.",
  );
  await pass(25);
  await alarm(page)
    .getByRole("button", { name: `Sorti, ${HOB_TIMER}` })
    .click();
  await expect(alarm(page)).toBeHidden();
  await pass(10);
  await alarm(page)
    .getByRole("button", { name: `+ 5 min, ${OVEN_TIMER}` })
    .click();
  await expect(alarm(page)).toBeHidden();
  expect(cooking.received.map(({ kind }) => kind)).toEqual(["done", "done"]);

  await line.restore();
  await expect
    .poll(() => cooking.received.map(({ kind }) => kind))
    .toEqual(["done", "done", "done", "skip", "pause", "out", "plus5"]);
  const offline = cooking.received.slice(2);
  expect(offline.map(({ target }) => target)).toEqual([
    STEPS.onions.id,
    STEPS.spices.id,
    null,
    `t-${STEPS.simmer.id}`,
    `t-${STEPS.bake.id}`,
  ]);
  // L'heure de chaque appui vient du jeton de la dernière lecture et de l'horloge monotone : l'API reçoit tout au retour, 35, 10 et 0
  // minutes après les appuis, sans les 10 minutes de l'appareil.
  expect(
    offline.map(({ pressedAt, receivedAt }) =>
      Math.round(Math.abs(receivedAt - pressedAt) / 60_000),
    ),
  ).toEqual([35, 35, 35, 10, 0]);
  await expect(page.getByRole("region", { name: "La pause" })).toContainText(
    "En pause.",
  );
  expect(unexpected).toEqual([]);
});

test("36. un ingrédient sans quantité qui n’est pas un assaisonnement : les valeurs sont inconnues sur la fiche et au dressage", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = household([
    session(1, { state: "to_store", recipes: [retained(3, 2)] }),
  ]);
  const end = dressingAndStoring(api, sessionId(1), {
    dishes: [{ rank: 3, containers: 2, estimated: 800, valuesUnknown: true }],
  });
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected);
  await page.goto(`/recettes/${recipeId(3)}`);
  await expect(
    page.getByRole("paragraph").filter({ hasText: "Valeurs inconnues :" }),
  ).toHaveText("Valeurs inconnues : 1 ingrédient sans quantité");

  await page.goto(storingOf(sessionId(1)));
  const gratin = dressingCard(page, 3);
  await expect(
    gratin.getByText("Valeurs inconnues : parts égales."),
  ).toBeVisible();
  await expect(gratin.getByRole("paragraph").first()).not.toContainText(
    "selon vos objectifs",
  );
  expect(await containerWeights(gratin)).toEqual([400, 400]);
  expect(unexpected).toEqual([]);
});

test("37. Sam pèse un plat à plus du double de l’estimation : Popote demande confirmation avant de changer les poids", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = toStore();
  const end = dressingAndStoring(api, sessionId(1));
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected);
  await page.goto(storingOf(sessionId(1)));
  const lasagna = dressingCard(page, 1);
  await expect(lasagna.getByRole("paragraph").first()).toContainText("estimé");
  const estimated = await containerWeights(lasagna);

  await lasagna.getByRole("button", { name: "Peser le plat" }).click();
  await lasagna
    .getByRole("textbox", { name: "Le plat cuit, sans son récipient" })
    .fill("2500");
  await lasagna.getByRole("button", { name: "C’est pesé" }).click();
  await expect(lasagna.getByText("sans le récipient ?")).toHaveText(
    /^2\s500\sg, sans le récipient \?$/,
  );
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 422/)]);
  expect(await containerWeights(lasagna)).toEqual(estimated);
  await expect(lasagna.getByRole("paragraph").first()).toContainText("estimé");

  await lasagna.getByRole("button", { name: "Oui", exact: true }).click();
  await expect(bubbleSaying(page, "Pesé !")).toBeVisible();
  await expect(lasagna.getByRole("paragraph").first()).toContainText("pesé");
  expect(sum(await containerWeights(lasagna))).toBe(2500);
  expect(unexpected).toEqual([]);
});

test("38. Léa change le dressage pendant que Sam touche « Tout ranger » : rien n’est rangé, l’écran de Sam se met à jour", async ({
  page,
  browser,
  problemes,
}, info) => {
  const unexpected: string[] = [];
  const api = toStore();
  const end = dressingAndStoring(api, sessionId(1));
  const lea = await secondPhone(browser, info);
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected);
  await connect(
    lea.context,
    LEA,
    [...api.handlers, ...end.handlers],
    unexpected,
  );
  await page.goto(storingOf(sessionId(1)));
  await lea.page.goto(storingOf(sessionId(1)));
  const curry = dressingCard(page, 2);
  await expect(curry.getByRole("paragraph").first()).toContainText("estimé");

  // « Tout ranger » est parti du téléphone de Sam, sur le dressage qu'il a lu, quand Léa pèse le curry.
  const release = end.holdNextStorage();
  await page.getByRole("button", { name: "Tout ranger" }).click();
  await expect.poll(() => end.storages.length).toBe(1);
  const curryOnLea = dressingCard(lea.page, 2);
  await curryOnLea.getByRole("button", { name: "Peser le plat" }).click();
  await curryOnLea
    .getByRole("textbox", { name: "Le plat cuit, sans son récipient" })
    .fill("1000");
  await curryOnLea.getByRole("button", { name: "C’est pesé" }).click();
  await expect(curryOnLea.getByRole("paragraph").first()).toContainText("pesé");
  release();

  await expect(bubbleSaying(page, "Le dressage vient de changer.")).toHaveText(
    "Le dressage vient de changer. Regarde, et range.",
  );
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)]);
  await expect(curry.getByRole("paragraph").first()).toContainText("pesé");
  expect(sum(await containerWeights(curry))).toBe(1000);
  expect(end.stored()).toBeNull();
  expect(end.pantryWithdrawals()).toBe(0);
  await expect(page.getByRole("button", { name: "Tout ranger" })).toBeVisible();
  expect(lea.problems).toEqual([]);
  expect(unexpected).toEqual([]);
  await lea.context.close();
});

test("48. des objectifs différents : le dressage montre les parts de chacun en grammes, sans objectif, repas visé ni pourcentage, et ne dit rien à voix haute", async ({
  page,
}) => {
  const unexpected: string[] = [];
  const api = toStore();
  const end = dressingAndStoring(api, sessionId(1));
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    speechSynthesis.speak = (utterance) => void said.push(utterance.text);
  });
  await connect(page, SAM, [...api.handlers, ...end.handlers], unexpected);
  await page.goto(storingOf(sessionId(1)));
  const lasagna = dressingCard(page, 1);
  const shares = lasagna.getByRole("paragraph").first();
  await expect(shares).toContainText(/Sam : 3 × \d+\sg/);
  await expect(shares).toContainText(/Léa : \d+\sg/);
  const [sam, lea] = await containerWeights(lasagna).then((weights) => [
    weights[0]!,
    weights[5]!,
  ]);
  expect(sam).toBeGreaterThan(lea);

  const screen = page.getByRole("main");
  await expect(screen).toContainText(titleOf(2));
  await expect(screen).not.toContainText(/%|kcal|repas visé/);
  expect(
    await page.evaluate(() => (window as unknown as { said: string[] }).said),
  ).toEqual([]);
  expect(unexpected).toEqual([]);
});

test("44 et 54. un four trop petit, ou trop de recettes : le plan ne se calcule pas et dit pourquoi, avec la sortie", async ({
  page,
  problemes,
}) => {
  const unexpected: string[] = [];
  const api = household([
    session(1, { state: "ready", recipes: [retained(1, 14)] }),
  ]);
  const refusals = [
    problem(422, "appareil_trop_petit", {
      appliance: "four",
      places: 8,
      needed: 10,
    }),
    problem(422, "plan_trop_gros", { max_steps: 120 }),
  ];
  const refused = http.post(
    `${API}/cooking-sessions/${sessionId(1)}/plans`,
    () => refusals.shift(),
  );
  await connect(
    page,
    SAM,
    [refused, ...api.handlers, ...plan(api, sessionId(1)).handlers],
    unexpected,
  );
  await page.goto(planOf(sessionId(1)));

  await page.getByRole("button", { name: "Préparer le plan" }).click();
  await expect(bubbleSaying(page, "Le four")).toHaveText(
    "Le four n’a que 8 places, il en faut 10. Réduis les parts, ou ajoute un appareil.",
  );
  await expect(
    page.getByRole("link", { name: "Réduire les parts" }),
  ).toHaveAttribute("href", `/cuisiner/session/${sessionId(1)}/menu`);
  await expect(
    page.getByRole("list", { name: "Les étapes, dans l’ordre" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Préparer le plan" }).click();
  await expect(bubbleSaying(page, "trop de recettes")).toHaveText(
    "Il y a trop de recettes pour un seul plan. Retires-en une.",
  );
  await expect(page.getByRole("link", { name: "Voir le menu" })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Les étapes, dans l’ordre" }),
  ).toHaveCount(0);
  expect(unexpected).toEqual([]);
  // Le navigateur journalise lui-même le `404 plan_introuvable` de la session sans plan, relu après chacun des deux `422`.
  await expect.poll(() => problemes.length).toBe(5);
  expect(problemes.splice(0)).toEqual(
    ["404", "422", "404", "422", "404"].map((status) =>
      expect.stringMatching(`status of ${status}`),
    ),
  );
});
